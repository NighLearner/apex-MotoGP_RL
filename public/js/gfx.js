// Rendering: sky, lighting, shadows, bloom, track scenery, car model, particles and the menu showroom.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { locate } from './track.js';
import { TEAMS } from './physics.js';

let renderer, camera, composer, renderPass, bloom, envTex, high = true;
const SUN = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 34), THREE.MathUtils.degToRad(135));
const hex = n => '#' + n.toString(16).padStart(6, '0');

export function init(r, cam) {
  renderer = r; camera = cam;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.4;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { samples: 4, type: THREE.HalfFloatType });
  composer = new EffectComposer(renderer, rt);
  renderPass = new RenderPass(new THREE.Scene(), camera); composer.addPass(renderPass);
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.6, 1.6); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // environment map from the sky, used for reflections on the paint
  const tmp = new THREE.Scene(); tmp.add(makeSky());
  const pm = new THREE.PMREMGenerator(renderer); envTex = pm.fromScene(tmp).texture; pm.dispose();
  resize();
}
export function resize() {
  const pr = Math.min(devicePixelRatio, high ? 2 : 1);
  renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
export function setQuality(h) { high = h; renderer.shadowMap.enabled = h; bloom.enabled = h; resize(); }
export function render(scene) { renderPass.scene = scene; composer.render(); }

function makeSky() {
  const sky = new Sky(); sky.scale.setScalar(3400);
  const u = sky.material.uniforms; u.turbidity.value = 2.2; u.rayleigh.value = 0.9; u.mieCoefficient.value = 0.003; u.mieDirectionalG.value = 0.82; u.sunPosition.value.copy(SUN);
  return sky;
}
function tex(w, h, draw, rx, ry) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (rx) t.repeat.set(rx, ry || rx); return t;
}
function noise(x, w, h, n, a, cols) { for (let i = 0; i < n; i++) { x.fillStyle = cols[i % cols.length]; x.globalAlpha = a * Math.random(); const s = 1 + Math.random() * 2; x.fillRect(Math.random() * w, Math.random() * h, s, s); } x.globalAlpha = 1; }
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

let TX = null;
function textures() {
  if (TX) return TX;
  TX = {
    road: tex(512, 512, (x, w, h) => {
      x.fillStyle = '#34353a'; x.fillRect(0, 0, w, h);
      noise(x, w, h, 26000, 0.5, ['#4a4b52', '#232428', '#3c3d43', '#5a5b62']);
      const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0.18, 'rgba(0,0,0,0)'); g.addColorStop(0.42, 'rgba(8,8,10,.42)'); g.addColorStop(0.6, 'rgba(8,8,10,.42)'); g.addColorStop(0.84, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = '#e9e9e4'; x.fillRect(8, 0, 9, h); x.fillRect(w - 17, 0, 9, h);
    }),
    grass: tex(256, 256, (x, w, h) => { x.fillStyle = '#3f7d36'; x.fillRect(0, 0, w, h); noise(x, w, h, 14000, 0.6, ['#2f6a2b', '#4f9443', '#3a7532', '#5aa04a']); }),
    wall: tex(1024, 64, (x, w, h) => {
      x.fillStyle = '#c9ccd2'; x.fillRect(0, 0, w, h); x.fillStyle = '#9a9da4'; x.fillRect(0, h - 10, w, 10);
      const ads = [['APEX GP', '#e0262f', '#fff'], ['VORTEX OIL', '#0f2f7a', '#ffd21a'], ['NOVA TYRES', '#111', '#ff8a1e'], ['HARBOR AIR', '#f2f4f7', '#0f7a4f']];
      ads.forEach((a, i) => { x.fillStyle = a[1]; x.fillRect(i * 256 + 6, 6, 244, 42); x.fillStyle = a[2]; x.font = 'italic 900 30px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(a[0], i * 256 + 128, 28); });
    }),
    fence: tex(64, 64, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = 'rgba(200,205,215,.85)'; x.lineWidth = 1.2; for (let i = -64; i < 128; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 64, 64); x.moveTo(i + 64, 0); x.lineTo(i, 64); x.stroke(); } x.fillStyle = '#8a8f99'; x.fillRect(0, 0, 4, h); x.fillRect(0, 0, w, 3); }),
    crowd: tex(256, 128, (x, w, h) => { x.fillStyle = '#2a2d36'; x.fillRect(0, 0, w, h); for (let r = 0; r < 12; r++) for (let c = 0; c < 64; c++) { x.fillStyle = ['#e04a3a', '#f2d24a', '#3a7be0', '#f4f4f4', '#2bb673', '#ff8a1e', '#222'][Math.floor(Math.random() * 7)]; x.fillRect(c * 4 + (r & 1) * 2, r * 10 + 3, 3, 5); } }),
    pit: tex(256, 64, (x, w, h) => { x.fillStyle = '#d7dae0'; x.fillRect(0, 0, w, h); x.fillStyle = '#1b2433'; for (let i = 0; i < 8; i++) x.fillRect(i * 32 + 4, 8, 24, 20); x.fillStyle = '#30343d'; for (let i = 0; i < 4; i++) x.fillRect(i * 64 + 6, 36, 52, 28); x.fillStyle = '#e0262f'; x.fillRect(0, 31, w, 3); }),
    smoke: tex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }),
    rim: tex(128, 128, (x) => { x.fillStyle = '#17181c'; x.beginPath(); x.arc(64, 64, 64, 0, 7); x.fill(); x.strokeStyle = '#c9ccd4'; x.lineWidth = 9; for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); x.stroke(); } x.fillStyle = '#c9ccd4'; x.beginPath(); x.arc(64, 64, 14, 0, 7); x.fill(); x.strokeStyle = '#d8d24a'; x.lineWidth = 5; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.stroke(); })
  };
  return TX;
}

