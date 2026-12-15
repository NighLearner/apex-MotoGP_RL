// A real driver's lap as a ghost on our circuit, 1:1 in time: node tools/physics/real/ghost.mjs <lap.json> <circuit> <out.json>
// <lap.json> comes from openf1.py (the car's own speed about 3.7 times a second and its position on F1's map). F1's map is
// fitted onto ours (turn, shift, size, mirror; nearest-point fit), each real position is put on our track as distance
// along it and distance from its middle, and the ghost is written 20 times a second in the game's ghost format. Along the
// track the ghost goes where the real positions put it at each moment, moving between them as the real speed says (its
// lap time is the real one to the millisecond); across the track it follows the real positions, smoothed.
import fs from 'node:fs';
import { buildTrack, fitRunoff, locate, wrapPi } from '../../../src/track.js';
const [, , lapFile, id, out] = process.argv;
const L = JSON.parse(fs.readFileSync(lapFile, 'utf8')), c = JSON.parse(fs.readFileSync(new URL(`../../../public/circuits/${id}.json`, import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), 11);
const P = L.pos.map(([t, x, y]) => [t, x / 10, y / 10]);
// fit F1's map onto ours
const C = []; for (let i = 0; i < T.N; i++) C.push([T.x[i], T.z[i]]);
const near = (x, z) => { let b = 1e18, bi = 0; for (let i = 0; i < C.length; i += 1) { const dx = x - C[i][0], dz = z - C[i][1], d = dx * dx + dz * dz; if (d < b) { b = d; bi = i; } } return [bi, Math.sqrt(b)]; };
const cen = a => [a.reduce((s, p) => s + p[0], 0) / a.length, a.reduce((s, p) => s + p[1], 0) / a.length];
const cC = cen(C), cP = cen(P.map(p => [p[1], p[2]]));
const apply = (f, x, y) => { const X = (f.m ? -x : x), c = Math.cos(f.a), s = Math.sin(f.a); return [f.k * (c * X - s * y) + f.tx, f.k * (s * X + c * y) + f.tz]; };
const score = f => { let e = 0; for (const p of P) e += near(...apply(f, p[1], p[2]))[1]; return e / P.length; };
let best = null;
for (const m of [0, 1]) for (let deg = 0; deg < 360; deg += 3) {
  const a = deg * Math.PI / 180, f = { m, a, k: 1, tx: 0, tz: 0 }; const q = apply(f, cP[0], cP[1]); f.tx = cC[0] - q[0]; f.tz = cC[1] - q[1];
  const e = score(f); if (!best || e < best.e) best = { ...f, e };
}
// refine: nearest-point pairs, then the best turn/size/shift for them (Umeyama), repeated
let f = best;
for (let it = 0; it < 40; it++) {
  const A = [], B = []; for (const p of P) { const x = f.m ? -p[1] : p[1]; A.push([x, p[2]]); B.push(C[near(...apply(f, p[1], p[2]))[0]]); }
  const ca = cen(A), cb = cen(B); let sxx = 0, sxy = 0, va = 0;
  for (let i = 0; i < A.length; i++) { const ax = A[i][0] - ca[0], ay = A[i][1] - ca[1], bx = B[i][0] - cb[0], by = B[i][1] - cb[1]; sxx += ax * bx + ay * by; sxy += ax * by - ay * bx; va += ax * ax + ay * ay; }
  const a = Math.atan2(sxy, sxx), k = Math.hypot(sxx, sxy) / va, c2 = Math.cos(a), s2 = Math.sin(a);
  f = { m: f.m, a, k, tx: cb[0] - k * (c2 * ca[0] - s2 * ca[1]), tz: cb[1] - k * (s2 * ca[0] + c2 * ca[1]) };
}
const fitErr = score(f);
console.log(`map fit: mirror ${f.m}, turn ${(f.a * 180 / Math.PI).toFixed(1)} deg, size x${f.k.toFixed(4)}, mean distance from our track's middle ${fitErr.toFixed(2)} m`);
// real positions on our track
const loc = {}; let hint = -1; const pts = [];
for (const p of P) { const [x, z] = apply(f, p[1], p[2]); locate(T, x, z, hint, loc); hint = loc.idx; pts.push({ t: p[0], s: loc.s, d: loc.d }); }
// distance along the track: the real speed added up over time (smooth, but it drifts tens of metres over a lap), nudged
// onto where the real positions say the car was (right on average, but each one jumps a few metres): the gap between
// the two is smoothed over about a second and a half either side and added back
const s0 = pts[0].s; let prev = s0, lap = 0; const sp = pts.map(p => { if (p.s - prev < -T.len / 2) lap += T.len; prev = p.s; return { t: p.t, s: p.s + lap }; });
const vAt = t => { let i = L.t.findIndex(x => x >= t); if (i < 0) i = L.t.length - 1; if (i === 0) return L.v[0] / 3.6; const a = i - 1, w = (t - L.t[a]) / (L.t[i] - L.t[a] || 1); return (L.v[a] + (L.v[i] - L.v[a]) * w) / 3.6; };
const H = 0.01, run = [0]; for (let t = H; t <= L.lap + 2; t += H) run.push(run.at(-1) + vAt(t - H / 2) * H);
const sInt = t => { const u = Math.max(0, t / H), i = Math.min(run.length - 2, Math.floor(u)); return s0 + run[i] + (run[i + 1] - run[i]) * (u - i); };
const gap = sp.map(p => ({ t: p.t, g: p.s - sInt(p.t) }));
const gAt = t => { let w = 0, x = 0; for (const q of gap) { const k2 = Math.exp(-((q.t - t) ** 2) / (2 * 1.5 * 1.5)); w += k2; x += k2 * q.g; } return x / w; };
const sAt = t => sInt(t) + gAt(t);
const D = sAt(L.lap) - s0;
// across the track: real offsets, smoothed over a third of a second either side
const dRaw = t => { let i = pts.findIndex(p => p.t >= t); if (i < 0) return pts.at(-1).d; if (i === 0) return pts[0].d; const a = pts[i - 1], b = pts[i]; return a.d + (b.d - a.d) * (t - a.t) / (b.t - a.t || 1); };
const dAt = t => { let s = 0, n = 0; for (let q = -0.33; q <= 0.33; q += 0.066) { s += dRaw(Math.min(L.lap, Math.max(0, t + q))); n++; } return s / n; };
const HZ = 20, fr = [], at = s => { const u = ((s % T.len) + T.len) % T.len / T.ds, i = Math.floor(u) % T.N, j = (i + 1) % T.N, w = u - Math.floor(u); return { i, j, w }; };
const world = (s, d) => { const { i, j, w } = at(s), m = (a) => a[i] + (a[j] - a[i]) * w; return [m(T.x) + m(T.nx) * d, m(T.y), m(T.z) + m(T.nz) * d]; };
const CAR_Y = +(process.env.CAR_Y || 0);
// our lap is timed from our start line, which can sit away from F1's timing line: the ghost's clock starts where the real
// car crossed our line near the end of its lap, and runs on round the lap (a flying lap joins itself)
let tc = L.lap; for (let t = L.lap; t > L.lap - 5; t -= 0.002) if (sAt(t) <= T.len) { tc = t; break; }
const realT = g => (tc + g) % L.lap;
for (let n = 0; n <= Math.floor(L.lap * HZ); n++) {
  const t = realT(n / HZ), s = sAt(t), d = dAt(t), p = world(s, d), q = world(s + 2, dAt(Math.min(L.lap, t + 0.03)));
  fr.push(Math.round(p[0] * 100), Math.round((p[1] + CAR_Y) * 100), Math.round(p[2] * 100), Math.round(Math.atan2(q[0] - p[0], q[2] - p[2]) * 1000), 0, 0);
}
const startS = ((s0 % T.len) + T.len) % T.len;
fs.writeFileSync(out, JSON.stringify({ t: L.lap, f: fr, who: L.driver, team: L.team, source: 'OpenF1 (api.openf1.org): car speed and position from F1 timing', startS: +startS.toFixed(1), fit: +fitErr.toFixed(2) }));
console.log(`ghost clock starts ${(L.lap - tc).toFixed(3)} s before the end of the real lap (where the real car crosses our start line)`);
console.log(`ghost: ${L.driver}, ${L.lap} s, ${fr.length / 6} frames; real lap starts ${startS.toFixed(0)} m round our lap (0 = our start line); real distance by position ${D.toFixed(0)} m, ours ${T.len.toFixed(0)} m`);
console.log('how far the real positions sit from our track middle (m): ' + [0.5, 0.9, 1].map(q => { const a = pts.map(p => Math.abs(p.d)).sort((x, y) => x - y); return q * 100 + '% ' + a[Math.floor((a.length - 1) * q)].toFixed(1); }).join(', ') + ' (our road is ' + (c.width || 12) + ' m wide)');
