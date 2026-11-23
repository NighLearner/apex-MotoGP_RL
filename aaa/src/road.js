// The road's surface, as a real circuit's looks from the car: sun-bleached asphalt that is patchy and relaid in
// stretches, a dark band of rubber along the racing line (heaviest where cars brake and turn), tyre marks into the
// braking zones and away from the grid slots, and a few seams. All of it is colour only: the road's shape and grip
// are untouched.
import * as THREE from 'three';
import { gridSlot } from './track.js';

const rnd = n => { const s = Math.sin(n * 78.233 + 1.71) * 43758.5453; return s - Math.floor(s); };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// opts: W = half the road's width; line = the racing line (raceline.js: d = metres left of the middle, v = speed, kap =
// how sharply it turns); strip, pbr, noise and fbm from world.js
export function paintRoad(scene, T, { W, line, strip, pbr, aniso, noise, fbm }) {
  const N = T.N, at = n => Math.round(n / T.ds);
  // how hard the cars are braking and turning at each sample, 0..1: that is where rubber goes down
  const brake = new Float32Array(N), turn = new Float32Array(N), ld = line ? line.d : new Float32Array(N);
  if (line) for (let j = 0; j < N; j++) { brake[j] = clamp((line.v[j] - line.v[(j + at(30)) % N]) / 10, 0, 1); turn[j] = clamp(line.kap[j] * 55, 0, 1); }

  const cols = 25, d = c => W - (2 * W) * c / (cols - 1);
  strip(scene, T, Array.from({ length: cols }, (_, c) => ({ d: d(c), h: 0 })), { uTile: 6.5, vTile: 6.5, color: (j, c, x, z) => {
    const dd = d(c); let k = 2.9 * (0.84 + 0.24 * fbm(x * 0.04, z * 0.04));               // bleached by the sun, and never even
    // stretches that were relaid: a whole width or one half of it, a shade lighter or darker than what is around it
    const b = Math.floor(j * T.ds / 46), half = rnd(b * 2.11);
    if (rnd(b * 1.37) > 0.5 && (half < 0.4 || (half < 0.7 ? dd > 0 : dd < 0))) k *= 1 + (rnd(b * 3.3) - 0.5) * 0.24;
    // rubber along the racing line
    const off = dd - ld[j], use = 0.5 + 0.5 * Math.max(brake[j], turn[j]);
    k *= 1 - 0.46 * use * Math.exp(-off * off / 3.1) * (0.78 + 0.22 * noise(j * 0.07, c * 0.9));
    k *= 1 + 0.09 * Math.pow(Math.abs(dd) / W, 4);                                          // dust towards the edges
    return [k, k * 0.985, k * 0.955];
  } }, pbr('asphalt_track', 1, 1, aniso, { vertexColors: true, roughness: 1 }), { receiveShadow: true, name: 'road' });

  // tyre marks and seams: thin dark ribbons lying on the road, each fading in and out along its length
  const pos = [], col = [], idx = [];
  // from sample j0 for `len` metres; off(t) = metres left of the road's middle at t = 0..1 along it; dark = how black at its strongest
  function mark(j0, len, off, width, dark, fadeIn = 0.15) {
    const n = Math.max(2, at(len)), base = pos.length / 3;
    for (let q = 0; q <= n; q++) {
      const j = (j0 + q) % N, t = q / n, o = clamp(off(t, j), -(W - 0.7), W - 0.7), a = dark * Math.min(1, t / fadeIn) * Math.min(1, (1 - t) / 0.35);
      for (const s of [-1, 1]) { const e = o + s * width / 2; pos.push(T.x[j] + T.nx[j] * e, T.y[j] + 0.003, T.z[j] + T.nz[j] * e); col.push(1, 1, 1, a); }
      if (q < n) { const p = base + q * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
    }
  }
  if (line) {
    // braking zones: marks from locked and sliding tyres, in pairs a car's width apart, drifting a little off the line
    for (let j = 0, seed = 0; j < N; j++) {
      if (!(brake[j] > 0.45 && brake[(j + N - 1) % N] <= 0.45)) continue;
      const n = 4 + Math.floor(rnd(j * 0.31) * 5);
      for (let k = 0; k < n; k++) {
        const s = ++seed * 7.7, start = (j + N - at(20 + rnd(s) * 50)) % N, len = 28 + rnd(s + 1) * 60, side = (rnd(s + 2) - 0.5) * 3.4, drift = (rnd(s + 3) - 0.5) * 1.2, pair = rnd(s + 4) < 0.6;
        for (const w of pair ? [-0.8, 0.8] : [0]) mark(start, len, (t, jj) => ld[jj] + side + w + drift * t, 0.3, 0.3 + rnd(s + 5 + w) * 0.3);
      }
    }
    // out of the slow corners: the two dark lines of cars putting the power down
    for (let j = 0, seed = 0; j < N; j++) {
      if (!(turn[j] > 0.55 && turn[(j + 1) % N] <= 0.55 && line.v[j] < 45)) continue;
      for (let k = 0; k < 3; k++) { const s = ++seed * 5.3 + 400, side = (rnd(s) - 0.5) * 1.6; for (const w of [-0.8, 0.8]) mark((j + N - at(8)) % N, 22 + rnd(s + 1) * 30, (t, jj) => ld[jj] + side + w, 0.34, 0.25 + rnd(s + 2) * 0.25, 0.3); }
    }
  }
  // the grid: every car leaves two lines from its slot at each start
  for (let k = 0; k < 22; k++) { const g = gridSlot(T, k), j = at(g.s) % N; for (const w of [-0.82, 0.82]) mark(j, 14 + rnd(k * 3.1) * 8, () => g.d + w, 0.34, 0.26 + rnd(k + 0.4) * 0.16, 0.04); } // faint: the white grid boxes are what should be seen
  // seams where two strips of asphalt meet, along the middle and a lane to either side
  for (let b = 0; b * 140 < T.len; b++) { if (rnd(b * 9.1) < 0.45) continue; const o = [0, W * 0.5, -W * 0.5][Math.floor(rnd(b * 4.7) * 3)]; mark(at(b * 140), 90 + rnd(b * 1.9) * 160, () => o, 0.07, 0.4, 0.02); }

  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
  const marks = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.75, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  marks.receiveShadow = true; marks.name = 'tyre-marks'; marks.renderOrder = 1; scene.add(marks);
}