// ───────────────────────── track scene ─────────────────────────
let particles = [], pIdx = 0, sunLight = null;
export function buildScene(T) {
  const tx = textures(), sc = new THREE.Scene();
  sc.add(makeSky()); sc.environment = envTex; sc.environmentIntensity = 1.25;
  sc.fog = new THREE.Fog(0x9db9d6, 900, 4200);
  sc.add(new THREE.HemisphereLight(0xdfeeff, 0x55603f, 1.0));
  const sun = sunLight = new THREE.DirectionalLight(0xfff1dc, 5.2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const scam = sun.shadow.camera; scam.left = scam.bottom = -70; scam.right = scam.top = 70; scam.near = 1; scam.far = 420;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
  sc.add(sun, sun.target);

  const N = T.N, hw = T.halfW, BASE = -1, wl = hw + T.runL, wr = hw + T.runR;
  const pt = (i, d, base) => [T.x[i] + T.nx[i] * d, base ? BASE : T.y[i] - d * Math.tan(T.bank[i]), T.z[i] + T.nz[i] * d];
  // ribbon between two lateral offsets (dA = left side, dB = right side)
  function strip(dA, dB, o = {}) {
    const pos = [], uv = [], col = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, a = pt(i, dA, o.baseA), b = pt(i, dB, o.baseB), c = pt(j, dA, o.baseA), d = pt(j, dB, o.baseB);
      if (o.lift) { a[1] += o.lift; b[1] += o.lift; c[1] += o.lift; d[1] += o.lift; }
      pos.push(...b, ...d, ...a, ...a, ...d, ...c);
      if (o.world) { const s = o.world; uv.push(b[0] / s, b[2] / s, d[0] / s, d[2] / s, a[0] / s, a[2] / s, a[0] / s, a[2] / s, d[0] / s, d[2] / s, c[0] / s, c[2] / s); }
      else { const v0 = i * T.ds / (o.vlen || 14), v1 = (i + 1) * T.ds / (o.vlen || 14); uv.push(1, v0, 1, v1, 0, v0, 0, v0, 1, v1, 0, v1); }
      if (o.color) { const k = o.color(i); for (let q = 0; q < 6; q++) col.push(...k); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (o.color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals(); return g;
  }
  const add = (g, m, shadow = true) => { const me = new THREE.Mesh(g, m); me.receiveShadow = shadow; sc.add(me); return me; };
  const grassM = new THREE.MeshStandardMaterial({ map: tx.grass, roughness: 1, side: THREE.DoubleSide });
  add(strip(hw, -hw), new THREE.MeshStandardMaterial({ map: tx.road, roughness: 0.82, metalness: 0.02 }));
  const RED = [0.75, 0.08, 0.1], WHT = [0.9, 0.9, 0.88], GRN = [0.12, 0.36, 0.16];
  const kc = i => Math.abs(T.k[i]) > 0.003 ? (((i >> 1) & 1) ? RED : WHT) : GRN;
  const kerbM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  add(strip(hw + 1.3, hw, { color: kc, lift: 0.03 }), kerbM); add(strip(-hw, -hw - 1.3, { color: kc, lift: 0.03 }), kerbM);
  add(strip(wl, hw + 1.3, { world: 7 }), grassM); add(strip(-hw - 1.3, -wr, { world: 7 }), grassM);
  add(strip(wl + 22, wl, { world: 7, baseA: true }), grassM); add(strip(-wr, -wr - 22, { world: 7, baseB: true }), grassM);
  const gt = tx.grass.clone(); gt.repeat.set(1200, 1200); gt.needsUpdate = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshStandardMaterial({ map: gt, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = BASE - 0.05; ground.receiveShadow = true; sc.add(ground);

  // barriers + catch fence
  function wall(d, y0, y1, vlen) {
    const pos = [], uv = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, a = pt(i, d), b = pt(j, d), u0 = i * T.ds / vlen, u1 = (i + 1) * T.ds / vlen;
      pos.push(a[0], a[1] + y0, a[2], b[0], b[1] + y0, b[2], a[0], a[1] + y1, a[2], a[0], a[1] + y1, a[2], b[0], b[1] + y0, b[2], b[0], b[1] + y1, b[2]);
      uv.push(u0, 0, u1, 0, u0, 1, u0, 1, u1, 0, u1, 1);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
  }
  const wallM = new THREE.MeshStandardMaterial({ map: tx.wall, roughness: 0.8, side: THREE.DoubleSide });
  const fenceM = new THREE.MeshBasicMaterial({ map: tx.fence, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide });
  for (const d of [wl, -wr]) { const w = add(wall(d, 0, 1.25, 48), wallM); w.castShadow = true; add(wall(d, 1.25, 4.4, 2.6), fenceM, false); }

  // start line, grid boxes
  const chk = tex(256, 32, (x) => { for (let a = 0; a < 16; a++) for (let b = 0; b < 2; b++) { x.fillStyle = (a + b) & 1 ? '#111' : '#eee'; x.fillRect(a * 16, b * 16, 16, 16); } });
  const flat = (w, l, m, i, d, lift) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, l), m); p.rotation.x = -Math.PI / 2; const g = new THREE.Group(); g.add(p); g.position.set(T.x[i] + T.nx[i] * d, T.y[i] - d * Math.tan(T.bank[i]) + lift, T.z[i] + T.nz[i] * d); g.rotation.set(0, T.th[i], -T.bank[i], 'YXZ'); sc.add(g); return g; };
  flat(hw * 2, 2, new THREE.MeshBasicMaterial({ map: chk }), 0, 0, 0.035);
  const white = new THREE.MeshBasicMaterial({ color: 0xdedede });
  for (let q = 0; q < 8; q++) { const s = T.len - 10 - 8 * q + 3.2, i = Math.round(s / T.ds) % N, d = q % 2 ? -2.8 : 2.8; flat(2.6, 0.18, white, i, d, 0.03); }

  // gantry with start lights
  const gi = Math.round(16 / T.ds), gan = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: 0x22252c, metalness: 0.6, roughness: 0.5 });
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9.5, 0.7), dark); p.position.set(sx * (hw + 2.2), 4.7, 0); p.castShadow = true; gan.add(p); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 5.2, 1.5, 1), dark); beam.position.y = 8.7; beam.castShadow = true; gan.add(beam);
  const board = new THREE.Mesh(new THREE.BoxGeometry(7.4, 1.5, 0.3), new THREE.MeshStandardMaterial({ color: 0x0a0a0c })); board.position.set(0, 7.2, -0.5); gan.add(board);
  const lamps = [];
  for (let q = 0; q < 5; q++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.44, 16, 10), new THREE.MeshBasicMaterial({ color: 0x220505 })); l.position.set((q - 2) * 1.3, 7.2, -0.72); gan.add(l); lamps.push(l); }
  gan.position.set(T.x[gi], T.y[gi], T.z[gi]); gan.rotation.y = T.th[gi]; sc.add(gan);

  // grandstands (left) and pit building (right) along the main straight
  const r = rng(11), crowdM = new THREE.MeshStandardMaterial({ map: tx.crowd, roughness: 0.9 }), roofM = new THREE.MeshStandardMaterial({ color: 0xe9ecf1, roughness: 0.5, metalness: 0.3 }), pitM = new THREE.MeshStandardMaterial({ map: tx.pit, roughness: 0.6 });
  const place = (obj, i, d, y) => { obj.position.set(T.x[i] + T.nx[i] * d, y, T.z[i] + T.nz[i] * d); obj.rotation.y = T.th[i]; sc.add(obj); };
  for (let q = -84; q <= 70; q += 14) {
    const i = (q + N) % N, g = new THREE.Group();
    const seats = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, 26), crowdM); seats.rotation.z = -0.5; seats.position.y = 5; g.add(seats);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1, 13, 26), dark); back.position.set(7.5, 5, 0); g.add(back);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(17, 0.4, 27), roofM); roof.position.set(0, 12.2, 0); roof.rotation.z = 0.08; g.add(roof);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    place(g, i, wl + 32, T.y[i]);
  }
  if (!T.bank[0]) for (let q = -60; q <= 40; q += 20) { const i = (q + N) % N, b = new THREE.Mesh(new THREE.BoxGeometry(12, 9, 39.6), [dark, dark, roofM, dark, dark, dark]); b.material = [pitM, pitM, roofM, dark, dark, dark]; b.castShadow = true; place(b, i, -(wr + 14), T.y[i] + 4.5); }

  // braking boards before each real corner
  const boardT = n => tex(64, 64, (x) => { x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#111'; x.font = '900 34px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, 32, 34); });
  const bm = [150, 100, 50].map(n => new THREE.MeshBasicMaterial({ map: boardT(n), side: THREE.DoubleSide }));
  let straight = 0;
  for (let i = 0; i < N; i++) {
    const tight = Math.abs(T.k[i]) > 0.006;
    if (tight && straight * T.ds > 180) [150, 100, 50].forEach((dist, q) => { const j = (i - Math.round(dist / T.ds) + N) % N, side = T.k[i] > 0 ? -1 : 1, d = side * (hw + 3.2); const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), bm[q]); p.position.set(T.x[j] + T.nx[j] * d, T.y[j] - d * Math.tan(T.bank[j]) + 1.2, T.z[j] + T.nz[j] * d); p.rotation.y = T.th[j] + Math.PI; sc.add(p); });
    straight = Math.abs(T.k[i]) < 0.003 ? straight + 1 : 0;
  }

  // trees
  const cone1 = new THREE.InstancedMesh(new THREE.ConeGeometry(3.4, 7, 7), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 520);
  const cone2 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 6, 7), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 520);
  const dm = new THREE.Object3D(), o = {}, col = new THREE.Color(); let n = 0, tries = 0;
  while (n < 520 && tries++ < 6000) {
    const i = Math.floor(r() * N), d = (r() < 0.5 ? 1 : -1) * (hw + 44 + r() * 190), x = T.x[i] + T.nx[i] * d, z = T.z[i] + T.nz[i] * d;
    locate(T, x, z, -1, o); if (Math.abs(o.d) < hw + Math.max(T.runL, T.runR) + 30) continue;
    const s = 0.7 + r() * 1.1; col.setHSL(0.3 + r() * 0.07, 0.45 + r() * 0.2, 0.2 + r() * 0.1);
    dm.scale.setScalar(s); dm.rotation.y = r() * 6; dm.position.set(x, BASE + 3.5 * s, z); dm.updateMatrix(); cone1.setMatrixAt(n, dm.matrix); cone1.setColorAt(n, col);
    dm.position.y = BASE + 7.2 * s; dm.updateMatrix(); cone2.setMatrixAt(n, dm.matrix); cone2.setColorAt(n, col.offsetHSL(0, 0, 0.03)); n++;
  }
  cone1.count = cone2.count = n; cone1.castShadow = cone2.castShadow = true; sc.add(cone1, cone2);
  // distant mountains
  const mm = new THREE.MeshStandardMaterial({ color: 0x64788c, roughness: 1, flatShading: true });
  for (let q = 0; q < 34; q++) { const a = q / 34 * Math.PI * 2 + r(), R = 2600 + r() * 500, h = 130 + r() * 200; const m = new THREE.Mesh(new THREE.ConeGeometry(650 + r() * 500, h, 7), mm); m.position.set(Math.cos(a) * R, h / 2 - 10, Math.sin(a) * R); m.rotation.y = r() * 3; sc.add(m); }

  // particle pool
  particles = []; pIdx = 0;
  for (let q = 0; q < 70; q++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx.smoke, transparent: true, opacity: 0, depthWrite: false })); s.visible = false; s.userData = { life: 0 }; sc.add(s); particles.push(s); }
  return { sc, lamps };
}
export function setLamp(l, on) { if (on) l.material.color.setRGB(14, 0.5, 0.4); else l.material.color.setHex(0x220505); }

