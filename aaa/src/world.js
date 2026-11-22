// Everything you see except the car: sky and light, road, kerbs, grass, barriers, start gantry.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { CAR } from './car.js';

const TL = new THREE.TextureLoader();
function tex(file, rx, ry, srgb, aniso) {
  const t = TL.load('/assets/tex/' + file);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function pbr(name, rx, ry, aniso, extra = {}) {
  const arm = tex(name + '_arm.jpg', rx, ry, false, aniso);
  return new THREE.MeshStandardMaterial({ map: tex(name + '_diff.jpg', rx, ry, true, aniso), normalMap: tex(name + '_nor.jpg', rx, ry, false, aniso), roughnessMap: arm, aoMap: arm, metalness: 0, ...extra });
}
// smooth 2D noise, 0..1
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v;
}
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;
const GR = [0.5, 1.02, 0.34]; // pushes the dry grass scan towards green
const grassTint = (x, z) => 0.72 + 0.5 * fbm(x * 0.012, z * 0.012);

// A strip that follows the track. profile = [{ d: metres to the left of the centre line, h: height above the road }, ...] from left to right.
function ribbon(T, profile, { on = () => true, uTile = 1, vTile = 1, color, worldUV = 0 } = {}) {
  const pos = [], uv = [], col = [], idx = [], C = profile.length;
  let across = [0]; for (let c = 1; c < C; c++) across[c] = across[c - 1] + Math.hypot(profile[c].d - profile[c - 1].d, profile[c].h - profile[c - 1].h);
  const row = new Int32Array(T.N + 1).fill(-1); let n = 0;
  for (let i = 0; i <= T.N; i++) {
    const j = i % T.N; if (!on(j) && !on((j + T.N - 1) % T.N)) continue;
    row[i] = n;
    for (let c = 0; c < C; c++) {
      const p = profile[c], x = T.x[j] + T.nx[j] * p.d, z = T.z[j] + T.nz[j] * p.d;
      pos.push(x, T.y[j] + p.h, z);
      if (worldUV) uv.push(x / worldUV, z / worldUV); else uv.push(across[c] / uTile, i * T.ds / vTile);
      if (color) { const k = color(j, c, x, z); col.push(k[0], k[1], k[2]); }
      n++;
    }
  }
  for (let i = 0; i < T.N; i++) {
    if (!on(i) || row[i] < 0 || row[i + 1] < 0) continue;
    for (let c = 0; c < C - 1; c++) { const a = row[i] + c, b = a + 1, e = row[i + 1] + c, f = e + 1; idx.push(a, b, e, b, f, e); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

// Find the sun in the sky picture so the light and shadows come from where the sky says.
function findSun(hdr) {
  const { data, width: w, height: h } = hdr.image, half = data instanceof Uint16Array, f = v => half ? THREE.DataUtils.fromHalfFloat(v) : v;
  let best = -1, bu = 0, bv = 0;
  for (let y = 0; y < h / 2; y += 2) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4, l = f(data[i]) + f(data[i + 1]) + f(data[i + 2]);
    if (l > best) { best = l; bu = (x + 0.5) / w; bv = (y + 0.5) / h; }
  }
  const tryDir = v => { const lat = (v - 0.5) * Math.PI, lon = (bu - 0.5) * Math.PI * 2; return new THREE.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat)); };
  const a = tryDir(bv), b = tryDir(1 - bv);
  return a.y > b.y ? a : b; // the sun is above the horizon whichever way up the rows are stored
}

