// Buildings beside the lap: advert bridges over the straights, big screens by the grandstands, marshal posts along the
// fence, and what stands further back - town blocks at the street circuits, tents and hospitality suites elsewhere,
// and at some circuits a far skyline. None of it is solid, and none of it comes within the barriers (see `free`).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pitAlong } from './track.js';
import { SPONSORS, boardWords } from './sponsors.js';

const rnd = n => { const s = Math.sin(n * 53.117 + 2.9) * 43758.5453; return s - Math.floor(s); };
const TOWN = new Set(['monaco', 'baku', 'madrid', 'jeddah', 'miami', 'yasmarina']); // the lap runs between buildings
const SKYLINE = new Set([...TOWN, 'interlagos', 'mexico', 'montreal', 'shanghai', 'lusail', 'harbor']);
const FLOOR = 3.3, BAYW = 3.6; // one floor and one window bay of a building

// One window bay of one floor, as a colour picture and a second picture that says how rough (green) and how like
// metal (blue) each part is: the glass is smooth and mirrors the sky, the wall is not.
const FACES = [
  { wall: '#e6d6ba', frame: '#f4ead8', win: [0.3, 0.16, 0.4, 0.62], shutters: '#5d7a6b', sill: 1 },      // cream stone with shutters
  { wall: '#5f7486', frame: '#aab4bd', win: [0.04, 0.05, 0.92, 0.68], band: '#3d4a57' },                 // glass office
  { wall: '#b9b3aa', frame: '#8f8a82', win: [0.14, 0.2, 0.72, 0.5], slab: '#d9d5cd' },                   // concrete flats with balconies
  { wall: '#eef0f1', frame: '#2a2e33', win: [0.0, 0.3, 1.0, 0.36] }                                      // white with ribbon windows
];
function facade(canvasTex, f) {
  const draw = rm => (x, w, h) => {
    const [wx, wy, ww, wh] = f.win.map((v, k) => v * (k % 2 ? h : w));
    x.fillStyle = rm ? 'rgb(0,235,0)' : f.wall; x.fillRect(0, 0, w, h);
    if (!rm) { x.fillStyle = 'rgba(0,0,0,0.06)'; x.fillRect(0, h - 3, w, 3); if (f.band) { x.fillStyle = f.band; x.fillRect(0, h * 0.78, w, h * 0.22); } if (f.slab) { x.fillStyle = f.slab; x.fillRect(0, h * 0.74, w, h * 0.08); x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, h * 0.82, w, 4); } }
    x.fillStyle = rm ? 'rgb(0,235,0)' : f.frame; x.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
    if (rm) { x.fillStyle = 'rgb(0,22,235)'; x.fillRect(wx, wy, ww, wh); }
    else { const g = x.createLinearGradient(0, wy, 0, wy + wh); g.addColorStop(0, '#93a9bb'); g.addColorStop(1, '#52687b'); x.fillStyle = g; x.fillRect(wx, wy, ww, wh); x.fillStyle = f.frame; x.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); }
    if (f.shutters) { x.fillStyle = rm ? 'rgb(0,235,0)' : f.shutters; x.fillRect(wx - ww * 0.42, wy, ww * 0.4, wh); x.fillRect(wx + ww * 1.02, wy, ww * 0.4, wh); }
    if (f.sill && !rm) { x.fillStyle = 'rgba(0,0,0,0.5)'; for (let k = 0; k < 7; k++) x.fillRect(wx - 6 + k * (ww + 12) / 6, wy + wh * 0.72, 2, wh * 0.3); x.fillRect(wx - 8, wy + wh * 0.7, ww + 16, 3); }
  };
  const map = canvasTex(128, 128, draw(false)), rm = canvasTex(128, 128, draw(true), false);
  return new THREE.MeshStandardMaterial({ map, roughnessMap: rm, metalnessMap: rm, roughness: 1, metalness: 1, vertexColors: true });
}
const banner = (canvasTex, s) => canvasTex(1024, 128, (x, w, h) => { x.fillStyle = s.bg; x.fillRect(0, 0, w, h); for (const px of [w * 0.25, w * 0.75]) boardWords(x, s, px, h / 2, 92, w * 0.44); });
// what a big screen shows, live (main.js redraws it a few times a second): in a race the order, each car's gap to the
// leader and the lap; driving alone the lap clock and the player's times; and how many players have the game open.
// d = { rows: [{ pos, code, colour, gap, me }], label, value, sub, online }
export const liveScreen = { tex: null };
export function drawScreen(x, w, h, d = {}) {
  const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#0b1020'); g.addColorStop(1, '#1b2740'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = '#c1121f'; x.fillRect(0, 0, w, 44); x.fillStyle = '#fff'; x.font = 'italic 800 30px Helvetica, Arial, sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'left'; x.fillText('BROWSER GP', 16, 24);
  x.textAlign = 'right'; x.fillText('LIVE', w - 16, 24); x.fillStyle = '#fff'; x.beginPath(); x.arc(w - 92, 24, 7, 0, 7); x.fill(); x.textAlign = 'left';
  x.font = '700 24px Helvetica, Arial, sans-serif';
  (d.rows || []).slice(0, 6).forEach((r, k) => {
    const y = 66 + k * 36; x.fillStyle = r.me ? 'rgba(255,210,26,0.28)' : 'rgba(255,255,255,0.08)'; x.fillRect(14, y - 14, 226, 30);
    x.fillStyle = '#fff'; x.fillText(String(r.pos), 22, y + 2); x.fillStyle = r.colour || '#888'; x.fillRect(52, y - 12, 6, 26);
    x.fillStyle = '#fff'; x.fillText(r.code, 66, y + 2); x.fillStyle = r.me ? '#ffd21a' : '#9fb0c8'; x.font = '700 21px Helvetica, Arial, sans-serif'; x.fillText(r.gap, 128, y + 2); x.font = '700 24px Helvetica, Arial, sans-serif';
  });
  x.fillStyle = 'rgba(255,255,255,0.1)'; x.fillRect(256, 60, 240, 212);
  x.fillStyle = '#fff'; x.font = 'italic 800 ' + (d.label && d.label.length > 5 ? 34 : 50) + 'px Helvetica, Arial, sans-serif'; x.fillText(d.label || 'BROWSER', 274, 104);
  x.fillStyle = '#ffd21a'; x.font = 'italic 800 ' + (String(d.value || '').length > 6 ? 46 : 60) + 'px Helvetica, Arial, sans-serif'; x.fillText(d.value || 'GP', 274, 166);
  x.fillStyle = '#c6d2e4'; x.font = '700 20px Helvetica, Arial, sans-serif'; if (d.sub) x.fillText(d.sub, 274, 212);
  if (d.online) { x.fillStyle = '#2fd16b'; x.beginPath(); x.arc(282, 248, 6, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillText(d.online + ' ONLINE NOW', 296, 249); }
}
const screenTex = canvasTex => (liveScreen.tex = canvasTex(512, 288, (x, w, h) => drawScreen(x, w, h)));

// opts: run(s, j), hasWall(s, j), canvasTex, groundAt(x, z), free(x, z, j, s, own, gap), inPit(x, z, gap),
// stands = the grandstands [{ x, z, r, j, s, L }]. Returns the ground taken, as circles [{ x, z, r }], for the trees to keep off.
export function addBuildings(scene, T, { run, hasWall, canvasTex, groundAt, free, inPit, stands }) {
  const N = T.N, n = m => Math.max(1, Math.round(m / T.ds)), w = i => ((i % N) + N) % N, taken = [];
  const lists = {}, put = (key, g, M) => { g = g.index ? g.toNonIndexed() : g; if (M) g.applyMatrix4(M); (lists[key] || (lists[key] = [])).push(g); };
  const box = (bw, h, d, x, y, z) => new THREE.BoxGeometry(bw, h, d).translate(x, y + h / 2, z);
  const tint = (g, c, k = 1) => { c = new THREE.Color(c).multiplyScalar(k); const cnt = g.attributes.position.count, a = new Float32Array(cnt * 3); for (let q = 0; q < cnt; q++) { a[q * 3] = c.r; a[q * 3 + 1] = c.g; a[q * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const panel = (pw, h, uv, turn, x, y, z) => { const g = new THREE.PlaneGeometry(pw, h), a = g.attributes.uv; for (let q = 0; q < a.count; q++) a.setXY(q, uv[0] + a.getX(q) * (uv[2] - uv[0]), uv[1] + a.getY(q) * (uv[3] - uv[1])); return g.rotateY(turn).translate(x, y, z); };
  // a frame at lap sample j, d metres to the driver's left of the road's middle: x to the left, z the way the cars go
  const E = new THREE.Euler(), at = (j, d, y = 0, turn = 0, M = new THREE.Matrix4()) => M.makeRotationFromEuler(E.set(0, T.th[j] + turn, 0)).setPosition(T.x[j] + T.nx[j] * d, T.y[j] + y, T.z[j] + T.nz[j] * d);
  const wallOn = (s, j) => hasWall(s, j) && run(s, j) >= 1.2, beside = (s, j) => T.pit && s === T.pit.side && pitAlong(T, j) >= 0;
  const straight = (j, m) => { for (let q = -n(m); q <= n(m); q += 2) if (Math.abs(T.k[w(j + q)]) > 0.0016) return false; return true; };
  const clear = (x, z, r) => !inPit(x, z, r) && !taken.some(t => (x - t.x) ** 2 + (z - t.z) ** 2 < (r + t.r) ** 2) && !stands.some(t => (x - t.x) ** 2 + (z - t.z) ** 2 < (r + t.r) ** 2);

  // ── advert bridges over the straights: a tower behind each barrier and a boxed beam between them, 7 m clear of the road ──
  {
    const faces = [0, 1, 2].map(k => banner(canvasTex, SPONSORS[k % SPONSORS.length])); // the first three sponsors in the list get a bridge each (sponsors.js)
    let last = -1e9, made = 0;
    for (let j = n(320); j < N - n(320) && made < 3; j += n(40)) {
      if ((j - last) * T.ds < 900 || !straight(j, 60) || !wallOn(1, j) || !wallOn(-1, j) || T.bridge[j] || T.under[j] || beside(1, j) || beside(-1, j)) continue;
      const dl = T.hw[j] + run(1, j) + 1.7, dr = -(T.hw[j] + run(-1, j) + 1.7), ok = [dl, dr].every(d => free(T.x[j] + T.nx[j] * d, T.z[j] + T.nz[j] * d, j, Math.sign(d), n(30), 1.2));
      if (!ok) continue;
      const M = at(j, 0), span = dl - dr, mid = (dl + dr) / 2, key = 'banner' + made;
      for (const d of [dl, dr]) { put('steel', box(1.1, 9.6, 1.1, d, -0.5, 0), M); put('steel', box(1.7, 0.5, 1.7, d, -0.5, 0), M); }
      put('steel', box(span + 1.1, 2.3, 0.9, mid, 7.1, 0), M); put('steel', box(span + 1.5, 0.12, 1.3, mid, 9.4, 0), M);
      put(key, panel(span - 1.4, 1.9, [0, 0, 1, 1], Math.PI, mid, 8.25, -0.47), M); put(key, panel(span - 1.4, 1.9, [0, 0, 1, 1], 0, mid, 8.25, 0.47), M);
      lists[key].tex = faces[made]; last = j; made++;
    }
  }
  // ── big screens: one past the far end of each grandstand, turned towards the cars coming ──
  {
    let made = 0;
    for (const st of stands) {
      if (made >= 8 || st.j === undefined) continue; const j = w(st.j + n(st.L / 2 + 10)), s = st.s, d = s * (T.hw[j] + run(s, j) + 7.5), x = T.x[j] + T.nx[j] * d, z = T.z[j] + T.nz[j] * d;
      if (!wallOn(s, j) || !free(x, z, j, s, n(20), 6) || !clear(x, z, 6)) continue;
      const M = at(j, d, 0, s > 0 ? -Math.PI * 0.72 : Math.PI * 0.72); // its face looks across the road and back up it
      for (const px of [-4.2, 4.2]) put('steel', box(0.5, 6, 0.5, px, -0.9, 0.4), M); put('steel', box(12.4, 7.2, 0.5, 0, 4.7, 0.3), M);
      put('screen', panel(11.6, 6.5, [0, 0, 1, 1], 0, 0, 8.3, 0.56), M); taken.push({ x, z, r: 7 }); made++;
    }
  }
  // ── marshal posts: an orange hut behind the fence every few hundred metres, with a light panel towards the cars coming ──
  for (let j = n(110), q = 0; j < N; j += n(230), q++) {
    const s = q % 2 ? 1 : -1; if (!wallOn(s, j) || run(s, j) < 2 || beside(s, j) || T.bridge[j]) continue;
    const d = s * (T.hw[j] + run(s, j) + 2.1), x = T.x[j] + T.nx[j] * d, z = T.z[j] + T.nz[j] * d; if (!free(x, z, j, s, n(12), 1.4) || !clear(x, z, 2)) continue;
    const M = at(j, d);
    put('plain', tint(box(2.3, 1.8, 1.7, 0, -0.6, 0), '#e9eaec'), M); put('plain', tint(box(2.3, 1.5, 1.7, 0, 1.2, 0), '#f2691c'), M); put('plain', tint(box(2.7, 0.12, 2.1, 0, 2.7, 0), '#2a2d31'), M);
    put('plain', tint(box(0.9, 0.9, 0.08, -s * 0.5, 3.0, -0.2), '#15171a'), M); put('lamp', box(0.62, 0.62, 0.03, -s * 0.5, 3.14, -0.25), M); taken.push({ x, z, r: 2.2 });
  }

  // ── what stands further back ──
  // a building w wide (along the road) and d deep, `floors` high, its front edge on the frame M's x axis
  const place = (M, bw, d, floors, kind, seed) => {
    const h = floors * FLOOR, k = 0.86 + rnd(seed) * 0.2, col = new THREE.Color(k, k * (0.97 + rnd(seed + 1) * 0.05), k * (0.93 + rnd(seed + 2) * 0.09)), nb = Math.max(1, Math.round(bw / BAYW)), nd = Math.max(1, Math.round(d / BAYW)), key = 'face' + kind;
    for (const [pw, turn, x, z, cnt] of [[bw, 0, 0, d, nb], [bw, Math.PI, 0, 0, nb], [d, Math.PI / 2, bw / 2, d / 2, nd], [d, -Math.PI / 2, -bw / 2, d / 2, nd]]) put(key, tint(panel(pw, h, [0, 0, cnt, floors], turn, x, h / 2, z), col), M);
    put('plain', tint(box(bw + 0.5, 0.7, d + 0.5, 0, h, d / 2), kind === 0 ? '#b5694a' : '#8d9297', 0.9 + rnd(seed + 3) * 0.2), M);     // the roof and its edge
    put('plain', tint(box(bw + 0.2, 3.6, d + 0.2, 0, -3, d / 2), kind === 1 ? '#39424c' : '#6d665e', 0.9), M);                          // the footing, down into the ground
    for (let q = 0; q < 2; q++) put('plain', tint(box(2 + rnd(seed + q) * 3, 1.2 + rnd(seed + q + 5), 2 + rnd(seed + q + 7) * 2, (rnd(seed + q + 9) - 0.5) * (bw - 5), h + 0.7, d * (0.3 + 0.4 * rnd(seed + q + 11))), '#9a9fa4'), M);
  };
  // a white tent: walls and a pitched roof
  const tent = (M, bw, d) => {
    put('plain', tint(box(bw, 3, d, 0, -0.6, d / 2), '#f1f2f0'), M);
    const sh = new THREE.Shape(); sh.moveTo(-bw / 2 - 0.3, 0); sh.lineTo(0, 2.6); sh.lineTo(bw / 2 + 0.3, 0); sh.closePath();
    put('plain', tint(new THREE.ExtrudeGeometry(sh, { depth: d + 0.6, bevelEnabled: false }).translate(0, 2.4, -0.3), '#fbfbf9'), M);
  };
  const town = TOWN.has(T.id);
  if (!T.scene) for (const s of [1, -1]) { // a circuit with its real surroundings (realscene.js) gets none of these made-up ones
    let j = Math.floor(rnd(s + 3) * n(60)), seed = s * 1000;
    while (j < N) {
      seed += 7.31; const bw = town ? 16 + Math.floor(rnd(seed) * 5) * BAYW : 14 + rnd(seed) * 16, d = town ? 12 + rnd(seed + 1) * 9 : 9 + rnd(seed + 1) * 5, back = town ? 6 + rnd(seed + 2) * 5 : 9 + rnd(seed + 2) * 30;
      const here = j; j += n(bw + (town ? 3 + rnd(seed + 3) * 9 : 120 + rnd(seed + 3) * 260));
      if (rnd(seed + 4) < (town ? 0.1 : 0.25) || !hasWall(s, here) || Math.abs(T.k[here]) > 0.02) continue;
      for (let row = 0; row < (town ? 3 : 1); row++) {
        if (row && rnd(seed + 20 + row) < 0.35) break;
        const d0 = T.hw[here] + run(s, here) + back + row * (d + 9), c = (d0 + d / 2) * s, x = T.x[here] + T.nx[here] * c, z = T.z[here] + T.nz[here] * c, r = Math.hypot(bw, d) / 2;
        // its four corners and its middle are clear of every road, the pit lane and what is already built
        const cs = Math.cos(T.th[here]), sn = Math.sin(T.th[here]), ok = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].every(([a, b]) => { const e = (d0 + d / 2 + b * d / 2) * s; return free(T.x[here] + T.nx[here] * e + a * bw / 2 * sn, T.z[here] + T.nz[here] * e + a * bw / 2 * cs, here, s, n(bw / 2 + 25), 3); });
        if (!ok || !clear(x, z, r * 0.8)) continue; const y = groundAt(x, z); if (!(y > -1e8)) continue;
        // turned to face the road; its ground floor stands on the lower of the road and the ground there
        const M = at(here, s * d0, Math.min(0, y - T.y[here]) + 0.2, s > 0 ? Math.PI / 2 : -Math.PI / 2), sd = seed + row * 91;
        if (town) place(M, bw, d, row ? 9 + Math.floor(rnd(sd + 5) * 14) : (T.id === 'monaco' ? 5 : 3) + Math.floor(rnd(sd + 5) * 6), row ? [1, 2, 1, 3][Math.floor(rnd(sd + 6) * 4)] : T.id === 'monaco' || T.id === 'baku' ? [0, 0, 2, 0][Math.floor(rnd(sd + 6) * 4)] : [1, 3, 2, 3][Math.floor(rnd(sd + 6) * 4)], sd);
        else if (rnd(sd + 8) < 0.5) tent(M, Math.min(bw, 16), d + 6); else place(M, bw, d, 2 + Math.floor(rnd(sd + 5) * 2), rnd(sd + 6) < 0.7 ? 3 : 2, sd);
        taken.push({ x, z, r: r + 2 });
      }
    }
  }
  // ── a far skyline: towers a kilometre or so off, all to one side ──
  if (SKYLINE.has(T.id) && !T.scene) {
    let cx = 0, cz = 0, R = 0; for (let i = 0; i < N; i++) { cx += T.x[i] / N; cz += T.z[i] / N; } for (let i = 0; i < N; i++) R = Math.max(R, Math.hypot(T.x[i] - cx, T.z[i] - cz));
    const a0 = rnd(T.len) * 6.283, M = new THREE.Matrix4();
    for (let q = 0; q < 46; q++) {
      const a = a0 + (rnd(q * 3.1) - 0.5) * 1.5, dist = R + 420 + rnd(q * 5.7) * 900, x = cx + Math.cos(a) * dist, z = cz + Math.sin(a) * dist, y = groundAt(x, z); if (!(y > -1e8)) continue;
      const bw = 26 + rnd(q + 0.3) * 26, floors = 16 + Math.floor(rnd(q + 0.6) ** 2 * 60);
      M.makeRotationY(rnd(q + 0.9) * 3).setPosition(x, y - 4, z); place(M, bw, bw * (0.7 + rnd(q) * 0.5), floors, rnd(q + 0.4) < 0.6 ? 1 : 2, q * 17.3);
    }
  }

  const steel = new THREE.MeshStandardMaterial({ color: 0x2b2f34, roughness: 0.55, metalness: 0.6 });
  const mats = { steel, plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), lamp: new THREE.MeshStandardMaterial({ color: 0x0a2a12, emissive: 0x25ff5a, emissiveIntensity: 2.2 }) };
  for (const key in lists) {
    const L = lists[key]; let mat = mats[key];
    if (!mat && key.startsWith('face')) mat = mats[key] = facade(canvasTex, FACES[+key.slice(4)]);
    if (!mat && key.startsWith('banner')) mat = new THREE.MeshStandardMaterial({ map: L.tex, emissive: 0xffffff, emissiveMap: L.tex, emissiveIntensity: 0.18, roughness: 0.6 });
    if (!mat && key === 'screen') { const t = screenTex(canvasTex); mat = new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.1, roughness: 0.4 }); }
    const m = new THREE.Mesh(mergeGeometries(L), mat); m.name = 'building'; m.castShadow = key !== 'lamp' && key !== 'screen' && !key.startsWith('banner'); m.receiveShadow = true; scene.add(m);
  }
  return taken;
}