function puff(x, y, z, colour, size) {
  const s = particles[pIdx = (pIdx + 1) % particles.length]; if (!s) return;
  s.position.set(x, y, z); s.material.color.setHex(colour); s.userData = { life: 1, size, vy: 0.8 + Math.random() }; s.visible = true;
}
let puffT = 0;
export function update(race, focus, dt) {
  if (sunLight && focus) { sunLight.target.position.set(focus.x, focus.y, focus.z); sunLight.position.copy(sunLight.target.position).addScaledVector(SUN, 200); }
  puffT += dt; const emit = puffT > 0.035; if (emit) puffT = 0;
  if (emit) for (const c of race.cars.values()) {
    const sp = Math.abs(c.v), off = Math.abs(c.d) > race.T.halfW + 0.9;
    if (!(off && sp > 8) && !(c.slip > 1.03 && sp > 18)) continue;
    const fx = Math.sin(c.h), fz = Math.cos(c.h), side = Math.random() < 0.5 ? 0.82 : -0.82;
    puff(c.x - fx * 1.9 + fz * side, c.y + 0.3, c.z - fz * 1.9 - fx * side, off ? 0x9b8a62 : 0xdedede, off ? 1.6 : 1.1);
  }
  for (const s of particles) {
    if (!s.visible) continue; const u = s.userData; u.life -= dt * 1.3;
    if (u.life <= 0) { s.visible = false; continue; }
    s.position.y += u.vy * dt; const k = u.size * (1 + (1 - u.life) * 3.2); s.scale.set(k, k, 1); s.material.opacity = u.life * 0.38;
  }
}