export async function buildWorld(renderer, T) {
  const scene = new THREE.Scene(), aniso = renderer.capabilities.getMaxAnisotropy();
  const hdr = await new HDRLoader().loadAsync('/assets/sky/sky_2k.hdr');
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr; scene.environment = hdr; scene.environmentIntensity = 0.85;
  scene.fog = new THREE.FogExp2(0xb9cbdc, 0.00042);

  const sunDir = findSun(hdr);
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.4);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04;
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 500;
  scene.add(sun, sun.target);

  const W = T.halfW, edge = W + CAR.runoff;
  const corner = i => Math.abs(T.k[i]) > 0.0035 || Math.abs(T.k[(i + 12) % T.N]) > 0.0035 || Math.abs(T.k[(i + T.N - 12) % T.N]) > 0.0035;

  // road: darker rubbered-in band down the middle, lighter and patchier towards the edges
  const cols = 9, roadProf = Array.from({ length: cols }, (_, c) => ({ d: W - (2 * W) * c / (cols - 1), h: 0 }));
  const road = new THREE.Mesh(ribbon(T, roadProf, { uTile: 6.5, vTile: 6.5, color: (j, c, x, z) => {
    const m = 1 - Math.abs(c / (cols - 1) - 0.5) * 2, k = 0.78 + 0.22 * fbm(x * 0.05, z * 0.05) - 0.2 * m * m * (0.6 + 0.4 * noise(j * 0.02, 3));
    return [k, k, k * 1.02];
  } }), pbr('asphalt_track', 1, 1, aniso, { vertexColors: true, roughness: 1 }));
  road.receiveShadow = true; scene.add(road);

  // painted edge lines
  const paint = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const s of [1, -1]) { const m = new THREE.Mesh(ribbon(T, [{ d: s * (W - 0.25) + 0.1, h: 0.004 }, { d: s * (W - 0.25) - 0.1, h: 0.004 }]), paint); m.receiveShadow = true; scene.add(m); }

  // kerbs through the corners
  const kerbTex = canvasTex(64, 256, (x, w, h) => { x.fillStyle = '#d8d8d2'; x.fillRect(0, 0, w, h); x.fillStyle = '#c1121f'; x.fillRect(0, 0, w, h / 2); });
  kerbTex.anisotropy = aniso;
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.6 });
  for (const s of [1, -1]) {
    const prof = s > 0 ? [{ d: W + 1.3, h: 0.0 }, { d: W + 1.0, h: 0.06 }, { d: W + 0.15, h: 0.03 }, { d: W - 0.02, h: 0.006 }] : [{ d: -W + 0.02, h: 0.006 }, { d: -W - 0.15, h: 0.03 }, { d: -W - 1.0, h: 0.06 }, { d: -W - 1.3, h: 0.0 }];
    const m = new THREE.Mesh(ribbon(T, prof, { on: corner, uTile: 1.3, vTile: 2.6 }), kerbMat); m.receiveShadow = true; scene.add(m);
  }

  // grass beside the track, then open ground with gentle hills
  const grassMat = pbr('sparse_grass', 1, 1, aniso, { vertexColors: true, roughness: 1 });
  const gcol = (j, c, x, z) => { const k = grassTint(x, z); return [k * GR[0], k * GR[1], k * GR[2]]; };
  for (const s of [1, -1]) {
    const ds = [W - 0.3, W + 4, W + 8, edge + 2, edge + 6], hs = [-0.03, -0.03, -0.03, -0.03, -2.2];
    let prof = ds.map((d, q) => ({ d: s * d, h: hs[q] })); if (s > 0) prof.reverse();
    const m = new THREE.Mesh(ribbon(T, prof, { worldUV: 5, color: gcol }), grassMat); m.receiveShadow = true; scene.add(m);
  }
  {
    const x0 = -1500, x1 = 1400, z0 = -1150, z1 = 1200, cell = 12, nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell);
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv, col = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), z = p.getZ(v); let best = 1e18, bi = 0;
      for (let i = 0; i < T.N; i += 3) { const dx = x - T.x[i], dz = z - T.z[i], d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
      const dist = Math.sqrt(best), far = THREE.MathUtils.smoothstep(dist, edge + 20, 420);
      const hills = (fbm(x * 0.0022 + 5, z * 0.0022) - 0.38) * 150 * far * far + (noise(x * 0.01, z * 0.01) - 0.5) * 5 * THREE.MathUtils.smoothstep(dist, edge + 8, 90);
      p.setY(v, T.y[bi] * (1 - far) + 4 * far - 0.9 + Math.max(hills, -3));
      uv.setXY(v, x / 5, z / 5);
      const k = grassTint(x, z) * (1 - 0.12 * far); col[v * 3] = k * GR[0]; col[v * 3 + 1] = k * GR[1]; col[v * 3 + 2] = k * GR[2];
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, grassMat); m.receiveShadow = true; scene.add(m);
  }

  // steel barriers both sides, with posts
  const steel = new THREE.MeshStandardMaterial({ color: 0xb4b9bd, metalness: 1, roughness: 0.42, roughnessMap: tex('metal_plate_rough.jpg', 1, 1, false, aniso), side: THREE.DoubleSide });
  const wave = s => [0.28, 0.36, 0.44, 0.52, 0.6, 0.68, 0.76, 0.84, 0.92].map((h, q) => ({ d: s * (edge - (q % 2 ? 0.07 : 0) - (q === 2 || q === 6 ? 0.03 : 0)), h }));
  for (const s of [1, -1]) { const m = new THREE.Mesh(ribbon(T, wave(s), { uTile: 0.6, vTile: 3 }), steel); m.castShadow = m.receiveShadow = true; scene.add(m); }
  {
    const step = 2, count = Math.floor(T.N / step) * 2, posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 1.0, 0.12), new THREE.MeshStandardMaterial({ color: 0x8d9296, metalness: 1, roughness: 0.55 }), count), M = new THREE.Matrix4();
    let q = 0;
    for (let i = 0; i < T.N - step + 1; i += step) for (const s of [1, -1]) {
      M.makeRotationY(T.th[i]); M.setPosition(T.x[i] + T.nx[i] * s * (edge + 0.08), T.y[i] + 0.45, T.z[i] + T.nz[i] * s * (edge + 0.08));
      if (q < count) posts.setMatrixAt(q++, M);
    }
    posts.count = q; posts.castShadow = true; scene.add(posts);
  }

  // start line and gantry
  {
    const check = canvasTex(256, 32, (x, w, h) => { for (let a = 0; a < 16; a++) for (let b = 0; b < 2; b++) { x.fillStyle = (a + b) % 2 ? '#111' : '#eee'; x.fillRect(a * 16, b * 16, 16, 16); } });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(2 * W - 0.6, 1.4), new THREE.MeshStandardMaterial({ map: check, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    line.rotation.x = -Math.PI / 2; const hold = new THREE.Group(); hold.add(line);
    hold.position.set(T.x[0], T.y[0] + 0.006, T.z[0]); hold.rotation.y = T.th[0]; line.receiveShadow = true; scene.add(hold);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.7, roughness: 0.45 }), gan = new THREE.Group();
    const span = 2 * W + 5;
    for (const s of [1, -1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.6, 0.5), dark); leg.position.set(s * span / 2, 3.8, 0); gan.add(leg); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 1.1, 0.7), dark); beam.position.y = 7.4; gan.add(beam);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.9), new THREE.MeshStandardMaterial({ map: canvasTex(1024, 104, (x, w, h) => { x.fillStyle = '#111316'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = 'italic 800 78px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('APEX GP · HARBOR RING', w / 2, h / 2 + 4); }), roughness: 0.5 }));
    board.position.set(0, 7.4, -0.36); board.rotation.y = Math.PI; gan.add(board);
    gan.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const i = 8; gan.position.set(T.x[i], T.y[i], T.z[i]); gan.rotation.y = T.th[i]; scene.add(gan);
  }

  // sponsor boards on the outside of corners and braking distance boards before them
  {
    const names = [['VORTEX OIL', '#0b3d91', '#ffd21a'], ['APEX GP', '#c1121f', '#ffffff'], ['NOVA TYRES', '#111316', '#f4f1ec'], ['SOLAR ENERGY', '#ff8a1e', '#111316'], ['POLAR AIR', '#e9eef2', '#0d2a66']];
    const mats = names.map(([txt, bg, fg]) => new THREE.MeshStandardMaterial({ roughness: 0.55, map: canvasTex(512, 96, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = 'italic 800 58px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, w / 2, h / 2 + 3); }) }));
    const geo = new THREE.BoxGeometry(6, 1.1, 0.08), back = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.8 });
    let q = 0;
    for (let i = 0; i < T.N; i += 3) {
      if (Math.abs(T.k[i]) < 0.004) continue;
      const s = T.k[i] > 0 ? -1 : 1, m = new THREE.Mesh(geo, [back, back, back, back, mats[Math.floor(q++ / 4) % mats.length], back]);
      m.position.set(T.x[i] + T.nx[i] * s * (edge + 0.9), T.y[i] + 1.75, T.z[i] + T.nz[i] * s * (edge + 0.9));
      m.rotation.y = T.th[i] + (s > 0 ? -Math.PI / 2 : Math.PI / 2); m.castShadow = true; scene.add(m);
    }
    const sign = n => new THREE.MeshStandardMaterial({ roughness: 0.5, map: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#f2f2ee'; x.fillRect(0, 0, w, h); x.fillStyle = '#111'; x.font = '800 66px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, w / 2, h / 2 + 4); }) });
    const sm = { 150: sign('150'), 100: sign('100'), 50: sign('50') }, sg = new THREE.BoxGeometry(1.3, 1.3, 0.06);
    for (let i = 0; i < T.N; i++) {
      const hard = Math.abs(T.k[i]) > 0.0065 && Math.abs(T.k[(i + T.N - 1) % T.N]) <= 0.0065; if (!hard) continue;
      let straight = true; for (let b = 20; b < 110; b += 10) if (Math.abs(T.k[(i - b + T.N) % T.N]) > 0.003) straight = false;
      if (!straight) continue;
      for (const dist of [150, 100, 50]) {
        const j = (i - Math.round(dist / T.ds) + T.N) % T.N, s = T.k[i] > 0 ? -1 : 1, m = new THREE.Mesh(sg, [back, back, back, back, sm[dist], sm[dist]]);
        m.position.set(T.x[j] + T.nx[j] * s * (W + 4.5), T.y[j] + 1.0, T.z[j] + T.nz[j] * s * (W + 4.5)); m.rotation.y = T.th[j] + Math.PI; m.castShadow = true; scene.add(m);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), back); post.position.copy(m.position); post.position.y = T.y[j] + 0.2; scene.add(post);
      }
    }
  }

  // keep the shadow box around the car, snapped to whole shadow pixels so shadows do not shimmer
  const tmp = new THREE.Vector3();
  function follow(x, y, z) {
    const px = 140 / 4096; tmp.set(Math.round(x / px) * px, y, Math.round(z / px) * px);
    sun.target.position.copy(tmp); sun.position.copy(tmp).addScaledVector(sunDir, 220);
  }
  return { scene, sun, sunDir, follow };
}
