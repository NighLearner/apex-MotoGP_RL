// Everything you see except the car: sky and light, road, kerbs, grass, barriers, start gantry.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { CAR } from './car.js';
import { dressTrack, advertStretches } from './trackside.js';
import { paintRoad } from './road.js';
import { makeSea } from './sea.js';
import { fitRunoff, gridSlot, pitSpot, kerbAt, kerbWidth, kerbPaint, openEnds } from './track.js';
import { buildPit } from './pit.js';
import { boardOrder, boardWords, loadSponsorArt } from './sponsors.js';
import { cacheShadows } from './shadows.js';
import { tintGrass } from './grasstint.js';
import { device } from './stats.js';

const TL = new THREE.TextureLoader(), texCache = new Map();
// Every file a circuit needs from the server. The loading screen downloads these first so it can show real progress;
// a file missing from this list still loads, only without being counted.
// Light first. The six big ground pictures and the sky arrive at half size (1.6 + 0.9 MB in place of 6.5 + 3.5 MB), so
// the first drive starts sooner. The full ones are fetched behind the game (fetchFull) and put in place at a moment
// when nothing is moving (sharpen). ?fullfirst = the full ones from the start, as it was; ?halfonly = the full ones are never fetched (main.js).
const BIG = ['asphalt_track', 'sparse_grass'].flatMap(n => ['arm', 'diff', 'nor'].map(k => `${n}_${k}.webp`)), half = f => f.replace('.webp', '_1k.webp');
let full = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fullfirst');
export const WORLD_FILES = [full ? '/assets/sky/sky_2k.hdr' : '/assets/sky/sky_1k.hdr', '/assets/trees.webp', '/assets/tex/metal_plate_rough.webp', ...BIG.map(f => '/assets/tex/' + (full ? f : half(f)))];
const skyCache = {}, fullPics = new Map(); let fullSky = null, fetching = null;
// Fetches the full pictures (and the full sky when `sky`), one after another so that they never crowd out what the
// game itself is downloading. Answers true when all of them are here.
export function fetchFull(sky) {
  if (full) return Promise.resolve(false);
  return fetching || (fetching = (async () => {
    try {
      for (const f of BIG) {
        const r = await fetch('/assets/tex/' + f); if (!r.ok) return false;
        const img = new Image(), url = URL.createObjectURL(await r.blob());
        await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; });
        fullPics.set(f, img);
      }
      if (sky) {
        const packed = typeof DecompressionStream === 'function', r = await fetch('/assets/sky/sky_2k.hdr' + (packed ? '.packed' : '')); if (!r.ok) return false;
        const buf = await (packed ? new Response(r.body.pipeThrough(new DecompressionStream('gzip'))) : r).arrayBuffer(), url = URL.createObjectURL(new Blob([buf]));
        fullSky = await new HDRLoader().loadAsync(url); URL.revokeObjectURL(url); fullSky.mapping = THREE.EquirectangularReflectionMapping;
      }
      return true;
    } catch { return false; }
  })());
}
// Puts the full pictures in place of the half-size ones, in every material that uses them, and the full sky into
// `scene` (the world on screen, if there is one). A picture that changes size has to be let go of first.
export function sharpen(scene) {
  if (full || fullPics.size < BIG.length) return false;
  full = true;
  for (const t of texCache.values()) if (t.userData.full) { t.dispose(); t.image = fullPics.get(t.userData.full); t.needsUpdate = true; delete t.userData.full; }
  if (fullSky) {
    const old = skyCache['sky_1k.hdr']; skyCache['sky_2k.hdr'] = Promise.resolve(fullSky);
    if (scene && old) old.then(o => { if (scene.environment === o) scene.environment = fullSky; if (scene.background === o) scene.background = fullSky; }); // the half-size sky is not let go of: the menu's room may still be lit by it
    delete skyCache['sky_1k.hdr'];
  }
  return true;
}
function tex(file, rx, ry, srgb, aniso) {
  const key = file + '|' + rx + '|' + ry + '|' + srgb; if (texCache.has(key)) return texCache.get(key);
  const lite = !full && BIG.includes(file), t = TL.load('/assets/tex/' + (lite ? half(file) : file)); texCache.set(key, t); t.userData.shared = true; t.userData.pic = file; if (lite) t.userData.full = file;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function pbr(name, rx, ry, aniso, extra = {}) {
  const arm = tex(name + '_arm.webp', rx, ry, false, aniso);
  return new THREE.MeshStandardMaterial({ map: tex(name + '_diff.webp', rx, ry, true, aniso), normalMap: tex(name + '_nor.webp', rx, ry, false, aniso), roughnessMap: arm, aoMap: arm, metalness: 0, ...extra });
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
// The newer look (only where the track carries a plan of its sides, track.js planSides): grass that is dry and pale, as
// beside a real circuit in summer, in patches of straw and of green.
const GR2 = [1.15, 2.15, 4.6], STRAW = [1.75, 2.3, 6.2];
const grass2 = (x, z) => { const k = 0.8 + 0.4 * fbm(x * 0.012, z * 0.012), t = THREE.MathUtils.smoothstep(fbm(x * 0.045 + 9, z * 0.045), 0.38, 0.62); return [k * (GR2[0] + (STRAW[0] - GR2[0]) * t), k * (GR2[1] + (STRAW[1] - GR2[1]) * t), k * (GR2[2] + (STRAW[2] - GR2[2]) * t)]; };

// A strip that follows the track. profile = [{ d: metres to the left of the centre line, h: height above the road }, ...] from left to right.
function ribbon(T, profile, { on = () => true, uTile = 1, vTile = 1, color, worldUV = 0 } = {}) {
  const pos = [], uv = [], col = [], idx = [], C = profile.length;
  const d0 = profile.map(p => typeof p.d === 'function' ? p.d(0) : p.d);
  let across = [0]; for (let c = 1; c < C; c++) across[c] = across[c - 1] + Math.hypot(d0[c] - d0[c - 1], profile[c].h - profile[c - 1].h);
  if (profile[0].u !== undefined) across = profile.map(p => p.u); // given outright, for a strip whose width changes along the lap
  const row = new Int32Array(T.N + 1).fill(-1); let n = 0;
  for (let i = 0; i <= T.N; i++) {
    const j = i % T.N; if (!on(j) && !on((j + T.N - 1) % T.N)) continue;
    row[i] = n;
    for (let c = 0; c < C; c++) {
      const p = profile[c], dd = typeof p.d === 'function' ? p.d(j) : p.d, x = T.x[j] + T.nx[j] * dd, z = T.z[j] + T.nz[j] * dd; // d may depend on where along the lap we are
      pos.push(x, T.y[j] + (p.hOf ? p.hOf(j) : p.h), z);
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
// The same strip as meshes of about 250 m each, so the parts of the lap that are out of view are not drawn.
// The pieces share one set of points; each has its own triangle list and its own bounds.
function strip(scene, T, profile, opts, material, flags = {}) {
  const pieces = [], g = ribbon(T, profile, opts), idx = g.index.array, pos = g.attributes.position, per = (profile.length - 1) * 6, rows = idx.length / per, CH = 128;
  for (let r0 = 0; r0 < rows; r0 += CH) {
    const sub = idx.slice(r0 * per, Math.min(rows, r0 + CH) * per), p = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3();
    for (const k in g.attributes) p.setAttribute(k, g.attributes[k]);
    p.setIndex(new THREE.BufferAttribute(sub, 1));
    for (let q = 0; q < sub.length; q += 3) box.expandByPoint(v.fromBufferAttribute(pos, sub[q]));
    p.boundingBox = box; p.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); p.boundingSphere.radius += 3;
    const m = new THREE.Mesh(p, material); Object.assign(m, flags); scene.add(m); pieces.push(m);
  }
  return pieces;
}

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

// Gravel for a run-off trap: small pale stones, drawn here (no file to download). The bumps are the grass scan's.
function gravelMaterial(aniso) {
  const map = canvasTex(256, 256, (x, w, h) => {
    const im = x.createImageData(w, h), d = im.data; let s = 7;
    const r = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    for (let i = 0; i < w * h; i++) { const v = 0.72 + 0.5 * r(), warm = 0.94 + 0.12 * r(), dark = r() < 0.06 ? 0.55 : 1; d[i * 4] = 196 * v * dark; d[i * 4 + 1] = 180 * v * dark * warm; d[i * 4 + 2] = 138 * v * dark * warm * warm; d[i * 4 + 3] = 255; }
    x.putImageData(im, 0, 0);
  });
  map.anisotropy = Math.min(8, aniso);
  return new THREE.MeshStandardMaterial({ map, normalMap: tex('sparse_grass_nor.webp', 1, 1, false, Math.min(8, aniso)), roughness: 1, metalness: 0, vertexColors: true });
}

// The paints a kerb can have (the aerial photos show them: Spa's outer kerbs are yellow and red, COTA's are blue): two colours in turn along the kerb
const KERB_PAINT = { red: ['#c1121f', '#b01f29'], white: ['#d8d8d2', '#d6d4cb'], blue: ['#1c58a8', '#1f5fa8'], yellow: ['#e4b40f', '#e2b514'] }; // [plain look, newer look]
const paintColours = (pal, look) => pal.split('/').map(n => KERB_PAINT[n][look]);
// The newer look's kerbs: the same shape and place as before (the grip code knows that shape), but with paint that is
// worn and marked by tyres, a ribbed top, and ends that taper into the road's edge over six metres.
function newKerbs(scene, T, { run, corner, strip, canvasTex, aniso }) {
  const N = T.N, H = T.hw, r = seeded(11);
  const mapOf = ([top, bot]) => canvasTex(128, 512, (x, w, h) => {
    x.fillStyle = bot; x.fillRect(0, 0, w, h); x.fillStyle = top; x.fillRect(0, 0, w, h / 2);
    for (let k = 0; k < 900; k++) { x.fillStyle = `rgba(${r() < 0.5 ? '70,70,68' : '150,148,140'},${0.25 + 0.5 * r()})`; x.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 5); } // chips in the paint
    for (let k = 0; k < 26; k++) { const cx = w * (0.45 + 0.55 * r()), g = x.createLinearGradient(cx - 9, 0, cx + 9, 0); g.addColorStop(0, 'rgba(20,20,22,0)'); g.addColorStop(0.5, `rgba(20,20,22,${0.1 + 0.25 * r()})`); g.addColorStop(1, 'rgba(20,20,22,0)'); x.fillStyle = g; const y0 = r() * h; x.fillRect(cx - 9, y0, 18, h * (0.3 + 0.7 * r())); x.fillRect(cx - 9, 0, 18, Math.max(0, y0 + h * 0.6 - h)); } // rubber, on the half towards the road
    const d = x.createLinearGradient(0, 0, w, 0); d.addColorStop(0, 'rgba(60,52,40,0.3)'); d.addColorStop(0.35, 'rgba(60,52,40,0)'); x.fillStyle = d; x.fillRect(0, 0, w, h);                             // dirt along the outer edge
    x.fillStyle = 'rgba(30,30,30,0.5)'; x.fillRect(0, 0, w, 2); x.fillRect(0, h / 2 - 1, w, 2);                                                                                                           // the joint between two blocks
  });
  const bump = canvasTex(4, 64, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h / 8); g.addColorStop(0, '#404040'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, '#404040'); for (let k = 0; k < 8; k++) { x.save(); x.translate(0, k * h / 8); x.fillStyle = g; x.fillRect(0, 0, w, h / 8); x.restore(); } }, false);
  const maps = (T.kerbPal || ['red/white']).map(pal => mapOf(paintColours(pal, 1))); maps.forEach(m => { m.anisotropy = aniso; }); bump.anisotropy = aniso;
  const mats = maps.map(map => new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 2.2, roughness: 0.62 }));
  for (const s of [1, -1]) {
    const on = j => kerbAt(T, s, j, corner(j), run(s, j) > 1.6), w = new Float32Array(N);
    for (let j = 0; j < N; j++) { if (!on(j)) continue; let k = 4; for (let q = 1; q <= 3; q++) if (!on((j + q) % N) || !on((j - q + N) % N)) { k = q; break; } w[j] = Math.min(1, k / 3); }
    // from the outer edge in to the road; u runs the same way on both sides, so the rubber is always on the road's half
    const pts = [[1.3, 0.0, 0], [1.0, 0.06, 0.3], [0.15, 0.03, 1.15], [-0.02, 0.006, 1.3]].map(([o, h, u]) => ({ d: j => s * (H[j] + (o > 0 ? o * w[j] : o)), h, hOf: j => h * (o > 0 ? w[j] : 1), u }));
    if (s < 0) pts.reverse();
    mats.forEach((mat, pi) => strip(scene, T, pts, { on: j => on(j) && kerbPaint(T, s, j) === pi, uTile: 1.3, vTile: 2.6 }, mat, { receiveShadow: true, name: 'kerb' }));
  }
}
const seeded = n => { let s = n; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
// A wall of painted concrete blocks, three to a run of 7.5 m, in the colours of the circuit's country where it has them.
const WALL_COLOURS = { suzuka: ['#c4202a', '#ecebe6', '#c4202a'], monza: ['#1f8a4c', '#ecebe6', '#c4202a'], spa: ['#1b1b1d', '#e9c41d', '#c4202a'], silverstone: ['#1d3f8f', '#ecebe6', '#c4202a'], monaco: ['#c4202a', '#ecebe6', '#c4202a'], interlagos: ['#1f8a4c', '#e9c41d', '#1d3f8f'] };
function blockWall(canvasTex, id) {
  const cols = WALL_COLOURS[id] || ['#c4202a', '#ecebe6', '#c4202a'], r = seeded(5);
  const map = canvasTex(64, 384, (x, w, h) => {
    const face = Math.round(w * 1.15 / 1.5);
    cols.forEach((c, k) => { x.fillStyle = c; x.fillRect(0, k * h / 3, face, h / 3); });
    x.fillStyle = '#9a9c9d'; x.fillRect(face, 0, w - face, h);                                                              // the top of the wall is bare concrete
    for (let k = 0; k < 140; k++) { x.fillStyle = `rgba(40,40,42,${0.05 + 0.1 * r()})`; x.fillRect(r() * face, r() * h, 2 + r() * 6, 1 + r() * 2); } // scuffs
    const d = x.createLinearGradient(0, 0, face, 0); d.addColorStop(0, 'rgba(45,40,32,0.5)'); d.addColorStop(0.3, 'rgba(45,40,32,0)'); x.fillStyle = d; x.fillRect(0, 0, face, h); // dirt along the foot
    x.fillStyle = 'rgba(25,25,27,0.6)'; for (let k = 0; k < 3; k++) x.fillRect(0, k * h / 3, w, 2);                      // the gaps between blocks
  });
  return new THREE.MeshStandardMaterial({ map, roughness: 0.8, side: THREE.DoubleSide });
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

// line = the racing line (raceline.js), for where the rubber lies on the road
export async function buildWorld(renderer, T, line) {
  await loadSponsorArt(); // the sponsors' logos, before any board is drawn
  const scene = new THREE.Scene(), aniso = renderer.capabilities.getMaxAnisotropy();
  const LIGHT = T.side && T.side.light; // a trial of other light for the newer look: another sky, more haze, a warmer sun
  const skyFile = LIGHT && LIGHT.skyFile || (full && (fullSky || !fetching) ? 'sky_2k.hdr' : 'sky_1k.hdr'), hdr = await (skyCache[skyFile] || (skyCache[skyFile] = new HDRLoader().loadAsync('/assets/sky/' + skyFile)));
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  // The sky picture's own sun is in its light too, and that part is never shadowed. So the sky is turned down and the
  // sun lamp up until a shadow on the road is a little under half as bright as the road in the sun (it was 72%).
  scene.background = hdr; scene.environment = hdr; scene.environmentIntensity = 0.45;
  scene.fog = new THREE.FogExp2(0xb9cbdc, 0.00042);
  if (LIGHT) { scene.fog.density *= LIGHT.haze; scene.fog.color.set(LIGHT.fog || 0xb9cbdc); scene.backgroundIntensity = LIGHT.sky; if (LIGHT.env) scene.environmentIntensity = LIGHT.env; }
  if (LIGHT && LIGHT.top) {
    // The sky drawn by the game itself, not as the plain backdrop: a clear sky's own picture is many times brighter towards
    // the sun than away from it, and shown plainly that side burns out to white. Here its brightness is eased towards a
    // ceiling (top) while its colour is kept, so the sky stays blue all the way round.
    scene.background = null;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: { map: { value: hdr }, k: { value: LIGHT.sky }, top: { value: LIGHT.top }, rich: { value: LIGHT.rich || 1 } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform float k, top, rich; varying vec3 vDir; void main() { vec3 d = normalize(vDir); vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5); vec3 c = texture2D(map, uv).rgb * k; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = max(mix(vec3(l), c, rich), 0.0) / (1.0 + l / top); gl_FragColor = vec4(c, 1.0); }' }));
    dome.frustumCulled = false; dome.renderOrder = -10; dome.name = 'sky'; dome.onBeforeRender = (r, s, cam) => { dome.position.setFromMatrixPosition(cam.matrixWorld); dome.updateMatrixWorld(); };
    scene.add(dome);
  }

  const sunDir = findSun(hdr);
  const sun = new THREE.DirectionalLight(LIGHT && LIGHT.sunCol || 0xfff1dc, 5.0 * (LIGHT ? LIGHT.sun : 1));
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04;
  const sc = sun.shadow.camera; sc.left = -100; sc.right = 100; sc.top = 100; sc.bottom = -100; sc.near = 1; sc.far = 500; // shadows for 100 m round the car
  scene.add(sun, sun.target);

  if (!T.runL) fitRunoff(T, CAR.runoff);
  const W = T.halfW, H = T.hw, edge = W + CAR.runoff; // W: the circuit's usual half width; H[j]: the real half width at sample j
  // room between the road's edge and the barrier on side s (1 = left, -1 = right) at sample j; 0 = no barrier there
  const opened = (s, j) => T.openL ? (s > 0 ? T.openL : T.openR)[j] : 0; // open tarmac (track.js): the sides are drawn only to where the barrier was, the traced area covers the rest
  const run = (s, j) => opened(s, j) || (s > 0 ? T.runL[j] : T.runR[j]), hasWall = (s, j) => run(s, j) > 0.3 && !(T.openL && (s > 0 ? T.openL : T.openR)[j])
    && !(T.bareL && (s > 0 ? T.bareL : T.bareR)[(j + 1) % T.N]); // a barrier ends square before a bare apex (track.js), not on a slant to the road's edge
  const corner = i => Math.abs(T.k[i]) > 0.0035 || Math.abs(T.k[(i + 12) % T.N]) > 0.0035 || Math.abs(T.k[(i + T.N - 12) % T.N]) > 0.0035;

  // the road's surface: asphalt, rubber, tyre marks and seams (road.js)
  const SIDES = T.side || null, LOOK = T.side && T.side.full ? T.side : null; // SIDES: the plan of the road's sides (gravel traps, on every circuit); LOOK: the rest of the newer look, where it is asked for (?look2)
  paintRoad(scene, T, { line, strip, pbr, aniso, noise, fbm, look: !!LOOK });

  // painted edge lines
  const paint = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const s of [1, -1]) strip(scene, T, [{ d: j => s * (H[j] - 0.25) + 0.1, h: 0.004 }, { d: j => s * (H[j] - 0.25) - 0.1, h: 0.004 }], {}, paint, { receiveShadow: true });

  // kerbs through the corners
  const kerbTex = canvasTex(64, 256, (x, w, h) => { // T.kerbColours: the circuit's own kerb paint in order along the kerb (Monza: red, white, green, white)
    const c = T.kerbColours || ['#c1121f', '#d8d8d2']; c.forEach((col, k) => { x.fillStyle = col; x.fillRect(0, k * h / c.length, w, h / c.length + 1); });
    if (T.kerbColours) for (let k = 0; k < 500; k++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '40,38,36' : '230,228,220'},${0.15 + 0.3 * Math.random()})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 4); } // chipped, dirty paint
  });
  kerbTex.anisotropy = aniso;
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.6 });
  // one material per paint the circuit's kerbs use (the first is the circuit's usual one)
  const kerbMats = (T.kerbPal || ['red/white']).map((pal, pi) => pi === 0 ? kerbMat : new THREE.MeshStandardMaterial({ map: Object.assign(canvasTex(64, 256, (x, w, h) => { const c = paintColours(pal, 0); c.forEach((col, k) => { x.fillStyle = col; x.fillRect(0, k * h / c.length, w, h / c.length + 1); }); }), { anisotropy: aniso }), roughness: 0.6 }));
  if (LOOK) newKerbs(scene, T, { run, corner, strip, canvasTex, aniso });
  else for (const s of [1, -1]) {
    const kw = j => kerbWidth(T, s, j), prof = s > 0 ? [{ d: j => H[j] + kw(j), h: 0.0 }, { d: j => H[j] + kw(j) - 0.3, h: 0.06 }, { d: j => H[j] + 0.15, h: 0.03 }, { d: j => H[j] - 0.02, h: 0.006 }] : [{ d: j => -H[j] + 0.02, h: 0.006 }, { d: j => -H[j] - 0.15, h: 0.03 }, { d: j => -H[j] - kw(j) + 0.3, h: 0.06 }, { d: j => -H[j] - kw(j), h: 0.0 }];
    kerbMats.forEach((mat, pi) => strip(scene, T, prof, { on: j => kerbAt(T, s, j, corner(j), run(s, j) > 1.6) && kerbPaint(T, s, j) === pi, uTile: 1.3, vTile: T.kerbColours ? (T.kerbBlock || 2.4) * T.kerbColours.length : 2.6 }, mat, { receiveShadow: true, name: 'kerb' }));
  }

  let groundAt = () => -1e9; const lateGround = []; // dirt and paths traced beside the track: laid on the ground once its heights exist (below)
  // grass beside the track, then open ground with gentle hills
  const grassMat = pbr('sparse_grass', 1, 1, Math.min(8, aniso), { vertexColors: true, roughness: 1 }); // the road keeps the sharpest filtering; grass does not need it
  tintGrass(T, grassMat, { detail: true }); /* where the circuit has its grass's colour from the photo, that colour and the scan's blades */
  const GT = T.sides && T.sides.grassTint, tint = c => GT ? [c[0] * GT[0], c[1] * GT[1], c[2] * GT[2]] : c; // a circuit's own grass, measured off its photo (Monza is green, not straw)
  const gcol = LOOK ? (j, c, x, z) => tint(grass2(x, z)) : (j, c, x, z) => { const k = grassTint(x, z); return tint([k * GR[0], k * GR[1], k * GR[2]]); };
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x8b8e90, roughness: 0.93, metalness: 0 });
  const GFIT = [[0.593, 0.573, 0.501], [0.951, 0.896, 0.816]];
  const GB = T.sides && T.sides.ground, GM = GB && (() => { // the picture covers GB.w x GB.h cells of GB.cell metres from (x0, z0)
    const gTex = new THREE.TextureLoader().load('/circuits/' + GB.file); gTex.colorSpace = THREE.SRGBColorSpace; gTex.anisotropy = aniso; gTex.flipY = false;
    const m = new THREE.MeshStandardMaterial({ map: gTex, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // the picture is laid by world position, not by the strip's own texture coordinates; a grain finer than the photo's
    // half metre keeps it from looking smeared up close
    m.onBeforeCompile = sh => {
      sh.uniforms.gBox = { value: new THREE.Vector4(GB.x0, GB.z0, GB.w * GB.cell, GB.h * GB.cell) };
      // what to feed the lighting so that the game shows the photo's own colour: S * colour ^ G for each of red, green, blue, then
      // a tenth more colourful (the game's tone curve washes colour out: gravel came out greyer, green paint duller),
      // fitted from pictures taken straight down against the photo (tools/circuits/ground/colour_check.py)
      sh.uniforms.gS = { value: new THREE.Vector3(...GFIT[0]) }; sh.uniforms.gG = { value: new THREE.Vector3(...GFIT[1]) };
      sh.uniforms.gAsph = { value: tex('asphalt_track_diff.webp', 1, 1, true, aniso) }; sh.uniforms.gGrav = { value: gravelMaterial(aniso).map };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 gBox; varying vec2 vGround;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvec4 gw = modelMatrix * vec4(position, 1.0); vGround = (gw.xz - gBox.xy) / gBox.zw;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 gBox; uniform vec3 gS, gG; uniform sampler2D gAsph, gGrav; varying vec2 vGround;').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); /* lit as level ground whichever way a triangle lies: the 40 m strip folds over itself inside a tight corner */').replace('#include <map_fragment>', ['vec4 sampledDiffuseColor = texture2D(map, vGround); sampledDiffuseColor.rgb = gS * pow(sampledDiffuseColor.rgb, gG); { float y = dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); sampledDiffuseColor.rgb = max(y + (sampledDiffuseColor.rgb - y) * 1.1, 0.0); } diffuseColor *= sampledDiffuseColor; vec2 gq = vGround * gBox.zw;',
        // the photo gives the colour at half a metre; the grain under it comes from the surface: asphalt on tarmac and paint, stones on pale, gravel and dirt (as light and dark only: the hue is the photo's)
        'float gw = smoothstep(0.86, 0.97, sampledDiffuseColor.a); const vec3 gY = vec3(0.2126, 0.7152, 0.0722); float ga = dot(texture2D(gAsph, gq / 3.6).rgb, gY) / max(dot(textureLod(gAsph, vec2(0.5), 12.0).rgb, gY), 0.02); float gg = dot(texture2D(gGrav, gq / 1.7).rgb, gY) / max(dot(textureLod(gGrav, vec2(0.5), 12.0).rgb, gY), 0.02);',
        'diffuseColor.rgb *= clamp(mix(mix(1.0, gg, 0.7), mix(1.0, ga, 0.8), gw), 0.4, 1.6);'].join('\n'));
    };
    m.map.channel = 0; return m; })();
  for (const s of [1, -1]) {
    // grass out to the barrier and a step beyond it; narrower where the barrier is close
    const ds = [(r, j) => H[j] - 0.3, (r, j) => H[j] + r * 0.4, (r, j) => H[j] + r * 0.8, (r, j) => H[j] + r + Math.min(0.5, 0.2 + r * 0.1)];
    let prof = ds.map(f => ({ d: j => s * f(run(s, j), j), h: -0.03 })); if (s > 0) prof.reverse();
    // Behind the barrier a concrete wall goes down to the ground, for where this stretch stands above a lower one (Monaco).
    // It stays on this stretch's own side of the midway line to its neighbour; at a crossover (no room at all) it is only a lip.
    const top = j => H[j] + run(s, j) + Math.min(0.5, 0.2 + run(s, j) * 0.1), wall = [{ d: j => s * top(j), h: -0.03 }, { d: j => s * (top(j) + 0.25), h: 0, hOf: j => run(s, j) < 0.3 ? -0.3 : T.bridge[j] ? -1.0 : -45 }]; // on a bridge the wall is only the deck's edge
    if (s > 0) wall.reverse();
    strip(scene, T, wall, { uTile: 6, vTile: 6, on: j => !(T.openL && (s > 0 ? T.openL : T.openR)[j]) }, wallMat, { receiveShadow: true, castShadow: true, name: 'wall' });
    if (SIDES && !GM) { // (where the photo's ground map exists it replaces the guessed run-off and gravel)
      // The grass is a strip along the road's edge, and beyond it lies what the plan says: more grass, a paved run-off or gravel.
      const g = s > 0 ? SIDES.gL : SIDES.gR, kind = s > 0 ? SIDES.kindL : SIDES.kindR, paint = s > 0 ? SIDES.paintL : SIDES.paintR;
      const end = j => Math.min(top(j), H[j] + g[j]), F = [0, 0.35, 0.7, 1];
      prof = F.map(f => ({ d: j => s * (H[j] - 0.3 + (end(j) - (H[j] - 0.3)) * f), h: -0.03 })); if (s > 0) prof.reverse();
      const PAINT = 2.2, cut = [j => end(j), j => end(j) + 0.02, j => Math.min(top(j), end(j) + PAINT), j => Math.min(top(j), end(j) + PAINT + 0.03), j => (end(j) + PAINT + top(j)) / 2 > top(j) ? top(j) : (end(j) + PAINT + top(j)) / 2, j => top(j)];
      let out = cut.map(f => ({ d: j => s * f(j), h: -0.022 })); if (s > 0) out.reverse();
      const col = c => s > 0 ? cut.length - 1 - c : c; // the column counted from the road outwards
      const pv = s > 0 ? SIDES.pvL : SIDES.pvR;
      if (pv) { // a paved band along the edge, then what the plan says beyond it
        let band = [0, 1].map(f => ({ d: j => s * (H[j] + 0.05 + (Math.min(top(j), H[j] + pv[j]) - H[j] - 0.05) * f), h: -0.026 })); if (s > 0) band.reverse();
        strip(scene, T, band, { on: j => pv[j] > 0, worldUV: 6.5, color: (j, c, x, z) => { const k = 1.25 * (0.86 + 0.28 * fbm(x * 0.05, z * 0.05)); return [k, k * 0.99, k * 0.96]; } }, SIDES.pavedMat || (SIDES.pavedMat = pbr('asphalt_track', 1, 1, Math.min(8, aniso), { vertexColors: true, roughness: 1 })), { receiveShadow: true, name: 'runoff' });
      }
      for (const K of [1, 2]) {
        if (!kind.some(v => v === K)) continue;
        const on = j => kind[j] === K && top(j) - end(j) > 0.05;
        if (K === 1) strip(scene, T, out, { on, worldUV: 6.5, color: (j, c, x, z) => {
          const k = 1.25 * (0.86 + 0.28 * fbm(x * 0.05, z * 0.05)), q = col(c), p = q === 1 || q === 2 ? paint[j] : 0; // fresh, dark tarmac; the band next to the kerb is painted
          return [k * (1 - p) + 1.9 * p, k * 0.99 * (1 - p) + 8.6 * p, k * 0.96 * (1 - p) + 3.4 * p];
        } }, SIDES.pavedMat || (SIDES.pavedMat = pbr('asphalt_track', 1, 1, Math.min(8, aniso), { vertexColors: true, roughness: 1 })), { receiveShadow: true, name: 'runoff' });
        else strip(scene, T, out, { on, worldUV: 1.7, color: (j, c, x, z) => { const k = 0.82 + 0.3 * fbm(x * 0.08, z * 0.08); return [k, k, k]; } }, SIDES.gravelMat || (SIDES.gravelMat = gravelMaterial(aniso)), { receiveShadow: true, name: 'gravel' });
      }
    }
    strip(scene, T, prof, { worldUV: 5, color: gcol }, grassMat, { receiveShadow: true, name: 'grass' });
    if (GM) { // open ground beside the road as the aerial photo shows it (tools/circuits/ground): its own colour, cut out where it is grass
      // out to 40 m whatever the barrier: the picture's own cut-out decides what shows (open ground traced past the game's barrier included)
      let gp = [0, 0.05, 0.12, 0.25, 0.5, 1].map(f => ({ d: j => s * (H[j] - 0.05 + 40 * f), h: -0.012 })); if (s > 0) gp.reverse();
      strip(scene, T, gp, {}, GM, { receiveShadow: true, name: 'ground-map' });
    }
  }
  // run-off areas traced from the aerial photo in their real shape (T.sides, track.js): tarmac and pale run-off, cut at the barrier
  if (T.sides && SIDES) {
    const near = (x, z) => { let b = 1e18, bi = 0; for (let i = 0; i < T.N; i += 2) { const d = (x - T.x[i]) ** 2 + (z - T.z[i]) ** 2; if (d < b) { b = d; bi = i; } } return bi; };
    const split = new TessellateModifier(3, 8), fine = new TessellateModifier(1, 12);
    // the photo's brightness over the traced corner: old, weathered tarmac and fresh dark strips shaded where they really are
    const SH = T.sides.shade, shadeAt = SH && (() => { const b = atob(SH.b64), g = new Uint8Array(b.length); for (let q = 0; q < b.length; q++) g[q] = b.charCodeAt(q);
      return (x, z) => { const fx = (x - SH.x0) / SH.s * SH.n - 0.5, fz = (z - SH.z0) / SH.s * SH.n - 0.5, ix = Math.max(0, Math.min(SH.n - 2, Math.floor(fx))), iz = Math.max(0, Math.min(SH.n - 2, Math.floor(fz))), u = Math.min(1, Math.max(0, fx - ix)), w = Math.min(1, Math.max(0, fz - iz)), at = (c, r) => g[r * SH.n + c];
        return (at(ix, iz) * (1 - u) + at(ix + 1, iz) * u) * (1 - w) + (at(ix, iz + 1) * (1 - u) + at(ix + 1, iz + 1) * u) * w; }; })();
    let layer = 0, skidAreas = [];
    const ribbon = (pts, w) => { const S2 = new THREE.Shape(), L = [], R = []; // a path of width w as an outline
      for (let q = 0; q < pts.length; q++) { const a = pts[Math.max(0, q - 1)], b = pts[Math.min(pts.length - 1, q + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; L.push([pts[q][0] - dz / l * w / 2, pts[q][1] + dx / l * w / 2]); R.push([pts[q][0] + dz / l * w / 2, pts[q][1] - dx / l * w / 2]); }
      return [...L, ...R.reverse()]; };
    for (const a of (T.sides.areas || []).filter(a => a.k !== 'open')) {
      layer++;
      const outline = a.line ? ribbon(a.line, a.w || 3) : a.p, dirt = a.k === 'dirt';
      let g = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2);
      g = (shadeAt && a.k === 'tarmac' ? fine : split).modify(g); if (g.index) g = g.toNonIndexed();
      const P = g.attributes.position, keep = [];
      for (let t = 0; t < P.count; t += 3) {
        const cx = (P.getX(t) + P.getX(t + 1) + P.getX(t + 2)) / 3, cz = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3, i = near(cx, cz);
        const side = (cx - T.x[i]) * T.nx[i] + (cz - T.z[i]) * T.nz[i], run = side > 0 ? T.runL[i] : T.runR[i];
        if (dirt || Math.abs(side) < H[i] + run + 0.1) keep.push(t); // (dirt and paths lie beyond the barrier: not cut)
      }
      if (!keep.length) continue;
      const pos = new Float32Array(keep.length * 9), uv = new Float32Array(keep.length * 6), col = new Float32Array(keep.length * 9), tile = a.k === 'tarmac' ? (shadeAt ? 3.6 : 6.5) : 1.7; // traced tarmac: finer grain, seen close from the car
      keep.forEach((t, q) => { for (let v = 0; v < 3; v++) {
        const x = P.getX(t + v), z = P.getZ(t + v), o = (q * 3 + v);
        pos[o * 3] = x; pos[o * 3 + 1] = (dirt ? 0 : T.y[near(x, z)] - 0.024) + layer * 0.002; pos[o * 3 + 2] = z; uv[o * 2] = x / tile; uv[o * 2 + 1] = z / tile;
        if (dirt) { const d = 0.75 + 0.35 * fbm(x * 0.15, z * 0.15); col[o * 3] = 0.42 * d; col[o * 3 + 1] = 0.37 * d; col[o * 3 + 2] = 0.29 * d; continue; } // trodden earth and sand
        if (shadeAt && a.k === 'tarmac') { const L = Math.min(3, Math.max(0.6, (shadeAt(x, z) / 74) ** 2)), old = Math.min(1, Math.max(0, (L - 1) / 0.9)), k = 1.9 * L * (0.94 + 0.12 * fbm(x * 0.6 + 7, z * 0.6)); col[o * 3] = k * 0.93; col[o * 3 + 1] = k * (1.06 - 0.03 * old); col[o * 3 + 2] = k * (1.18 - 0.06 * old); continue; } // 74 = the photo's fresh dark asphalt
        const k = (a.tone || 1) * (a.k === 'tarmac' ? 1.25 * (0.8 + 0.4 * fbm(x * 0.05, z * 0.05)) * (0.92 + 0.16 * fbm(x * 0.4 + 7, z * 0.4)) : 0.78 * (0.84 + 0.3 * fbm(x * 0.08, z * 0.08)) * (0.86 + 0.28 * fbm(x * 0.35 + 3, z * 0.35))); // patchy, as a run-off is
        col[o * 3] = k; col[o * 3 + 1] = a.k === 'tarmac' ? k * (a.tone ? 0.97 : 0.99) : k; col[o * 3 + 2] = a.k === 'tarmac' ? k * (a.tone ? 0.9 : 0.96) : k * 0.97; // the older surface is browner; pale aggregate patchy and a touch cool (photo 197,193,173)
      } });
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
      const mat = GM ? GM /* the photo ground: the trace gives the outline, the photo the colour */ : dirt ? (SIDES.dirtMat || (SIDES.dirtMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))) : a.k === 'tarmac' ? (SIDES.pavedMat || (SIDES.pavedMat = pbr('asphalt_track', 1, 1, Math.min(8, aniso), { vertexColors: true, roughness: 1 }))) : (SIDES.gravelMat || (SIDES.gravelMat = gravelMaterial(aniso)));
      const m = new THREE.Mesh(geo, mat); m.name = 'runoff'; m.receiveShadow = true; scene.add(m);
      if (a.k === 'tarmac') skidAreas.push(geo); if (dirt) lateGround.push([geo, layer * 0.002]);
    }
    // rubber on the run-off: black streaks where cars ran straight on, leaving the road's edge at a shallow angle
    if (skidAreas.length) {
      const g = mergeGeometries(skidAreas.map(q => q.clone())), P2 = g.attributes.position; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let v = 0; v < P2.count; v++) { x0 = Math.min(x0, P2.getX(v)); x1 = Math.max(x1, P2.getX(v)); z0 = Math.min(z0, P2.getZ(v)); z1 = Math.max(z1, P2.getZ(v)); }
      const S2 = Math.max(x1 - x0, z1 - z0), PX = 1024 / S2, rr = (q => () => (q = (q * 16807) % 2147483647) / 2147483647)(91);
      const tex = canvasTex(1024, 1024, (cx) => {
        cx.clearRect(0, 0, 1024, 1024); cx.lineCap = 'round';
        for (let i = 0; i < T.N; i += 3) for (const sd of [1, -1]) {
          const open = (sd > 0 ? T.pavedL : T.pavedR); if (!open || open[i] < 6 || rr() > 0.5) continue;
          const tx = -T.nz[i] * sd, tz = T.nx[i] * sd; // along the road (sign does not matter: runs both ways)
          const ang = (0.08 + rr() * 0.35) * (rr() < 0.5 ? 1 : -1), L = 12 + rr() * 35, ex = T.x[i] + T.nx[i] * sd * T.hw[i], ez = T.z[i] + T.nz[i] * sd * T.hw[i];
          let dx = T.tx ? T.tx[i] : -T.nz[i], dz = T.tz ? T.tz[i] : T.nx[i]; const ca = Math.cos(ang), sa = Math.sin(ang); [dx, dz] = [dx * ca - dz * sa, dx * sa + dz * ca];
          { const dn = dx * T.nx[i] + dz * T.nz[i]; if (dn * sd < 0) { dx -= 2 * dn * T.nx[i]; dz -= 2 * dn * T.nz[i]; } } // heading out, away from the road
          const bend = (rr() - 0.5) * 0.02, alpha = 0.12 + rr() * 0.28;
          for (const off of [-0.8, 0.8]) { // the two tyres of one car
            cx.strokeStyle = `rgba(14,13,12,${alpha})`; cx.lineWidth = 0.32 * PX; cx.beginPath();
            let px = ex - dz * off, pz = ez + dx * off, hx = dx, hz = dz;
            cx.moveTo((px - x0) * PX, (pz - z0) * PX);
            for (let q = 0; q < L; q += 1) { const c = Math.cos(bend), s3 = Math.sin(bend); [hx, hz] = [hx * c - hz * s3, hx * s3 + hz * c]; px += hx; pz += hz; cx.lineTo((px - x0) * PX, (pz - z0) * PX); }
            cx.stroke();
          }
        }
        for (let k = 0; k < 60; k++) { const x = rr() * 1024, y = rr() * 1024, rad = (3 + rr() * 9) * PX, gr = cx.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(20,19,18,${0.06 + rr() * 0.1})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = gr; cx.fillRect(x - rad, y - rad, 2 * rad, 2 * rad); } // dust and oil
      });
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const uv2 = new Float32Array(P2.count * 2); for (let v = 0; v < P2.count; v++) { uv2[v * 2] = (P2.getX(v) - x0) / S2; uv2[v * 2 + 1] = 1 - (P2.getZ(v) - z0) / S2; P2.setY(v, P2.getY(v) + 0.003); }
      g.setAttribute('uv', new THREE.BufferAttribute(uv2, 2)); g.deleteAttribute('color');
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); m.name = 'runoff-rubber'; m.receiveShadow = true; scene.add(m);
    }
  }
  // tyre walls traced from the photo: stacks of tyres, banded red and white, along their real line
  if (T.sides) {
    const tyres = (T.sides.lines || []).filter(l => l.k === 'tyres').concat(openEnds(T, hasWall, run)), list = [];
    const near = (x, z) => { let b = 1e18, bi = 0; for (let i = 0; i < T.N; i += 2) { const d = (x - T.x[i]) ** 2 + (z - T.z[i]) ** 2; if (d < b) { b = d; bi = i; } } return bi; };
    for (const { p } of tyres) for (let k = 0; k + 1 < p.length; k++) {
      const [ax, az] = p[k], [bx, bz] = p[k + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 0.62));
      for (let q = 0; q < n; q++) { const x = ax + (bx - ax) * (q + 0.5) / n, z = az + (bz - az) * (q + 0.5) / n; list.push([x, z, Math.floor((list.length) / 3) % 2]); }
    }
    if (list.length) {
      const g = new THREE.CylinderGeometry(0.31, 0.31, 0.24, 14), m = new THREE.MeshStandardMaterial({ roughness: 0.85 }), I = new THREE.InstancedMesh(g, m, list.length * 4), o = new THREE.Object3D(), red = new THREE.Color(0xb3241f), white = new THREE.Color(0xd8d6cf);
      list.forEach(([x, z, band], q) => { const y = T.y[near(x, z)]; for (let h = 0; h < 4; h++) { o.position.set(x, y + 0.12 + h * 0.24, z); o.updateMatrix(); I.setMatrixAt(q * 4 + h, o.matrix); I.setColorAt(q * 4 + h, band ? red : white); } });
      I.name = 'barrier'; I.castShadow = I.receiveShadow = true; scene.add(I);
    }
  }
  // painted run-off traced from the aerial photo (T.paint, track.js): the green bands behind the kerbs at the exits, and other patches
  const PAINT_COL = { green: 0x3d8a5f, blue: 0x7aa9c8, red: 0xb5322f, white: 0xe6e4dc };
  for (const p of (GM ? [] : T.paint || [])) { // (the photo's ground map holds the paint in its real colour; the corner traced by hand keeps its bands)
    if (!PAINT_COL[p.kind]) continue;
    const inside = j => p.a <= p.b ? j >= p.a && j <= p.b : j >= p.a || j <= p.b, s = p.s;
    const F4 = [0, 0.04, 0.18, 0.82, 0.96, 1]; // the outer columns fade into the tarmac: a painted edge is worn, not cut
    let prof = F4.map(f => ({ d: j => s * (H[j] + p.lo + (p.hi - p.lo) * f), h: -0.012 })); if (s > 0) prof.reverse();
    const c = new THREE.Color(PAINT_COL[p.kind]).multiplyScalar(7), tar = 1.25; // painted tarmac: the run-off's own grain shows through the paint
    strip(scene, T, prof, { on: inside, worldUV: 6.5, color: (j, cc, x, z) => {
      const q = s > 0 ? F4.length - 1 - cc : cc, edge = q === 0 || q === F4.length - 1, half = q === 1 || q === F4.length - 2, ends = Math.min(1, Math.min(((j - p.a + T.N) % T.N), ((p.b - j + T.N) % T.N)) / 3);
      const k = 0.85 + 0.3 * fbm(x * 0.3, z * 0.3), w = edge ? 0 : ends * (half ? 0.35 * fbm(x * 0.9 + 5, z * 0.9) + 0.15 : 0.75 + 0.25 * fbm(x * 0.5 + 3, z * 0.5)); // worn: patchy, and faded at both ends
      return [(c.r * w + tar * (1 - w)) * k, (c.g * w + tar * (1 - w)) * k, (c.b * w + tar * (1 - w)) * k]; } },
      SIDES && SIDES.paintMat || ((SIDES || {}).paintMat = pbr('asphalt_track', 1, 1, Math.min(8, aniso), { vertexColors: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), { receiveShadow: true, name: 'paint' });
  }
  {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < T.N; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); z0 = Math.min(z0, T.z[i]); z1 = Math.max(z1, T.z[i]); }
    x0 -= 800; x1 += 800; z0 -= 800; z1 += 800;
    const cell = 12, nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell);
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv, col = new Float32Array(p.count * 3);
    const PS = {}; T.sea = makeSea(T); // where the map has a coastline: the ground is carved away below the sea (sea.js)
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), z = p.getZ(v); let best = 1e18, bi = 0, cap = 1e9;
      // cap = the highest this point of ground may be without rising over ANY part of the road: level with a road for
      // a cell and a bit either side of it, then climbing away. Where a low stretch runs beside a high one (Monaco), the
      // nearest-road rule alone drew the hillside of the high road across the low one.
      for (let i = 0; i < T.N; i += 3) { const dx = x - T.x[i], dz = z - T.z[i], d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } if (d < 6400) { const c = T.y[i] + 0.5 * Math.max(0, Math.sqrt(d) - H[i] - 14); if (c < cap) cap = c; } }
      const dist = Math.sqrt(best), far = THREE.MathUtils.smoothstep(dist, edge + 20, 420);
      const level = T.pit && dist < 140 ? 1 - THREE.MathUtils.smoothstep(pitSpot(T, x, z, PS).out, 0, 30) : 0; // the ground is level under the pit lane and its buildings
      const hills = T.scene ? 0 : ((fbm(x * 0.0022 + 5, z * 0.0022) - 0.38) * 150 * far * far + (noise(x * 0.01, z * 0.01) - 0.5) * 5 * THREE.MathUtils.smoothstep(dist, edge + 8, 90) * (1 - level));
      p.setY(v, Math.min(T.y[bi] * (1 - far) + 4 * far - 0.9 + Math.max(hills, -3), cap - 0.9));
      uv.setXY(v, x / 5, z / 5);
      if (LOOK) { const k = grass2(x, z), g = grassTint(x, z) * (1 - 0.12 * far) * 1.25, a = THREE.MathUtils.smoothstep(dist, edge + 30, 260); // away from the circuit the land is greener
        col[v * 3] = k[0] + (g * GR[0] - k[0]) * a; col[v * 3 + 1] = k[1] + (g * GR[1] - k[1]) * a; col[v * 3 + 2] = k[2] + (g * GR[2] - k[2]) * a;
        if (GT) { col[v * 3] *= GT[0]; col[v * 3 + 1] *= GT[1]; col[v * 3 + 2] *= GT[2]; } }
      else { const k = grassTint(x, z) * (1 - 0.12 * far), q = tint([k * GR[0], k * GR[1], k * GR[2]]); col[v * 3] = q[0]; col[v * 3 + 1] = q[1]; col[v * 3 + 2] = q[2]; }
      const sea = T.sea && T.sea.carve(x, z, dist - H[bi], p.getY(v)); // the sea floor: sand at the shore, dark water further out (seen through the water); the land by the shore is brought down to the quay
      if (sea) { p.setY(v, sea.y); if (sea.sd > 0) { const a = THREE.MathUtils.smoothstep(sea.sd, 0, 70); col[v * 3] = 1.5 - 1.3 * a; col[v * 3 + 1] = 1.4 - 1.1 * a; col[v * 3 + 2] = 1.1 - 0.6 * a; } }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, grassMat); m.receiveShadow = true; scene.add(m);
    // height of the open ground at a point (for checks that it never covers the road)
    groundAt = (x, z) => { const fx = (x - x0) / (x1 - x0) * nx, fz = (z - z0) / (z1 - z0) * nz, ix = Math.max(0, Math.min(nx - 1, Math.floor(fx))), iz = Math.max(0, Math.min(nz - 1, Math.floor(fz))), u = fx - ix, w = fz - iz, y = (a, b) => p.getY(b * (nx + 1) + a); return (y(ix, iz) * (1 - u) + y(ix + 1, iz) * u) * (1 - w) + (y(ix, iz + 1) * (1 - u) + y(ix + 1, iz + 1) * u) * w; };
    for (const [g, up] of lateGround) { const P = g.attributes.position; for (let v = 0; v < P.count; v++) P.setY(v, groundAt(P.getX(v), P.getZ(v)) + 0.09 + up); P.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }
  }

  // steel barriers both sides, with posts
  const dull = !!T.sides, steel = new THREE.MeshStandardMaterial({ color: dull ? 0xa3a8ab : 0xb4b9bd, metalness: dull ? 0.75 : 1, roughness: dull ? 0.62 : 0.42, // traced circuits: weathered galvanised rail, not a mirror (Monza photo)
    roughnessMap: tex('metal_plate_rough.webp', 1, 1, false, aniso), side: THREE.DoubleSide });
  const wave = s => [0.28, 0.36, 0.44, 0.52, 0.6, 0.68, 0.76, 0.84, 0.92].map((h, q) => ({ d: j => s * (H[j] + run(s, j) - (q % 2 ? 0.07 : 0) - (q === 2 || q === 6 ? 0.03 : 0)), h }));
  const advertOn = advertStretches(T, { run, hasWall }); // along these stretches an advert wall stands in place of the steel (trackside.js)
  // the newer look: along a paved run-off or a gravel trap the barrier is a wall of painted blocks, not steel
  const paintedOn = LOOK ? (s, j) => (s > 0 ? LOOK.kindL : LOOK.kindR)[j] !== 0 && hasWall(s, j) && !advertOn(s, j) : () => false;
  for (const s of [1, -1]) strip(scene, T, wave(s), { on: j => hasWall(s, j) && !advertOn(s, j) && !paintedOn(s, j), uTile: 0.6, vTile: 3 }, steel, { castShadow: true, receiveShadow: true, name: 'barrier' });
  if (LOOK) for (const s of [1, -1]) {
    const face = j => s * (H[j] + run(s, j) - 0.07);
    strip(scene, T, [{ d: face, h: 0, u: 0 }, { d: face, h: 1.15, u: 1.15 }, { d: j => face(j) + s * 0.34, h: 1.15, u: 1.5 }], { on: j => paintedOn(s, j), uTile: 1.5, vTile: 7.5 }, LOOK.blockMat || (LOOK.blockMat = blockWall(canvasTex, T.id)), { castShadow: true, receiveShadow: true, name: 'barrier' });
  }
  // the underside of a bridge deck, so it is solid when seen from the road below
  if (T.bridge && T.bridge.some(v => v)) strip(scene, T, [{ d: j => H[j] + T.runL[j] + 0.75, h: -1.0 }, { d: j => -(H[j] + T.runR[j] + 0.75), h: -1.0 }], { on: j => T.bridge[j] === 1 }, new THREE.MeshStandardMaterial({ color: 0x77797c, roughness: 0.95, side: THREE.DoubleSide }), { castShadow: true, name: 'bridge deck' });
  // a tunnel (Monaco's, under the hotel): a roof and tall side walls round the road, and a row of lights on the roof. The roof faces down only,
  // so a camera above it still sees the car; it casts a shadow, which is what darkens the road inside.
  if (T.tunnel && T.tunnel.some(v => v)) {
    const TH = 5.8, wallTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#6b6d70'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1400; i++) { const v = 90 + Math.random() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v + 3},0.35)`; g.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 14, 2 + Math.random() * 8); } g.strokeStyle = 'rgba(30,30,32,0.5)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h); }),
      lightTex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff3cf'; g.fillRect(0, 10, w, 44); }, true),
      inTunnel = j => T.tunnel[j] === 1, edge = (s, j) => s * (H[j] + run(s, j) + 0.12);
    const shell = new THREE.MeshStandardMaterial({ map: wallTex, color: 0x8a8c90, roughness: 0.92, envMapIntensity: 0.3, emissive: 0x2a2b2e, side: THREE.DoubleSide });
    strip(scene, T, [{ d: j => edge(-1, j), h: TH }, { d: j => edge(1, j), h: TH }], { on: inTunnel, uTile: 6, vTile: 6 }, new THREE.MeshStandardMaterial({ map: wallTex, color: 0x77797d, roughness: 0.95, envMapIntensity: 0.25, emissive: 0x3a3b40 }), { castShadow: true, name: 'tunnel roof' });
    for (const s of [1, -1]) strip(scene, T, [{ d: j => edge(s, j), h: 0 }, { d: j => edge(s, j), h: TH }], { on: inTunnel, uTile: 6, vTile: 6 }, shell, { castShadow: true, receiveShadow: true, name: 'tunnel wall' });
    for (const d of [-2.6, 2.6]) strip(scene, T, [{ d: d - 0.5, h: TH - 0.06 }, { d, h: TH - 0.06 }], { on: inTunnel, uTile: 0.5, vTile: 4 }, new THREE.MeshBasicMaterial({ map: lightTex, color: 0xfff1c8 }), { name: 'tunnel lights' });
  }
  {
    const step = 2, count = Math.floor(T.N / step) * 2, posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 1.0, 0.12), new THREE.MeshStandardMaterial({ color: 0x8d9296, metalness: 1, roughness: 0.55 }), count), M = new THREE.Matrix4();
    let q = 0;
    for (let i = 0; i < T.N - step + 1; i += step) for (const s of [1, -1]) {
      if (!hasWall(s, i) || advertOn(s, i) || paintedOn(s, i)) continue; const e = H[i] + run(s, i) + 0.08;
      M.makeRotationY(T.th[i]); M.setPosition(T.x[i] + T.nx[i] * s * e, T.y[i] + 0.45, T.z[i] + T.nz[i] * s * e);
      if (q < count) posts.setMatrixAt(q++, M);
    }
    posts.count = q; posts.castShadow = true; scene.add(posts);
  }

  // start line and gantry
  const lamps = [];
  {
    const check = canvasTex(256, 32, (x, w, h) => { for (let a = 0; a < 16; a++) for (let b = 0; b < 2; b++) { x.fillStyle = (a + b) % 2 ? '#111' : '#eee'; x.fillRect(a * 16, b * 16, 16, 16); } });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(2 * H[0] - 0.6, 1.4), new THREE.MeshStandardMaterial({ map: check, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    line.rotation.x = -Math.PI / 2; const hold = new THREE.Group(); hold.add(line);
    hold.position.set(T.x[0], T.y[0] + 0.006, T.z[0]); hold.rotation.y = T.th[0]; line.receiveShadow = true; scene.add(hold);
    { // the starting grid: 22 boxes painted on the road, as on a real grid: a thick white line across in front of the car, a
      // line back along each side, and a short yellow mark on the middle for the driver to stop on
      const pos = [], idx = [], ypos = [], yidx = [], NOSE = 3.05, HALF = 1.35;
      const quad = (i, d, f0, f1, l0, l1) => { // a patch from f0 to f1 metres ahead of the slot and l0 to l1 metres to its left
        const P = quad.yellow ? ypos : pos, I = quad.yellow ? yidx : idx, b = P.length / 3; for (const [f, l] of [[f0, l0], [f1, l0], [f1, l1], [f0, l1]]) P.push(T.x[i] + T.nx[i] * (d + l) + T.tx[i] * f, T.y[i] + T.slope[i] * f + 0.009, T.z[i] + T.nz[i] * (d + l) + T.tz[i] * f);
        I.push(b, b + 1, b + 2, b, b + 2, b + 3);
      };
      for (let k = 0; k < 22; k++) { const g = gridSlot(T, k), i = Math.round(g.s / T.ds) % T.N;
        quad.yellow = false; quad(i, g.d, NOSE, NOSE + 0.34, -HALF, HALF); quad(i, g.d, NOSE - 2.6, NOSE, HALF - 0.16, HALF); quad(i, g.d, NOSE - 2.6, NOSE, -HALF, -HALF + 0.16);
        quad.yellow = true; quad(i, g.d, NOSE - 1.1, NOSE, -0.08, 0.08); }
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setIndex(idx); gg.computeVertexNormals();
      const marks = new THREE.Mesh(gg, new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); marks.receiveShadow = true; scene.add(marks);
      const yg = new THREE.BufferGeometry(); yg.setAttribute('position', new THREE.Float32BufferAttribute(ypos, 3)); yg.setIndex(yidx); yg.computeVertexNormals();
      const ym = new THREE.Mesh(yg, new THREE.MeshStandardMaterial({ color: 0xf2c81d, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); ym.receiveShadow = true; scene.add(ym);
    }
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.7, roughness: 0.45 }), gan = new THREE.Group();
    const span = 2 * H[0] + 5;
    for (const s of [1, -1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.6, 0.5), dark); leg.position.set(s * span / 2, 3.8, 0); gan.add(leg); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 1.1, 0.7), dark); beam.position.y = 7.4; gan.add(beam);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.9), new THREE.MeshStandardMaterial({ map: canvasTex(1024, 104, (x, w, h) => { x.fillStyle = '#111316'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = 'italic 800 78px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(('BROWSER GP · ' + T.name).toUpperCase(), w / 2, h / 2 + 4, w - 48); }), roughness: 0.5 }));
    board.position.set(0, 7.4, -0.36); board.rotation.y = Math.PI; gan.add(board);
    for (let q = 0; q < 5; q++) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.0, 0.3), dark); pod.position.set((q - 2) * 0.95, 6.3, -0.2); gan.add(pod);
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.21, 24), new THREE.MeshStandardMaterial({ color: 0x1a0505, emissive: 0xff1408, emissiveIntensity: 0, roughness: 0.4 }));
      lamp.position.set((q - 2) * 0.95, 6.3, -0.36); lamp.rotation.y = Math.PI; gan.add(lamp); lamps.push(lamp.material);
    }
    gan.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const i = 8; gan.position.set(T.x[i], T.y[i], T.z[i]); gan.rotation.y = T.th[i]; scene.add(gan);
  }

  // sponsor boards on the outside of corners and braking distance boards before them
  {
    const order = boardOrder(), names = [...new Set(order)]; // one material per sponsor; the boards go round in the order of their shares (sponsors.js)
    const mats = names.map(s => new THREE.MeshStandardMaterial({ roughness: 0.55, map: canvasTex(512, 96, (x, w, h) => { x.fillStyle = s.bg; x.fillRect(0, 0, w, h); boardWords(x, s, w / 2, h / 2, 58, w - 28); }) }));
    const back = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.8 }), fronts = mats.map(() => []), backs = [], M = new THREE.Matrix4(), E = new THREE.Euler();
    let q = 0;
    for (let i = 0; i < T.N; i += 3) {
      if (Math.abs(T.k[i]) < 0.004) continue;
      const s = T.k[i] > 0 ? -1 : 1; if (run(s, i) < 4 || opened(s, i)) continue; const e = H[i] + run(s, i) + 0.9; // boards stand behind the barrier, and only where there is room
      M.makeRotationFromEuler(E.set(0, T.th[i] + (s > 0 ? -Math.PI / 2 : Math.PI / 2), 0)).setPosition(T.x[i] + T.nx[i] * s * e, T.y[i] + 1.75, T.z[i] + T.nz[i] * s * e);
      fronts[names.indexOf(order[Math.floor(q++ / 4) % order.length])].push(new THREE.PlaneGeometry(6, 1.1).translate(0, 0, 0.041).applyMatrix4(M));
      backs.push(new THREE.BoxGeometry(6, 1.1, 0.08).applyMatrix4(M));
    }
    // every board showing the same sponsor is one mesh, and all the board bodies are one more
    fronts.forEach((list, k) => { if (list.length) scene.add(new THREE.Mesh(mergeGeometries(list), mats[k])); });
    if (backs.length) { const m = new THREE.Mesh(mergeGeometries(backs), back); m.castShadow = true; scene.add(m); }
    const sign = n => new THREE.MeshStandardMaterial({ roughness: 0.5, map: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#f2f2ee'; x.fillRect(0, 0, w, h); x.fillStyle = '#111'; x.font = '800 66px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, w / 2, h / 2 + 4); }) });
    const sm = { 150: sign('150'), 100: sign('100'), 50: sign('50') }, sg = new THREE.BoxGeometry(1.3, 1.3, 0.06);
    for (let i = 0; i < T.N; i++) {
      const hard = Math.abs(T.k[i]) > 0.0065 && Math.abs(T.k[(i + T.N - 1) % T.N]) <= 0.0065; if (!hard) continue;
      let straight = true; for (let b = 20; b < 110; b += 10) if (Math.abs(T.k[(i - b + T.N) % T.N]) > 0.003) straight = false;
      if (!straight) continue;
      for (const dist of [150, 100, 50]) {
        // on the outside of the corner, behind the verge; where that side has no room (another road is next to it) the other side, or no board
        const j = (i - Math.round(dist / T.ds) + T.N) % T.N, out = T.k[i] > 0 ? -1 : 1, s = run(out, j) >= 1.8 ? out : run(-out, j) >= 1.8 ? -out : 0; if (!s) continue;
        const off = H[j] + Math.min(4.5, run(s, j) - 0.9), m = new THREE.Mesh(sg, [back, back, back, back, sm[dist], sm[dist]]);
        m.position.set(T.x[j] + T.nx[j] * s * off, T.y[j] + 1.0, T.z[j] + T.nz[j] * s * off); m.rotation.y = T.th[j] + Math.PI; m.castShadow = true; scene.add(m);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), back); post.position.copy(m.position); post.position.y = T.y[j] + 0.2; scene.add(post);
      }
    }
  }

  // Keep the shadow box around the car. It moves in steps of STEP metres across the sun's view (a whole number of shadow
  // pixels at every shadow size, so still shadows land on the same pixels after a step and do not shimmer), and between
  // steps the circuit's part of the shadow is kept, not drawn again (shadows.js; not on phones and tablets, where the kept
  // copy's memory matters more than the few draws it saves). ?shadowcache=0 keeps the steps but draws everything every
  // frame, =1 keeps the copy on a phone too; =old is the old way (box moved by one shadow pixel at a time, all drawn every frame).
  const Qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams(), tmp = new THREE.Vector3();
  const SHADOW = Qs.get('shadowcache') || (!Qs.has('nophone') && (Qs.has('phone') || device !== 'desktop') ? '0' : null);
  const STEP = 200 / 1024 * (+Qs.get('shadowstep') || 64); // 12.5 m
  const lz = sunDir.clone().normalize(), lx = new THREE.Vector3(0, 1, 0).cross(lz).normalize(), ly = lz.clone().cross(lx); // the shadow camera's own axes (it looks down -lz with y up)
  const snap = v => Math.round(v / STEP) * STEP;
  function follow(x, y, z) {
    if (SHADOW === 'old') { const px = 200 / 4096; tmp.set(Math.round(x / px) * px, y, Math.round(z / px) * px); }
    else { tmp.set(x, y, z); const a = snap(tmp.dot(lx)), b = snap(tmp.dot(ly)), c = snap(tmp.dot(lz)); tmp.set(0, 0, 0).addScaledVector(lx, a).addScaledVector(ly, b).addScaledVector(lz, c); }
    sun.target.position.copy(tmp); sun.position.copy(tmp).addScaledVector(sunDir, 220);
  }
  buildPit(scene, T, { strip, canvasTex, pbr, aniso, noise });
  dressTrack(scene, T, { run, hasWall, strip, canvasTex, groundAt: (x, z) => groundAt(x, z) });
  const shadows = SHADOW === '0' || SHADOW === 'old' ? null : cacheShadows(renderer, scene, sun); // everything in the scene now stands still
  const startLights = n => lamps.forEach((m, q) => { m.emissiveIntensity = q < n ? 9 : 0; });
  function dispose() {
    scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) { for (const k in m) { const v = m[k]; if (v && v.isTexture && !v.userData.shared) v.dispose(); } m.dispose(); }
    });
    sun.shadow.map && sun.shadow.map.dispose(); if (shadows) shadows.dispose();
  }
  return { scene, sun, sunDir, follow, startLights, dispose, shadows, groundAt: (x, z) => groundAt(x, z) };
}