// ───────────────────────── car model ─────────────────────────
function numTexture(num, bg, fg) {
  return tex(64, 64, (x) => { x.fillStyle = bg; x.fillRect(0, 0, 64, 64); x.fillStyle = fg; x.font = 'italic 900 44px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(num, 31, 35); });
}
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const lathe = w => { const g = new THREE.LatheGeometry([[0.2, -w / 2], [0.32, -w / 2], [0.355, -w / 2 + 0.035], [0.36, 0], [0.355, w / 2 - 0.035], [0.32, w / 2], [0.2, w / 2]].map(p => new THREE.Vector2(p[0], p[1])), 24); g.rotateZ(Math.PI / 2); return g; };
  SHARED = {
    carbon: new THREE.MeshStandardMaterial({ color: 0x0c0d10, metalness: 0.15, roughness: 0.5 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.92 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa0aa, metalness: 0.9, roughness: 0.3 }),
    visor: new THREE.MeshStandardMaterial({ color: 0x08090c, metalness: 0.9, roughness: 0.1 }),
    rim: new THREE.MeshStandardMaterial({ map: textures().rim, metalness: 0.5, roughness: 0.4 }),
    tyreF: lathe(0.33), tyreR: lathe(0.42), disc: new THREE.CircleGeometry(0.3, 24)
  };
  return SHARED;
}
export function makeCar(c) {
  const t = c.tm, S = shared(), G = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color: t.col, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });
  const acc = new THREE.MeshPhysicalMaterial({ color: t.acc, metalness: 0.3, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 });
  const add = (g, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const b = new THREE.Mesh(g, m); b.position.set(x, y, z); b.rotation.set(rx, ry, rz); G.add(b); return b; };
  const box = (w, h, d, m, x, y, z, rx, ry, rz) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz);
  // tapered round section pointing along +z: rf = front radius, rb = rear radius
  const tube = (rf, rb, len, sx, sy, m, x, y, z, seg = 20) => { const g = new THREE.CylinderGeometry(rf, rb, len, seg); g.rotateX(Math.PI / 2); g.scale(sx, sy, 1); return add(g, m, x, y, z); };

  box(1.56, 0.045, 3.5, S.carbon, 0, 0.1, -0.35);                         // floor
  box(1.2, 0.045, 0.9, S.carbon, 0, 0.1, 1.45);
  box(1.1, 0.3, 0.5, S.carbon, 0, 0.24, -2.35, -0.35);                    // diffuser
  tube(0.3, 0.37, 2.5, 1, 0.66, paint, 0, 0.44, 0.45);                    // survival cell
  tube(0.075, 0.3, 1.75, 1, 0.6, paint, 0, 0.39, 2.55);                   // nose
  tube(0.03, 0.075, 0.25, 1.2, 0.7, acc, 0, 0.37, 3.52);                  // nose tip
  tube(0.36, 0.1, 2.5, 0.72, 1.05, paint, 0, 0.6, -1.6);                  // engine cover
  box(0.03, 0.42, 1.5, paint, 0, 0.98, -1.7);                             // shark fin
  tube(0.17, 0.2, 0.55, 1, 0.9, S.carbon, 0, 1.0, -0.42, 14);             // airbox
  box(0.16, 0.09, 0.2, S.carbon, 0, 1.2, -0.45);                          // T-cam
  for (const sx of [-1, 1]) {
    tube(0.3, 0.16, 2.1, 1.25, 0.62, paint, sx * 0.6, 0.37, -0.75, 16);   // sidepod
    box(0.34, 0.24, 0.06, S.visor, sx * 0.6, 0.4, 0.31);                  // intake
    box(0.03, 0.34, 0.9, S.carbon, sx * 0.78, 0.3, 0.75);                 // bargeboard
    box(0.2, 0.08, 0.1, acc, sx * 0.5, 0.74, 0.72);                       // mirror
    box(0.5, 0.012, 1.6, acc, sx * 0.62, 0.565, -0.6);                    // livery stripe
    box(0.05, 0.28, 0.75, paint, sx * 0.98, 0.22, 3.25);                  // front wing endplate
    box(0.045, 0.72, 0.82, paint, sx * 0.535, 0.84, -2.62);               // rear wing endplate
    box(0.05, 0.16, 0.4, S.carbon, sx * 0.2, 0.24, 3.1);                  // nose pylon
  }
  for (let q = 0; q < 3; q++) box(1.95, 0.028, 0.3 - q * 0.04, q === 2 ? acc : S.carbon, 0, 0.13 + q * 0.065, 3.36 - q * 0.17, -0.14 * q); // front wing elements
  box(1.03, 0.05, 0.42, S.carbon, 0, 0.98, -2.6, 0.12);                   // rear wing main plane
  box(1.03, 0.03, 0.28, S.carbon, 0, 0.5, -2.62, 0.25);                   // beam wing
  box(0.07, 0.6, 0.14, S.carbon, 0, 0.72, -2.5);
  const flap = new THREE.Group(); flap.position.set(0, 1.13, -2.84); G.add(flap);
  const fm = new THREE.Mesh(new THREE.BoxGeometry(1.03, 0.2, 0.035), acc); fm.rotation.x = 0.35; flap.add(fm);
  // cockpit, halo, driver
  box(0.42, 0.1, 0.8, S.visor, 0, 0.62, 0.35);
  add(new THREE.TorusGeometry(0.33, 0.032, 8, 18, Math.PI), S.carbon, 0, 0.8, 0.42, -Math.PI / 2);
  box(0.05, 0.22, 0.05, S.carbon, 0, 0.71, 0.75, 0.3);
  const helm = add(new THREE.SphereGeometry(0.165, 16, 12), acc, 0, 0.74, 0.2);
  add(new THREE.SphereGeometry(0.168, 16, 8, 0, Math.PI * 2, Math.PI * 0.32, Math.PI * 0.2), S.visor, 0, 0.74, 0.205, Math.PI / 2 - 1.3);
  // numbers
  const nm = new THREE.MeshBasicMaterial({ map: numTexture(c.num, hex(t.col), hex(t.acc)), toneMapped: false });
  add(new THREE.PlaneGeometry(0.4, 0.4), nm, 0, 0.585, 2.05, -Math.PI / 2 + 0.07);
  for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(0.58, 0.58), nm, sx * 0.56, 0.88, -2.62, 0, sx * Math.PI / 2);
  const brake = add(new THREE.BoxGeometry(0.14, 0.2, 0.05), new THREE.MeshBasicMaterial({ color: 0x440000 }), 0, 0.42, -2.62);
  // wheels + suspension
  const wheels = [], pivots = [];
  for (const [x, z, front] of [[0.83, 1.85, 1], [-0.83, 1.85, 1], [0.81, -1.75, 0], [-0.81, -1.75, 0]]) {
    const pv = new THREE.Group(); pv.position.set(x, 0.36, z); G.add(pv);
    const w = new THREE.Group(); pv.add(w);
    w.add(new THREE.Mesh(front ? S.tyreF : S.tyreR, S.tyre));
    const wd = front ? 0.33 : 0.42;
    for (const s of [-1, 1]) { const d = new THREE.Mesh(S.disc, S.rim); d.rotation.y = s * Math.PI / 2; d.position.x = s * (wd / 2 + 0.002); w.add(d); }
    wheels.push(w); if (front) pivots.push(pv);
    for (const dz of [-0.2, 0.2]) for (const dy of [-0.1, 0.12]) box(0.62, 0.025, 0.05, S.carbon, x * 0.6, 0.38 + dy, z + dz, 0, 0, Math.sign(x) * dy * -0.6);
  }
  G.traverse(o => { if (o.isMesh) o.castShadow = true; });
  // name tag
  const tt = tex(256, 48, (x) => { x.fillStyle = 'rgba(10,12,18,.72)'; x.fillRect(0, 0, 256, 48); x.fillStyle = hex(t.col); x.fillRect(0, 0, 10, 48); x.fillStyle = '#fff'; x.font = '700 26px Arial'; x.textBaseline = 'middle'; x.fillText(`${c.num} ${c.name}`, 18, 25); });
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tt, depthTest: false, toneMapped: false })); tag.scale.set(3.4, 0.64, 1); tag.position.y = 2.0; G.add(tag);
  G.rotation.order = 'YXZ';
  c.mesh = G; c.parts = { wheels, pivots, flap, brake, tag, helm };
  return G;
}

