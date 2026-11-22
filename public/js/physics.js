// Car model. The figures below are real Formula 1 car numbers (2022–25 rules era).
import { locate, wrapPi } from './track.js';

export const F1 = {
  mass: 798,            // kg – minimum car weight including driver
  g: 9.81, rho: 1.225,  // gravity, air density
  CdA: 1.30,            // drag area (m²) -> ~350 km/h top speed with full power
  ClA: 3.7,             // downforce area (m²) -> about 2× the car's weight at 300 km/h
  drsDrag: 0.74,        // DRS open: ~26% less drag (+15–20 km/h)
  drsDown: 0.92,
  mu: 1.75,             // slick tyre peak grip
  pICE: 626e3,          // V6 turbo: ~840 hp
  pERS: 120e3,          // MGU-K: 120 kW (~160 hp) -> ~1000 hp total
  bat: 4e6,             // energy store: 4 MJ
  harvest: 120e3,       // max recovery under braking
  trickle: 30e3,        // MGU-H style recovery while driving
  L: 3.6,               // wheelbase (m)
  gearTop: [0, 128, 163, 198, 232, 264, 295, 327, 362].map(k => k / 3.6), // speed at the limiter in each of 8 gears
  rpmMax: 12500, rpmIdle: 4200, shiftUp: 11900,
  steerMax: 0.42
};
// Eight original teams. Each car trades off the same real-world quantities F1 teams do.
// pm = engine power, cd = drag, cl = downforce, mu = mechanical grip, wk = tyre wear rate, bm = battery size
export const TEAMS = [
  { name: 'Vortex Racing',     col: 0x1f5fe0, acc: 0xffd21a, pm: 1.000, cd: 1.00, cl: 1.00, mu: 1.000, wk: 1.00, bm: 1.00, tag: 'All-rounder' },
  { name: 'Crimson Works',     col: 0xc81e2b, acc: 0xf4f1ec, pm: 1.020, cd: 1.01, cl: 1.00, mu: 1.000, wk: 1.18, bm: 1.00, tag: 'Most power, hard on tyres' },
  { name: 'Silverline GP',     col: 0xb9c2cc, acc: 0x12c7b2, pm: 1.000, cd: 0.95, cl: 0.95, mu: 1.000, wk: 1.00, bm: 1.00, tag: 'Low drag, fastest on straights' },
  { name: 'Solar Motorsport',  col: 0xff8a1e, acc: 0x18b6ff, pm: 1.000, cd: 1.04, cl: 1.06, mu: 1.000, wk: 1.05, bm: 1.00, tag: 'Most downforce, fastest in corners' },
  { name: 'Emerald Engineering', col: 0x0f7a4f, acc: 0xc6f03a, pm: 0.985, cd: 1.00, cl: 1.00, mu: 1.000, wk: 0.72, bm: 1.00, tag: 'Kindest to its tyres' },
  { name: 'Polar Dynamics',    col: 0xf2f4f7, acc: 0xff3fa4, pm: 0.995, cd: 1.01, cl: 1.00, mu: 1.000, wk: 1.00, bm: 1.25, tag: 'Biggest battery' },
  { name: 'Night Owl Racing',  col: 0x1b1b24, acc: 0x9a5cff, pm: 0.990, cd: 1.00, cl: 1.01, mu: 1.015, wk: 1.00, bm: 1.00, tag: 'Best traction out of slow corners' },
  { name: 'Azure Sport',       col: 0x49b8f2, acc: 0x0d2a66, pm: 1.010, cd: 0.98, cl: 0.97, mu: 1.000, wk: 1.08, bm: 0.95, tag: 'Quick in a straight line' }
];
export function teamStats(t) {
  const P = F1, pw = (P.pICE * t.pm + P.pERS);
  return {
    hp: Math.round(pw / 745.7),
    top: Math.round(Math.cbrt(pw / (0.5 * P.rho * P.CdA * t.cd)) * 3.6),
    topDrs: Math.round(Math.cbrt(pw / (0.5 * P.rho * P.CdA * t.cd * P.drsDrag)) * 3.6),
    down: Math.round(0.5 * P.rho * P.ClA * t.cl * 83.33 * 83.33 / 9.81),
    cornerG: +(P.mu * t.mu * (P.g + 0.5 * P.rho * P.ClA * t.cl * 69.44 * 69.44 / P.mass) / 9.81).toFixed(2),
    tyre: Math.round(100 / t.wk), mj: +(P.bat * t.bm / 1e6).toFixed(1)
  };
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function newCar(id, name, ci, bot, skill, num) {
  const tm = TEAMS[ci % TEAMS.length];
  return {
    id, name, ci, bot, num: num || 1, tm, batMax: F1.bat * tm.bm, skill: skill || 0.95, local: false,
    x: 0, z: 0, y: 0, h: 0, v: 0, steer: 0, delta: 0, gear: 1, rpm: F1.rpmIdle, manual: false,
    drs: false, drsOK: false, ersOn: false, bat: F1.bat * tm.bm, wear: [0, 0, 0, 0], tow: 0,
    idx: 0, s: 0, d: 0, prevS: 0, off: false, rev: false, revT: 0,
    ax: 0, ay: 0, thr: 0, brk: 0, topV: 0,
    lap: 0, lapStart: 0, mask: 0, wrong: false, sec: [0, 0, 0], bestSec: [0, 0, 0], last: 0, best: 0,
    fin: false, finTime: 0, finPos: 0, botOff: 0, botTgt: 0, net: null
  };
}

export function placeOnGrid(c, T, i) {
  const s = T.len - 10 - 8 * i, idx = Math.round(s / T.ds) % T.N, d = (i % 2 ? -2.8 : 2.8);
  c.x = T.x[idx] + T.nx[idx] * d; c.z = T.z[idx] + T.nz[idx] * d; c.h = T.th[idx];
  locate(T, c.x, c.z, -1, c); c.prevS = c.s; c.y = T.y[c.idx] - c.d * Math.tan(T.bank[c.idx]);
  c.botOff = c.botTgt = d;
}

export const rpmFor = (g, sp) => F1.rpmMax * sp / F1.gearTop[g];

export function steerLimit(c, T) {
  const sp = Math.abs(c.v); if (sp < 1) return F1.steerMax;
  const q = 0.5 * F1.rho * sp * sp, wear = (c.wear[0] + c.wear[1] + c.wear[2] + c.wear[3]) * 0.25;
  const amax = (c.off ? 0.8 : F1.mu * c.tm.mu * (1 - 0.12 * wear)) * (F1.mass * F1.g + q * F1.ClA * c.tm.cl) / F1.mass;
  return Math.min(F1.steerMax, 1.25 * F1.L * amax / (sp * sp));
}

export function stepCar(c, inp, dt, T, cars) {
  const P = F1, tm = c.tm; let v = c.v; const sp = Math.abs(v), i = c.idx;
  const bank = T.bank[i], rel = wrapPi(c.h - T.th[i]), cosr = Math.cos(rel);
  const off = c.d > T.halfW + 0.8 || c.d < -T.halfW - 0.8; c.off = off;
  const w = c.wear, wearAvg = (w[0] + w[1] + w[2] + w[3]) * 0.25;
  const mu = off ? 0.8 : P.mu * tm.mu * (1 - 0.12 * wearAvg);
  const thr = inp.thr, brk = inp.brk; c.thr = thr; c.brk = brk;
  if (brk > 0.1 || !c.drsOK) c.drs = false;
  const q = 0.5 * P.rho * v * v;
  const N = P.mass * P.g * Math.cos(bank) + q * P.ClA * tm.cl * (c.drs ? P.drsDown : 1);
  const amax = mu * N / P.mass;

  // slipstream
  let tow = 0; const fx = Math.sin(c.h), fz = Math.cos(c.h);
  if (sp > 30) for (const o of cars) {
    if (o === c) continue;
    const dx = o.x - c.x, dz = o.z - c.z, a = dx * fx + dz * fz;
    if (a < 3 || a > 70) continue;
    const l = Math.abs(dx * fz - dz * fx); if (l > 2.6) continue;
    tow = Math.max(tow, (1 - a / 70) * (1 - l / 2.6 * 0.5));
  }
  c.tow = tow;
  const aRes = (q * P.CdA * tm.cd * (c.drs ? P.drsDrag : 1) * (1 - 0.35 * tow)) / P.mass + 0.12 + (off ? 4.5 * Math.min(1, sp / 8) : 0);

  // gearbox
  if (!c.manual) {
    if (rpmFor(c.gear, sp) > P.shiftUp && c.gear < 8) c.gear++;
    else if (c.gear > 1 && rpmFor(c.gear - 1, sp) < 11000) c.gear--;
  }
  const rpmRaw = rpmFor(c.gear, sp);
  c.rpm = Math.max(P.rpmIdle + thr * 1500 * (sp < 2 ? 1 : 0), Math.min(rpmRaw, P.rpmMax));
  const pf = rpmRaw >= P.rpmMax ? 0.03 : clamp(1 - Math.pow((rpmRaw - 10800) / 7500, 2), 0.25, 1);

  // reverse
  if (sp < 0.6 && brk > 0.6 && thr < 0.05) c.revT += dt; else c.revT = 0;
  if (c.revT > 0.4) c.rev = true;
  if (thr > 0.05) c.rev = false;

  // ERS
  const ers = inp.ers && c.bat > 0 && thr > 0.5 && !c.rev;
  c.ersOn = ers;
  let aDrive = 0, aBrake = 0;
  if (c.rev) { aDrive = v > -9 ? -5 * brk : 0; }
  else {
    const power = P.pICE * tm.pm * pf * thr + (ers ? P.pERS : 0);
    aDrive = Math.min(power / Math.max(sp, 12) / P.mass, 0.62 * amax);
    if (v < -0.2) { aDrive = thr * 8; }
    aBrake = brk * amax;
  }
  if (ers) c.bat -= P.pERS * dt;
  else c.bat += (Math.min(P.harvest, 0.5 * P.mass * aBrake * sp) + (sp > 20 ? P.trickle : 0)) * dt;
  c.bat = clamp(c.bat, 0, c.batMax);

  // steering + friction circle (braking first, cornering second, traction last)
  const dLim = sp > 1 ? Math.min(P.steerMax, 1.25 * P.L * amax / (v * v)) : P.steerMax;
  const delta = inp.steer * dLim; c.steer = inp.steer; c.delta = delta;
  const gb = P.g * Math.sin(bank) * cosr;
  let yaw, tireLat = 0, under = 0;
  if (sp < 4) yaw = v * Math.tan(inp.steer * P.steerMax) / P.L;
  else {
    const dem = v * v * Math.tan(delta) / P.L - gb;
    const latAvail = Math.sqrt(Math.max(amax * amax - aBrake * aBrake, 0.09 * amax * amax));
    tireLat = clamp(dem, -latAvail, latAvail);
    under = Math.abs(dem) / latAvail;
    yaw = (tireLat + gb) / v;
    if (!c.rev && v > 0) aDrive = Math.min(aDrive, Math.max(Math.sqrt(Math.max(0, amax * amax - tireLat * tireLat)), 0.3 * amax));
  }
  c.slip = under;
  const sgn = v >= 0 ? 1 : -1;
  let aLong = aDrive - sgn * (aBrake + aRes) - P.g * T.slope[i] * cosr;
  if (under > 1) aLong -= sgn * Math.min(5, (under - 1) * 4);
  let vn = v + aLong * dt;
  if (aDrive === 0 && ((v > 0 && vn < 0) || (v < 0 && vn > 0) || sp < 0.05)) vn = 0;
  c.ax = (vn - v) / dt; c.ay = tireLat + gb;
  v = c.v = vn;
  if (v > c.topV) c.topV = v;

  // tyre wear (FL, FR, RL, RR)
  const e = (Math.abs(tireLat) + (Math.abs(aDrive) + aBrake) * 0.6) / 40, wr = e * e * dt * 0.0011 * tm.wk * Math.max(1, under);
  const lf = tireLat > 0 ? 0.6 : 1.4, rt = 2 - lf, fr = 1 + aBrake / 60, rr = 1 + Math.abs(aDrive) / 25;
  w[0] = Math.min(1, w[0] + wr * lf * fr); w[1] = Math.min(1, w[1] + wr * rt * fr);
  w[2] = Math.min(1, w[2] + wr * lf * rr); w[3] = Math.min(1, w[3] + wr * rt * rr);

  c.h += yaw * dt;
  c.x += Math.sin(c.h) * v * dt; c.z += Math.cos(c.h) * v * dt;
  c.prevS = c.s;
  locate(T, c.x, c.z, c.idx, c);

  // walls
  const limL = T.halfW + T.runL - 1.1, limR = -(T.halfW + T.runR - 1.1), j = c.idx;
  if (c.d > limL || c.d < limR) {
    const over = c.d > limL ? c.d - limL : c.d - limR;
    c.x -= T.nx[j] * over; c.z -= T.nz[j] * over; c.d -= over;
    const r2 = wrapPi(c.h - T.th[j]);
    if (c.v > 0 && ((over > 0 && r2 > 0) || (over < 0 && r2 < 0))) { c.v *= 1 - 0.6 * Math.abs(Math.sin(r2)); c.h -= r2 * 0.7; }
    else if (c.v < 0) c.v *= 0.5;
  }
  c.y = T.y[j] - c.d * Math.tan(T.bank[j]);
}

// Lap + sector timing. t = race time in seconds. Returns 'lap' when a timed lap was completed.
export function updateLap(c, T, t) {
  const L = T.len, s = c.s, p = c.prevS; let ev = null;
  if (p > L * 0.75 && s < L * 0.25) {
    if (c.wrong) c.wrong = false;
    else if (c.lap === 0) { c.lap = 1; c.mask = 0; }
    else if (c.mask === 3) {
      const lt = t - c.lapStart;
      c.sec[2] = lt - c.sec[0] - c.sec[1];
      if (!c.bestSec[2] || c.sec[2] < c.bestSec[2]) c.bestSec[2] = c.sec[2];
      c.last = lt; if (!c.best || lt < c.best) c.best = lt;
      c.lap++; c.lapStart = t; c.mask = 0; ev = 'lap';
    }
  } else if (p < L * 0.25 && s > L * 0.75) c.wrong = true;
  if (c.lap >= 1 && !c.wrong) {
    if (c.mask === 0 && s > L / 3 && s < L / 2) { c.mask = 1; c.sec[0] = t - c.lapStart; if (!c.bestSec[0] || c.sec[0] < c.bestSec[0]) c.bestSec[0] = c.sec[0]; }
    else if (c.mask === 1 && s > L * 2 / 3 && s < L * 0.9) { c.mask = 3; c.sec[1] = t - c.lapStart - c.sec[0]; if (!c.bestSec[1] || c.sec[1] < c.bestSec[1]) c.bestSec[1] = c.sec[1]; }
  }
  return ev;
}

// Fastest speed the car can carry at every point of the lap (used by the AI drivers).
export function speedProfile(T) {
  const P = F1, N = T.N, v = new Float32Array(N), k = 0.5 * P.rho * P.ClA / P.mass, mu = P.mu * 0.9;
  for (let i = 0; i < N; i++) {
    const den = Math.abs(T.k[i]) - mu * k, gb = P.g * Math.abs(Math.sin(T.bank[i]));
    v[i] = den <= 1e-5 ? 110 : Math.min(110, Math.sqrt((mu * P.g + gb) / den));
  }
  for (let n = 2 * N; n >= 0; n--) {
    const i = n % N, j = (i + 1) % N, vj = v[j];
    const a = 0.72 * mu * (P.g + k * vj * vj) + 0.5 * P.rho * P.CdA * vj * vj / P.mass;
    v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * a * T.ds));
  }
  return v;
}

