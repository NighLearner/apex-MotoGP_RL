// The road's surface, as a real circuit's looks from the car: sun-bleached asphalt that is patchy and relaid in
// stretches, a dark band of rubber along the racing line (heaviest where cars brake and turn), tyre marks into the
// braking zones and away from the grid slots, and a few seams. All of it is colour only: the road's shape and grip
// are untouched.
import * as THREE from 'three';
import { gridSlot } from './track.js';

const rnd = n => { const s = Math.sin(n * 78.233 + 1.71) * 43758.5453; return s - Math.floor(s); };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const SEEN = [83, 72, 65]; /* the plain road's middle colour in a picture taken straight down (tools/circuits/ground/colour_check.py), 0-255 */

// opts: line = the racing line (raceline.js: d = metres left of the middle, v = speed, kap =
// how sharply it turns); strip, pbr, noise and fbm from world.js
export function paintRoad(scene, T, { line, strip, pbr, aniso, noise, fbm, look }) {
  const N = T.N, H = T.hw, at = n => Math.round(n / T.ds); // H[j]: half the road's width at sample j
  // how hard the cars are braking and turning at each sample, 0..1: that is where rubber goes down
  const brake = new Float32Array(N), turn = new Float32Array(N), ld = line ? line.d : new Float32Array(N);
  if (line) for (let j = 0; j < N; j++) { brake[j] = clamp((line.v[j] - line.v[(j + at(30)) % N]) / 10, 0, 1); turn[j] = clamp(line.kap[j] * 55, 0, 1); }

  const cols = 25, d = (c, j) => H[j] - (2 * H[j]) * c / (cols - 1);
  // the road's own colour round the lap, where it was read off the aerial photo (tools/circuits/ground/road_tone.py):
  // each point's colour against what the game's plain road looks like from above (SEEN), in linear light
  const RT = T.sides && T.sides.roadTone, tone = RT ? (j => { const f = j * T.ds / RT.step, a = Math.floor(f) % RT.rgb.length, b = (a + 1) % RT.rgb.length, t = f - Math.floor(f);
    return [0, 1, 2].map(c => Math.pow((RT.rgb[a][c] * (1 - t) + RT.rgb[b][c] * t) / SEEN[c], 2.2)); }) : null;
  if (look) newRoad(scene, T, { cols, d, ld, brake, turn, strip, pbr, aniso, fbm, tone });
  else strip(scene, T, Array.from({ length: cols }, (_, c) => ({ d: j => d(c, j), h: 0 })), { uTile: 6.5, vTile: 6.5, color: (j, c, x, z) => {
    const dd = d(c, j); let k = 2.9 * (0.84 + 0.24 * fbm(x * 0.04, z * 0.04));               // bleached by the sun, and never even
    // stretches that were relaid: a whole width or one half of it, a shade lighter or darker than what is around it
    const b = Math.floor(j * T.ds / 46), half = rnd(b * 2.11);
    if (rnd(b * 1.37) > 0.5 && (half < 0.4 || (half < 0.7 ? dd > 0 : dd < 0))) k *= 1 + (rnd(b * 3.3) - 0.5) * 0.24;
    // rubber along the racing line
    const off = dd - ld[j], use = 0.5 + 0.5 * Math.max(brake[j], turn[j]);
    k *= 1 - 0.46 * use * Math.exp(-off * off / 3.1) * (0.78 + 0.22 * noise(j * 0.07, c * 0.9));
    k *= 1 + 0.09 * Math.pow(Math.abs(dd) / H[j], 4);                                          // dust towards the edges
    if (tone) { const q = tone(j); return [k * q[0], k * 0.985 * q[1], k * 0.955 * q[2]]; }
    return [k, k * 0.985, k * 0.955];
  } }, pbr('asphalt_track', 1, 1, aniso, { vertexColors: true, roughness: 1 }), { receiveShadow: true, name: 'road' });

  // tyre marks and seams: thin dark ribbons lying on the road, each fading in and out along its length
  const pos = [], col = [], idx = [];
  // from sample j0 for `len` metres; off(t) = metres left of the road's middle at t = 0..1 along it; dark = how black at its strongest
  function mark(j0, len, off, width, dark, fadeIn = 0.15) {
    const n = Math.max(2, at(len)), base = pos.length / 3;
    for (let q = 0; q <= n; q++) {
      const j = (j0 + q) % N, t = q / n, o = clamp(off(t, j), -(H[j] - 0.7), H[j] - 0.7), a = dark * Math.min(1, t / fadeIn) * Math.min(1, (1 - t) / 0.35);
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
  for (let b = 0; b * 140 < T.len; b++) { if (rnd(b * 9.1) < 0.45) continue; const o = [0, 0.5, -0.5][Math.floor(rnd(b * 4.7) * 3)]; mark(at(b * 140), 90 + rnd(b * 1.9) * 160, (t, jj) => o * H[jj], 0.07, 0.4, 0.02); }

  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
  const marks = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.75, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  marks.receiveShadow = true; marks.name = 'tyre-marks'; marks.renderOrder = 1; scene.add(marks);
}

// The newer look's road. The same strip of asphalt, but: smoother (the scan's grit is turned down), a little warmer, with a
// slight sheen, and the rubber is worked out for every pixel instead of every half metre: a broad dark band along the
// racing line with the two tyre tracks in it, streaky along the road, heavier where cars brake and turn, and shinier
// than the bare asphalt beside it.
const TEX_MEAN = 'vec3(0.0161, 0.0129, 0.0119)'; // the asphalt scan's average colour
function newRoad(scene, T, { cols, d, ld, brake, turn, strip, pbr, aniso, fbm, tone }) {
  const N = T.N, H = T.hw, mat = pbr('asphalt_track', 1, 1, aniso, { vertexColors: true, roughness: 0.82 });
  mat.normalScale.set(0.5, 0.5);
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLine;\nvarying vec3 vLine;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLine = vec3(aLine, uv.y * 6.5);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vLine; float gRub;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb = mix(${TEX_MEAN}, diffuseColor.rgb, 0.45);
{ float o = vLine.x, n1 = vn(vec2(o * 1.5, vLine.z * 0.011)), n2 = vn(vec2(o * 5.5 + 7.0, vLine.z * 0.027));
  float band = exp(-o * o / 3.6), tracks = exp(-pow(abs(o) - 0.82, 2.0) / 0.16);
  gRub = clamp(vLine.y * (0.25 * band * (0.5 + 1.0 * n1) + 0.3 * tracks * (0.35 + 1.2 * n2)), 0.0, 0.7); }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - gRub;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - 0.35 * gRub;');
  };
  const pieces = strip(scene, T, Array.from({ length: cols }, (_, c) => ({ d: j => d(c, j), h: 0 })), { uTile: 6.5, vTile: 6.5, color: (j, c, x, z) => {
    const dd = d(c, j); let k = 3.1 * (0.86 + 0.2 * fbm(x * 0.04, z * 0.04));
    const b = Math.floor(j * T.ds / 46), half = rnd(b * 2.11);
    if (rnd(b * 1.37) > 0.5 && (half < 0.4 || (half < 0.7 ? dd > 0 : dd < 0))) k *= 1 + (rnd(b * 3.3) - 0.5) * 0.2; // relaid stretches
    k *= 1 + 0.1 * Math.pow(Math.abs(dd) / H[j], 4);                                                                    // dust towards the edges
    if (tone) { const q = tone(j); return [k * q[0], k * 0.97 * q[1], k * 0.85 * q[2]]; }
    return [k, k * 0.97, k * 0.85];
  } }, mat, { receiveShadow: true, name: 'road' });
  // for every point of the strip: how far it is from the racing line (metres to its left), and how heavily the line is used there
  const a = new Float32Array((N + 1) * cols * 2);
  for (let i = 0; i <= N; i++) { const j = i % N, use = 0.5 + 0.38 * Math.max(brake[j], turn[j]); for (let c = 0; c < cols; c++) { a[(i * cols + c) * 2] = d(c, j) - ld[j]; a[(i * cols + c) * 2 + 1] = use; } }
  const attr = new THREE.BufferAttribute(a, 2); for (const p of pieces) p.geometry.setAttribute('aLine', attr);
}