// ───────────────────────── menu showroom ─────────────────────────
let show = null;
function showroom() {
  if (show) return show;
  const sc = new THREE.Scene(); sc.background = new THREE.Color(0x0a0c11); sc.environment = envTex; sc.environmentIntensity = 0.9; sc.fog = new THREE.Fog(0x0a0c11, 14, 40);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x14161c, metalness: 0.7, roughness: 0.28 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
  const ring = new THREE.Mesh(new THREE.RingGeometry(4.6, 4.75, 96), new THREE.MeshBasicMaterial({ color: 0xff3b3b })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; ring.material.color.setRGB(6, 0.5, 0.5); sc.add(ring);
  const key = new THREE.SpotLight(0xffffff, 420, 40, 0.6, 0.6); key.position.set(5, 9, 6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; sc.add(key, key.target);
  const rim = new THREE.SpotLight(0x88aaff, 260, 40, 0.7, 0.7); rim.position.set(-7, 5, -6); sc.add(rim, rim.target);
  const table = new THREE.Group(); sc.add(table);
  show = { sc, table, team: -1, num: -1, a: 0.6 };
  return show;
}
export function setShowCar(team, num) {
  const s = showroom(); if (s.team === team && s.num === num) return;
  s.team = team; s.num = num; s.table.clear();
  const c = { tm: TEAMS[team], num, name: '' }; makeCar(c); c.parts.tag.visible = false; s.table.add(c.mesh);
}
export function idle(dt) {
  const s = showroom(); s.a += dt * 0.35; s.table.rotation.y = s.a;
  const wide = innerWidth > 900;
  camera.fov = 34; camera.position.set(6.4, 2.0, 7.4); camera.lookAt(0, 0.5, 0);
  if (wide) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.19, 0, innerWidth, innerHeight); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  render(s.sc);
}
export function enterRace() { camera.clearViewOffset(); camera.updateProjectionMatrix(); }