const bi = { thr: 0, brk: 0, steer: 0, ers: false };
export function botInput(c, T, prof, cars, dt) {
  const N = T.N, sp = Math.abs(c.v), fx = Math.sin(c.h), fz = Math.cos(c.h);
  // pick a side when catching someone
  let tgt = c.botTgt;
  for (const o of cars) {
    if (o === c) continue;
    const dx = o.x - c.x, dz = o.z - c.z, a = dx * fx + dz * fz;
    if (a > 2 && a < 28 + Math.max(0, c.v - o.v) * 2.5 && Math.abs(o.d - c.d) < 2.4 && o.v < c.v + 3) tgt = o.d > 0 ? o.d - 3.4 : o.d + 3.4;
  }
  tgt = clamp(tgt, -T.halfW + 1.6, T.halfW - 1.6);
  c.botOff += clamp(tgt - c.botOff, -4.5 * dt, 4.5 * dt);
  const ld = 9 + sp * 0.22, j = (c.idx + Math.round(ld / T.ds)) % N;
  const px = T.x[j] + T.nx[j] * c.botOff - c.x, pz = T.z[j] + T.nz[j] * c.botOff - c.z;
  const alpha = wrapPi(Math.atan2(px, pz) - c.h), dist = Math.hypot(px, pz) || 1;
  const want = Math.atan(2 * F1.L * Math.sin(alpha) / dist);
  bi.steer = clamp(want / steerLimit(c, T), -1, 1);
  const skill = c.fin ? 0.5 : c.skill;
  const vt = prof[(c.idx + 2 + Math.round(sp * 0.08 / T.ds)) % N] * skill;
  if (sp > vt + 0.5) { bi.thr = 0; bi.brk = clamp((sp - vt) / 5, 0.15, 1); }
  else { bi.thr = clamp((vt - sp) / 2, 0.2, 1); bi.brk = 0; }
  if (c.off && sp > 25) { bi.thr = 0; }
  bi.ers = !c.fin && c.bat > c.batMax * 0.25 && Math.abs(T.k[c.idx]) < 0.002 && bi.thr > 0.9;
  if (c.drsOK && bi.brk === 0) c.drs = true;
  return bi;
}
