// The racing line round a circuit and how fast the car can be at each point of it.
// Used for the driving-line help drawn on the road, and by the test driver.
import { EIGHT } from './phys.js';
import * as THREE from 'three';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// What the car is taken to be able to do: sideways grip, extra grip per (m/s)^2 from downforce, braking as a share of that
// grip, and top speed. tools/torcs-ref/js/line-check.mjs measures the real car (downforce 0.005 per (m/s)^2) and has the test
// driver follow the line: with these numbers it laps Harbor Ring in 53.6 s and stays within 2.5 m of the line. Asking for
// more (1.75 / 0.0048) is 5 s a lap quicker but the car runs 7 m wide of the line, which is no use as a guide.
export const LINE_CAR = EIGHT ? { mu: 1.55, kDown: 0.003, brake: 0.84, vmax: 100 } : { mu: 1.55, kDown: 0.0035, brake: 0.85, vmax: 88 };

// T = the circuit (track.js). margin = how far the line stays from the road's edge, in metres.
export function raceLine(T, car = LINE_CAR, margin = 1.9) {
  const N = T.N, d = new Float32Array(N), x = Float32Array.from(T.x), z = Float32Array.from(T.z);
  // Bend the line as little as possible while staying on the road: each point moves across the track towards where its
  // neighbours say a smooth curve would be. Coarse spacing first so whole corners straighten out, then finer.
  for (const [k, iters] of [[24, 500], [12, 400], [6, 300], [3, 200], [1, 120]]) {
    for (let it = 0; it < iters; it++) for (let i = 0; i < N; i++) {
      const a = (i - 2 * k + 2 * N) % N, b = (i - k + N) % N, c = (i + k) % N, e = (i + 2 * k) % N;
      const tx = (-x[a] + 4 * x[b] + 4 * x[c] - x[e]) / 6, tz = (-z[a] + 4 * z[b] + 4 * z[c] - z[e]) / 6;
      const lim = T.hw[i] - margin, want = clamp((tx - T.x[i]) * T.nx[i] + (tz - T.z[i]) * T.nz[i], -lim, lim);
      d[i] += (want - d[i]) * 0.5; x[i] = T.x[i] + T.nx[i] * d[i]; z[i] = T.z[i] + T.nz[i] * d[i];
    }
  }
  // how sharply the line turns at each point (1 / radius), from three points 6 m apart, lightly smoothed
  const raw = new Float32Array(N), kap = new Float32Array(N), q = 3;
  for (let i = 0; i < N; i++) {
    const a = (i - q + N) % N, b = (i + q) % N, ax = x[i] - x[a], az = z[i] - z[a], bx = x[b] - x[i], bz = z[b] - z[i];
    const cross = ax * bz - az * bx, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(x[b] - x[a], z[b] - z[a]);
    raw[i] = 2 * Math.abs(cross) / (la * lb * lc || 1);
  }
  for (let i = 0; i < N; i++) { let s = 0; for (let j = -2; j <= 2; j++) s += raw[(i + j + N) % N]; kap[i] = s / 5; }
  // fastest speed through each point, then walk backwards so each point is reachable under braking
  // Brake assistance reduces corner entry speeds. In the eight-speed
  // trial, plan those entries backwards without capping clear straights.
  function speedPlan(pace) {
    const v = new Float32Array(N), g = 9.81;
    for (let i = 0; i < N; i++) {
      const den = kap[i] - car.mu * car.kDown;
      v[i] = den <= 1e-5 ? car.vmax : Math.min(car.vmax, pace * Math.sqrt(car.mu * g / den));
    }
    for (let p = 2 * N; p >= 0; p--) {
      const i = p % N, vn = v[(i + 1) % N];
      v[i] = Math.min(v[i], Math.sqrt(vn * vn + 2 * car.brake * pace * car.mu * (g + car.kDown * vn * vn) * T.ds));
    }
    return v;
  }
  const v = speedPlan(1);
  // Keys match BRAKE_AST (High, Medium, Low). Leave a margin even on
  // Low for a player holding full throttle through chicanes.
  const assisted = EIGHT ? { 0.82: speedPlan(0.82), 0.9: speedPlan(0.87), 1: speedPlan(0.91) } : null;
  return { x, z, d, v, assisted, kap, d0: i => d[i] };
}

// The line drawn on the road ahead of the car, in the style of the official F1 game's 3D racing line: a row of short flat
// bars along the racing line. Each bar is green where the car's speed is fine for that point, through yellow to red where
// it is going too fast for it, so a corner turns red as the car comes up to it and green again once it has slowed.
const AHEAD = 230, HALF = 0.26, LIFT = 0.05, GREEN = [0.16, 1.0, 0.32], YELLOW = [1.0, 0.88, 0.1], RED = [1.0, 0.12, 0.1];
export function makeLineView(T, line) {
  const N = T.N, M = 2 * N, pos = new Float32Array(M * 6), col = new Float32Array(M * 8), idx = new Uint32Array(N * 6);
  // two laps of points, so the stretch ahead of the car is always one unbroken run. A bar joins an even point to the next
  // one (about 2 m), and the step after it is left empty: 2 m of bar, 2 m of gap.
  for (let i = 0; i < M; i++) {
    const j = i % N, a = (j - 1 + N) % N, b = (j + 1) % N, tx = line.x[b] - line.x[a], tz = line.z[b] - line.z[a], l = Math.hypot(tx, tz) || 1, nx = tz / l, nz = -tx / l;
    pos.set([line.x[j] + nx * HALF, T.y[j] + LIFT, line.z[j] + nz * HALF, line.x[j] - nx * HALF, T.y[j] + LIFT, line.z[j] - nz * HALF], i * 6);
    if (i % 2 === 0 && i < M - 1) idx.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], (i / 2) * 6);
  }
  const g = new THREE.BufferGeometry(), colour = new THREE.BufferAttribute(col, 4);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', colour); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 2;
  function update(car, on) {
    mesh.visible = on; if (!on) return;
    const i0 = (car.idx + 5) & ~1, sp = Math.hypot(car.vx, car.vy); g.setDrawRange((i0 / 2) * 6, (AHEAD / 2) * 6);
    for (let q = 0; q < AHEAD; q += 2) {
      const i = i0 + q, t = clamp((sp - line.v[i % N] + 4) / 6, 0, 1), lo = t < 0.5 ? GREEN : YELLOW, hi = t < 0.5 ? YELLOW : RED, k = t < 0.5 ? t * 2 : t * 2 - 1;
      const alpha = 0.9 * Math.min(1, (q + 2) / 8) * Math.min(1, (AHEAD - q) / 60);
      for (let s = 0; s < 4; s++) { const o = (i * 2 + s) * 4; col[o] = lo[0] + (hi[0] - lo[0]) * k; col[o + 1] = lo[1] + (hi[1] - lo[1]) * k; col[o + 2] = lo[2] + (hi[2] - lo[2]) * k; col[o + 3] = alpha; }
    }
    colour.clearUpdateRanges(); colour.addUpdateRange(i0 * 8, AHEAD * 8); colour.needsUpdate = true;
  }
  return { mesh, update };
}
