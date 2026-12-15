// Car physics: a single-track model with tyre slip, weight transfer, downforce and drag, stepped at 240 Hz.
import { locate, wrapPi } from './track.js';

export const CAR = {
  mass: 800, inertia: 1150, wheelbase: 3.32, a: 1.82, b: 1.50, cgH: 0.28,
  CdA: 1.25, ClA: 3.6, aeroFront: 0.42, rho: 1.225, g: 9.81,
  mu: 1.75, rearGrip: 1.1, tyreB: 11, tyreC: 1.5,
  power: 735e3, brakeBias: 0.6, steerMax: 0.38,
  gearTop: [0, 125, 160, 195, 229, 262, 294, 326, 362].map(k => k / 3.6),
  rpmMax: 12500, rpmIdle: 4000, shiftUp: 11800,
  runoff: 11 // metres of grass between the track edge and the barrier
};
export const kDown = 0.5 * CAR.rho * CAR.ClA / CAR.mass;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function newCar() {
  return { x: 0, z: 0, y: 0, h: 0, vx: 0, vy: 0, r: 0, delta: 0, steerIn: 0, thr: 0, brk: 0,
    ax: 0, ay: 0, gear: 1, rpm: CAR.rpmIdle, shiftT: 0, slipF: 0, slipR: 0, off: false, kerb: 0, hit: 0,
    idx: 0, s: 0, d: 0, prevS: 0, wheelRot: 0 };
}
export function placeCar(c, T, s, d = 0) {
  const i = Math.round(s / T.ds) % T.N;
  c.x = T.x[i] + T.nx[i] * d; c.z = T.z[i] + T.nz[i] * d; c.h = T.th[i];
  c.vx = c.vy = c.r = c.delta = c.ax = c.ay = 0; c.gear = 1;
  locate(T, c.x, c.z, -1, c); c.prevS = c.s;
}
const tyre = (alpha, load, mu) => -mu * load * Math.sin(CAR.tyreC * Math.atan(CAR.tyreB * alpha));

export function stepCar(c, inp, dt, T) {
  const P = CAR, m = P.mass, L = P.wheelbase;
  const sp = Math.hypot(c.vx, c.vy), q = 0.5 * P.rho * sp * sp, down = q * P.ClA;
  const edge = Math.abs(c.d) - T.hw[c.idx];
  c.off = edge > 1.3;
  const mu = c.off ? 0.8 : P.mu;
  c.thr = inp.thr; c.brk = inp.brk;

  // wheel loads
  const shift = m * c.ax * P.cgH / L;
  const Fzf = Math.max(300, m * P.g * P.b / L + down * P.aeroFront - shift);
  const Fzr = Math.max(300, m * P.g * P.a / L + down * (1 - P.aeroFront) + shift);

  // steering: full input puts the front tyres at about their peak, at any speed
  const aLat = mu * (P.g + kDown * sp * sp);
  const dMax = Math.min(P.steerMax, L * aLat / Math.max(sp * sp, 1) + 0.105);
  let want = inp.steer * dMax;
  if (sp > 8) want += clamp(Math.atan2(c.vy, Math.abs(c.vx)) * 0.8, -0.25, 0.25) * sstep(0.03, 0.12, Math.abs(Math.atan2(c.vy, Math.abs(c.vx)))); // help catch slides
  c.delta += clamp(want - c.delta, -2.2 * dt, 2.2 * dt);
  c.steerIn = inp.steer;

  // gearbox
  if (c.shiftT > 0) c.shiftT -= dt;
  const rpmOf = g => P.rpmMax * Math.abs(c.vx) / P.gearTop[g];
  if (rpmOf(c.gear) > P.shiftUp && c.gear < 8) { c.gear++; c.shiftT = 0.045; }
  else if (c.gear > 1 && rpmOf(c.gear - 1) < 10600) { c.gear--; c.shiftT = 0.03; }
  const rr = rpmOf(c.gear);
  c.rpm = Math.max(P.rpmIdle + inp.thr * 2500 * (sp < 3 ? 1 : 0), Math.min(rr, P.rpmMax));

  // tyre slip angles, and how much of each axle's grip turning is already using
  const vxs = Math.max(Math.abs(c.vx), 3), muR = mu * P.rearGrip;
  const af = Math.atan2(c.vy + P.a * c.r, vxs) - c.delta, ar = Math.atan2(c.vy - P.b * c.r, vxs);
  const useF = Math.abs(Math.sin(P.tyreC * Math.atan(P.tyreB * af))), useR = Math.abs(Math.sin(P.tyreC * Math.atan(P.tyreB * ar)));
  const leftF = Math.sqrt(Math.max(0.04, 1 - useF * useF)), leftR = Math.sqrt(Math.max(0.04, 1 - useR * useR));

  // drive and brake forces. Turning gets the grip first; traction control and ABS hand out what is left.
  let Fd = 0, Fbf = 0, Fbr = 0;
  const reversing = c.vx < 0.5 && inp.brk > 0.5 && inp.thr < 0.05 && sp < 9;
  if (reversing) Fd = c.vx > -8 ? -4500 * inp.brk : 0;
  else {
    const pf = rr >= P.rpmMax ? 0.05 : c.shiftT > 0 ? 0 : 1;
    Fd = Math.min(P.power * pf * inp.thr / Math.max(sp, 14), 0.95 * muR * Fzr * leftR);
    if (c.vx < -0.3) Fd = inp.thr * 7000;
    const on = inp.brk * Math.sign(c.vx || 1) * sstep(0, 0.6, sp);
    Fbf = on * Math.min(mu * Fzf * 0.98 * leftF, mu * (Fzf + Fzr) * P.brakeBias);
    Fbr = on * Math.min(muR * Fzr * 0.9 * leftR, mu * (Fzf + Fzr) * (1 - P.brakeBias));
  }
  const Fyf = tyre(af, Fzf, mu), Fyr = tyre(ar, Fzr, muR);
  c.slipF = Math.abs(af) * P.tyreB / 1.2; c.slipR = Math.abs(ar) * P.tyreB / 1.2; // ~1 = at the limit

  const rel = wrapPi(c.h - T.th[c.idx]);
  const drag = (q * P.CdA + m * (0.15 + (c.off ? 5.5 * Math.min(1, sp / 6) : 0))) * Math.sign(c.vx || 1);
  const Fx = Fd - Fbf * Math.cos(c.delta) - Fbr - Fyf * Math.sin(c.delta) - drag - m * P.g * T.slope[c.idx] * Math.cos(rel);
  const Fy = Fyf * Math.cos(c.delta) + Fyr;
  const ax = Fx / m, ay = Fy / m;
  let vx = c.vx + (ax + c.vy * c.r) * dt, vy = c.vy + (ay - c.vx * c.r) * dt;
  let r = c.r + (P.a * Fyf * Math.cos(c.delta) - P.b * Fyr) / P.inertia * dt;
  if (!reversing && inp.thr < 0.02 && Math.abs(vx) < 0.15) vx = 0;

  // below walking pace the slip model is meaningless: blend to simple rolling
  const w = sstep(2, 7, Math.abs(vx));
  const rk = vx * Math.tan(c.delta) / L;
  r = rk + (r - rk) * w; vy = rk * P.b + (vy - rk * P.b) * w;
  c.ax += (ax - c.ax) * Math.min(1, dt * 30); c.ay += (ay - c.ay) * Math.min(1, dt * 30);
  c.vx = vx; c.vy = vy; c.r = r;

  c.h += r * dt;
  const sh = Math.sin(c.h), ch = Math.cos(c.h);
  c.x += (sh * vx + ch * vy) * dt; c.z += (ch * vx - sh * vy) * dt;
  c.prevS = c.s; locate(T, c.x, c.z, c.idx, c);
  c.wheelRot += vx / 0.345 * dt;

  // kerbs sit on the outside edges; feel them as a rumble
  const e2 = Math.abs(c.d) - T.hw[c.idx];
  c.kerb = e2 > -0.9 && e2 < 1.3 && sp > 5 ? 1 : 0;

  // barrier
  c.hit = Math.max(0, c.hit - dt * 3);
  const lim = T.hw[c.idx] + P.runoff - 1.0;
  if (Math.abs(c.d) > lim) {
    const side = Math.sign(c.d), over = Math.abs(c.d) - lim, j = c.idx;
    c.x -= T.nx[j] * over * side; c.z -= T.nz[j] * over * side; c.d = lim * side;
    const r2 = wrapPi(c.h - T.th[j]), into = Math.sin(r2) * side * Math.sign(c.vx || 1);
    if (into > 0) { c.hit = Math.min(1, into * sp / 12); c.vx *= 1 - 0.55 * into; c.h -= r2 * 0.6 * Math.min(1, into * 3); c.r *= 0.3; c.vy *= 0.3; }
  }
}

// Simple driver used for testing: follows the middle of the road at a safe speed.
export function autoDrive(c, T, prof, out, pace = 0.92) {
  const sp = Math.abs(c.vx), ld = 8 + sp * 0.28, j = (c.idx + Math.round(ld / T.ds)) % T.N;
  const px = T.x[j] - c.x, pz = T.z[j] - c.z, alpha = wrapPi(Math.atan2(px, pz) - c.h), dist = Math.hypot(px, pz) || 1;
  const want = Math.atan(2 * CAR.wheelbase * Math.sin(alpha) / dist);
  const aLat = CAR.mu * (CAR.g + kDown * sp * sp), dMax = Math.min(CAR.steerMax, CAR.wheelbase * aLat / Math.max(sp * sp, 1) + 0.105);
  out.steer = clamp(want / dMax * 1.6, -1, 1);
  const vt = prof[(c.idx + 3 + Math.round(sp * 0.12 / T.ds)) % T.N] * pace;
  if (sp > vt + 0.5) { out.thr = 0; out.brk = clamp((sp - vt) / 6, 0.1, 1); } else { out.thr = clamp((vt - sp) / 3, 0.15, 1); out.brk = 0; }
  return out;
}
