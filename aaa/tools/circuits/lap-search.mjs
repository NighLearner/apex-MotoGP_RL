// A search for the quickest lap the car can do on a circuit, by trying: many thousands of laps on the game's physics,
// each a little different from the best so far, keeping whatever is quicker. It is not tied to the racing line: the
// path may go anywhere on the road and up to OUT metres past its edge, so the car may have one, two or three wheels
// off the road. The rule is the game's own for a player's lap: never all four wheels off, no barrier, no spin.
//   node tools/circuits/lap-search.mjs [circuit=monza]
//   MINUTES=20: how long to search. WORKERS=6: laps driven at the same time. RESUME=1: carry on from the last result.
//   TAG=name: keep this run's result in a file of its own. SNAP=<folder>: save the best so far at stages. TRACE=<file>: write where the car goes on a saved plan (for films).
//   EXPORT=1: no search: write the saved result as the circuit's Pro plan (public/circuits/pro/<circuit>.json).
//   FULL=0: the driver that lifts in fast bends, as the plans made before 7 Dec 2026 afternoon were searched (default: full throttle there).
//   OUT=1.3: metres past the road's edge the path may go. HELP='{"fuel":10}': search for a helped car (default: the plain car).
// The best so far is written to tools/circuits/cache/search-<circuit>.json every time it improves.
//
// What is searched: d = where the path is across the road at every 2 m of the lap, and sc = how much of the grip the car
// is taken to have at each of them (the speeds come from the path's bends and sc, braking worked backwards, as in
// practice.mjs). The Pro driver's hands follow the path at those speeds. One try = the best so far with a few smooth
// bumps added, far apart round the lap: the path moved sideways over a stretch, or the speeds raised or lowered over
// one. Each bump is judged on the time over its own part of the lap, so one lap tests several. The bumps that gained
// are put together and driven again, at full pace and a little under it; only if that lap is quicker and within the
// rule at both paces does it become the best.
import fs from 'node:fs';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HARBOR, buildTrack, fitRunoff, wrapPi } from '../../src/track.js';
import { loadTorcs, PRO_GRIP } from '../../src/torcsCar.js';
import { proLine, lineSum } from '../../src/pro.js';

const E = process.env, G = 9.81, OUT = +(E.OUT || 1.3), RUNOFF = { monaco: 1.8 }, HELP = E.HELP ? JSON.parse(E.HELP) : null;
const FULL = E.FULL !== '0', id = process.argv[2] || 'monza', clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(3).padStart(6, '0');

// the circuit, one car on it, and a lap driven by a path and a scale
async function makeEnv() {
  const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
  const c = id === 'harbor' ? null : JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8')); // harbor: the test circuit built into the game
  const T = fitRunoff(buildTrack(c ? { name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours } : HARBOR), RUNOFF[id] || 11), N = T.N, ds = T.ds, lim = T.halfW + OUT;
  const tc = await loadTorcs(T, 11, xml), car = tc.car, H = tc.H; tc.works(HELP);
  const MU = PRO_GRIP.mu * (HELP && HELP.grip || 1), KD = PRO_GRIP.kDown * (HELP && HELP.fuel !== undefined ? 700 / (600 + HELP.fuel) : 1), VMAX = 120;
  const px = new Float32Array(N), pz = new Float32Array(N), raw = new Float32Array(N), kap = new Float32Array(N), v = new Float32Array(N);
  // the path, how sharply it bends (as raceline.js works it out) and the speed at every point
  function plan(d, sc) {
    for (let i = 0; i < N; i++) { px[i] = T.x[i] + T.nx[i] * d[i]; pz[i] = T.z[i] + T.nz[i] * d[i]; }
    for (let i = 0; i < N; i++) {
      const a = (i - 3 + N) % N, b = (i + 3) % N, ax = px[i] - px[a], az = pz[i] - pz[a], bx = px[b] - px[i], bz = pz[b] - pz[i];
      raw[i] = 2 * Math.abs(ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(px[b] - px[a], pz[b] - pz[a]) || 1);
    }
    for (let i = 0; i < N; i++) { let s = 0; for (let j = -2; j <= 2; j++) s += raw[(i + j + N) % N]; kap[i] = s / 5; }
    for (let i = 0; i < N; i++) { const den = kap[i] - MU * KD; v[i] = Math.min(VMAX, (den <= 1e-5 ? VMAX : Math.sqrt(MU * G / den)) * sc[i]); }
    for (let q = 2 * N; q >= 0; q--) { const i = q % N, j = (i + 1) % N, vn = v[j], tot = MU * sc[j] * sc[j] * (G + KD * vn * vn), lat = Math.min(tot, vn * vn * kap[j]); v[i] = Math.min(v[i], Math.sqrt(vn * vn + 2 * Math.sqrt(Math.max(0, tot * tot - lat * lat)) * ds)); }
  }
  // The Pro driver's hands (torcsCar.js, proHands) with nobody else on the road. They keep driving with wheels off the
  // road, which the game's driver does not yet do (it gives up the plan with two wheels on the grass).
  function hands(d, out, pace) {
    const sp = Math.max(car.vx, 0), j = (car.idx + Math.round((7 + sp * 0.25) / ds)) % N, ax = px[j] - car.x, az = pz[j] - car.z, lock = tc.sim.simu.steer.steerLock, wb = tc.sim.simu.wheel[0].staticPos.x - tc.sim.simu.wheel[2].staticPos.x;
    const alpha = wrapPi(Math.atan2(ax, az) - car.h), dist = Math.hypot(ax, az) || 1, err = d[car.idx] - car.d;
    out.wheel = clamp((Math.atan(2 * wb * Math.sin(alpha) / dist) + Math.atan(0.9 * err / (sp + 8)) * 0.6) / lock, -1, 1);
    const i = (car.idx + 2 + Math.round(sp * 0.06 / ds)) % N, vn = v[(i + 1) % N] * pace, vt = v[i] * pace, grip = MU * (G + KD * sp * sp), slowing = (vt * vt - vn * vn) / (2 * ds);
    const cornering = Math.min(1, kap[car.idx] * sp * sp / grip); let top = Math.max(0.12, Math.sqrt(1 - cornering * cornering));
    if (FULL) top = Math.max(0.12, Math.min(1, top / Math.min(1, PRO_GRIP.push / (Math.max(sp, 1) * grip)))); // full throttle through fast bends (see proHands)
    const slide = sp > 4 ? Math.atan2(car.vy, sp) : 0;
    if (Math.abs(slide) > 0.06) { top = Math.min(top, 0.25); out.wheel = clamp(out.wheel + slide * 1.2 / lock, -1, 1); }
    const want = clamp(slowing / grip, 0, 1) + (sp - vt) / 2.5;
    out.accelAxis = 0; out.brakeAxis = 0;
    if ((slowing > 1.5 && want > 0.03) || sp > vt + 0.8) { if (car.vx > 2.5) out.brakeAxis = clamp(want, 0.05, 1); } else out.accelAxis = clamp((vt - sp) / 2, Math.min(0.15, top), top);
  }
  // Drives from before the line through `laps` timed laps. Gives the time of each, the time at which the car first came to
  // every point of the first lap (tAt), where it broke the rule (bad: all four wheels off, or a barrier), where it was lost
  // (spun or stopped; -1 if not), the seconds it had 1, 2 and 3 wheels off, and with detail: how each point went (lvl:
  // 1 = room to spare, 2 = fine, 3 = off its path or sliding, 4 = a wheel off or a barrier), for the practice at the start.
  function lap(d, sc, pace = 1, laps = 1, detail = false, trace = null) { // trace: an array that is given the car's place 62.5 times a second from the start of the first timed lap [x, z, heading, speed]
    plan(d, sc);
    const run = Math.min(1500, 0.3 * T.len), out = {}, tAt = new Float32Array(N).fill(-1), bad = [], wheels = [0, 0, 0, 0, 0], times = [], lvl = detail ? new Uint8Array(N) : null;
    tc.place(T.len - run, d[Math.round((T.len - run) / ds) % N]);
    let t = 0, start = -1, top = 0;
    for (let n = 0; n < (laps + 1) * 300 / H; n++) {
      hands(d, out, pace); tc.step(out); t += H;
      if (!Number.isFinite(car.x + car.vx) || (t > 6 && (Math.abs(wrapPi(car.h - T.th[car.idx])) > 1.3 || car.vx < 3))) return { times, tAt, bad, lost: car.idx, wheels, lvl, top };
      if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (start >= 0) { times.push(t - start); if (times.length === laps) return { times, tAt, bad, lost: -1, wheels, lvl, top }; } start = t; }
      if (start < 0) continue;
      const k = car.idx; if (!times.length && tAt[k] < 0) tAt[k] = t - start;
      if (trace && n % 8 === 0) trace.push([+car.x.toFixed(2), +car.z.toFixed(2), +car.h.toFixed(4), +car.vx.toFixed(1), +car.s.toFixed(1)]);
      if (car.grassWheels === 4 || car.hit > 0.2) { if (bad[bad.length - 1] !== k) bad.push(k); }
      wheels[car.grassWheels] += H; if (car.vx > top) top = car.vx;
      if (lvl) { const e = Math.abs(car.d - d[k]), fast = car.vx > 20, sl = Math.abs(Math.atan2(car.vy, Math.max(car.vx, 3)));
        lvl[k] = Math.max(lvl[k], car.hit > 0.2 || car.grassWheels >= 1 ? 4 : fast && (e > 1.6 || sl > 0.1) ? 3 : e < 0.5 && sl < 0.035 ? 1 : 2); }
    }
    return { times, tAt, bad, lost: car.idx, wheels, lvl, top };
  }
  return { T, N, ds, lim, lap, speeds: (d, sc) => { plan(d, sc); return v; } };
}

const env = await makeEnv(), { T, N, ds, lim } = env;
if (E.ROLE === 'worker') { process.on('message', m => process.send(env.lap(m.d, m.sc, m.pace, m.laps || 1))); await new Promise(() => {}); }

// TRACE=<a saved result or snapshot>: no search. Drives that plan for one lap (and 4 s more) and writes where the car was,
// 62.5 times a second, to <that file>.trace.json: for films (tools/film/search3d.mjs).
if (E.TRACE) {
  const f = JSON.parse(fs.readFileSync(E.TRACE, 'utf8')), trace = [], r = env.lap(Float32Array.from(f.d), Float32Array.from(f.sc), 1, 2, false, trace), n = Math.round((r.times[0] + 4) * 62.5);
  fs.writeFileSync(E.TRACE.replace(/\.json$/, '') + '.trace.json', JSON.stringify({ id, lap: +r.times[0].toFixed(3), tries: f.tries || 0, hz: 62.5, poses: trace.slice(0, n) }));
  console.log(`${E.TRACE}: lap ${fmt(r.times[0])}, ${Math.min(n, trace.length)} places written`); process.exit(0);
}

// EXPORT=1: no search. The saved result becomes the circuit's plan for the top level of opponents (src/pro.js):
// public/circuits/pro/<circuit>.json, with the path, its speeds and the lap it does (the slowest of three in a row).
if (E.EXPORT) {
  const f = JSON.parse(fs.readFileSync(new URL('./cache/search-' + id + (HELP ? '-helped' : '') + '.json', import.meta.url), 'utf8')); if (f.n !== N) throw new Error('the saved result is for another shape of this circuit');
  const d = Float32Array.from(f.d), sc = Float32Array.from(f.sc), r = env.lap(d, sc, 1, 3), slow = env.lap(d, sc, 0.97, 2);
  if (r.lost >= 0 || r.bad.length || r.times.length < 3 || slow.lost >= 0 || slow.bad.length) throw new Error('the saved lap does not hold for three laps in a row, or a little slower: not written');
  const out = { id, n: N, sum: lineSum(proLine(T)), lap: +Math.max(...r.times).toFixed(2), q: 100, full: FULL ? 1 : undefined, v: Array.from(env.speeds(d, sc), x => Math.round(x * 100)), d: Array.from(d, x => Math.round(x * 1000)) }; if (HELP) out.help = HELP;
  fs.writeFileSync(new URL('../../public/circuits/pro/' + id + '.json', import.meta.url), JSON.stringify(out));
  console.log(`${id}: the searched lap is now the Pro plan (${HELP ? 'help ' + JSON.stringify(HELP) : 'the plain car'}). Three laps in a row: ${r.times.map(fmt).join(', ')}; at 97% pace ${slow.times.map(fmt).join(', ')}. Wheels off per lap: one ${(r.wheels[1] / 3).toFixed(1)} s, two ${(r.wheels[2] / 3).toFixed(1)} s, three ${(r.wheels[3] / 3).toFixed(1)} s.`);
  process.exit(0);
}

// ── the search ──
const MINUTES = +(E.MINUTES || 20), W = +(E.WORKERS || 6), t0 = Date.now(), left = () => MINUTES * 60 - (Date.now() - t0) / 1000;
const FILE = new URL('./cache/search-' + id + (HELP ? '-helped' : '') + (E.TAG ? '-' + E.TAG : '') + '.json', import.meta.url); // TAG=name: a result file of its own, so a trial does not replace the circuit's saved result
const SNAP = E.SNAP || ''; if (SNAP) fs.mkdirSync(SNAP, { recursive: true }); let nextSnap = 300; // SNAP=<folder>: the best so far is also saved there at stages of the search (300 tries, then every three times as many), for films
const snap = (b, tries) => { if (SNAP) fs.writeFileSync(SNAP + '/snap-' + String(tries).padStart(6, '0') + '.json', JSON.stringify({ id, n: N, tries, lap: +b.r.times[0].toFixed(3), d: Array.from(b.d, x => +x.toFixed(3)), sc: Array.from(b.sc, x => +x.toFixed(4)) })); }; fs.mkdirSync(new URL('./cache/', import.meta.url), { recursive: true });
const ok = r => r.lost < 0 && r.times.length > 0 && !r.bad.length, say = m => console.log(`[${String(Math.floor((Date.now() - t0) / 60000)).padStart(2)}:${String(Math.floor((Date.now() - t0) / 1000) % 60).padStart(2, '0')}] ${m}`);
const save = (b, extra = {}) => fs.writeFileSync(FILE, JSON.stringify({ id, n: N, help: HELP, out: OUT, lap: +b.r.times[0].toFixed(3), ...extra, d: Array.from(b.d, x => +x.toFixed(3)), sc: Array.from(b.sc, x => +x.toFixed(4)) }));

let best = null, start = 0;
if (E.RESUME && fs.existsSync(FILE)) {
  const f = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (f.n !== N) throw new Error('the saved result is for another shape of this circuit');
  best = { d: Float32Array.from(f.d), sc: Float32Array.from(f.sc) }; best.r = env.lap(best.d, best.sc); start = best.r.times[0]; say(`carrying on from the saved result: ${fmt(start)}`);
} else {
  // Practice first, as practice.mjs does it, on the Pro driver's own line: slow the plan before every place of trouble,
  // raise it where there was room. This is where the search starts from, and the lap to compare its result with.
  const d = Float32Array.from(proLine(T).d), sc = new Float32Array(N).fill(0.9), LAPS = 50;
  for (let n = 0; n < LAPS; n++) {
    const r = env.lap(d, sc, 1, 1, true), clean = ok(r) && !r.lvl.some(x => x >= 3);
    if (clean && (!best || r.times[0] < best.r.times[0])) best = { d, sc: Float32Array.from(sc), r };
    if (r.lost >= 0) { for (let q = 0; q < 160; q++) sc[(r.lost - q + N) % N] *= 0.94; continue; }
    const down = new Uint8Array(N); for (let i = 0; i < N; i++) if (r.lvl[i] >= 3) for (let q = 0; q < 90; q++) down[(i - q + N) % N] = 1;
    const up = 1 + (n < LAPS * 0.6 ? 0.012 : 0.006);
    for (let i = 0; i < N; i++) { if (down[i]) sc[i] *= 0.975; else if (r.lvl[i] === 1 && !down[(i + 45) % N]) sc[i] = Math.min(1.2, sc[i] * up); }
    for (let pass = 0; pass < 2; pass++) { const s2 = Float32Array.from(sc); for (let i = 0; i < N; i++) sc[i] = (s2[(i - 1 + N) % N] + 2 * s2[i] + s2[(i + 1) % N]) / 4; }
  }
  if (!best) throw new Error('practice found no lap without trouble');
  start = best.r.times[0]; say(`practice on the Pro line, ${LAPS} laps: ${fmt(start)} (${HELP ? 'help ' + JSON.stringify(HELP) : 'the plain car'}, a full tank). The search starts from this lap`); save(best, { from: +start.toFixed(3) });
}

const workers = Array.from({ length: W }, () => fork(fileURLToPath(import.meta.url), [id], { env: { ...E, ROLE: 'worker' }, serialization: 'advanced' }));
const ask = (w, job) => new Promise(res => { w.once('message', res); w.send(job); });
process.on('exit', () => workers.forEach(w => w.kill()));

const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()), pick = a => a[Math.floor(Math.random() * a.length)];
const SEP = 700, LEAD = 250, K = Math.max(2, Math.floor(T.len / SEP)), ix = m => ((Math.round(m / ds) % N) + N) % N;
// a few bumps, far apart round the lap, in the order the car meets them
function draw() {
  const phase = Math.random() * T.len, out = [];
  for (let k = 0; k < K; k++) {
    const c = phase + (k + (Math.random() - 0.5) * 0.4) * T.len / K, kind = Math.random(), b = { c: ix(c), a: 0, f: 1, w: 0 };
    if (kind < 0.55 || kind > 0.9) { b.w = pick([30, 60, 100, 160]); b.a = gauss() * pick([0.12, 0.3, 0.7]); }
    if (kind >= 0.55) { b.w = b.w || pick([40, 80, 150]); b.f = 1 + gauss() * pick([0.006, 0.015, 0.03]); }
    b.from = ix(c - b.w - LEAD); out.push(b);
  }
  return out.sort((p, q) => p.from - q.from);
}
function apply(b, d, sc) {
  const n = Math.round(b.w / ds);
  for (let q = -n; q <= n; q++) { const i = ((b.c + q) % N + N) % N, g = Math.cos(Math.PI / 2 * q / n) ** 2; d[i] = clamp(d[i] + b.a * g, -lim, lim); sc[i] = clamp(sc[i] * (1 + (b.f - 1) * g), 0.5, 1.7); }
}
const withBumps = bumps => { const d = Float32Array.from(best.d), sc = Float32Array.from(best.sc); for (const b of bumps) apply(b, d, sc); return { d, sc }; };
// the time over one part of a lap, from point a to point e (e before a: across the line), or -1 if the car was not at both
const span = (r, a, e) => { const ta = r.tAt[a], te = r.tAt[e]; if (ta < 0 || te < 0) return -1; if (e > a) return te - ta; return r.times.length ? r.times[0] - ta + te : -1; };
const inSpan = (i, a, e) => e > a ? i >= a && i < e : i >= a || i < e;
const fill = r => { if (r.tAt.some(x => x >= 0)) { if (r.tAt[0] < 0) r.tAt[0] = 0; for (let i = 1; i < N; i++) if (r.tAt[i] < 0 && r.tAt[i - 1] >= 0 && (r.lost < 0 || i < r.lost)) r.tAt[i] = r.tAt[i - 1]; } return r; }; // a point the car's place skipped over takes the time of the one before
const apart = (p, q) => { const g = Math.abs(p.c - q.c) * ds, far = Math.min(g, T.len - g); return far > p.w + q.w + LEAD; };

fill(best.r); snap(best, 0);
let gen = 0, tried = 0, kept = 0, lastSay = Date.now();
while (left() > 0) {
  gen++;
  const jobs = workers.map(() => { const bumps = draw(); return { bumps, ...withBumps(bumps) }; });
  const res = await Promise.all(jobs.map((j, k) => ask(workers[k], { d: j.d, sc: j.sc, pace: 1 })));
  const won = [];
  jobs.forEach((j, k) => { const r = fill(res[k]); j.bumps.forEach((b, q) => {
    tried++; const a = b.from, e = j.bumps[(q + 1) % K].from, now = span(r, a, e), was = span(best.r, a, e);
    if (now < 0 || was < 0 || r.bad.some(i => inSpan(i, a, e)) || (r.lost >= 0 && inSpan(r.lost, a, e))) return;
    if (was - now > 0.004) won.push({ b, gain: was - now });
  }); });
  if (won.length) {
    won.sort((p, q) => q.gain - p.gain); const take = []; for (const x of won) if (take.every(y => apart(x.b, y.b))) take.push(x);
    // driven again together: all of them, the better half, and the best alone, each at full pace and a little under it
    const sets = [...new Set([take.length, Math.ceil(take.length / 2), 1])].map(n => take.slice(0, n).map(x => x.b)).slice(0, Math.floor(W / 2)), cands = sets.map(withBumps);
    const runs = await Promise.all(cands.flatMap((c, k) => [ask(workers[2 * k], { d: c.d, sc: c.sc, pace: 1 }), ask(workers[2 * k + 1], { d: c.d, sc: c.sc, pace: 0.985 })]));
    let pickK = -1; for (let k = 0; k < cands.length; k++) { const r1 = runs[2 * k], r2 = runs[2 * k + 1]; if (ok(r1) && ok(r2) && r1.times[0] < best.r.times[0] - 0.002 && (pickK < 0 || r1.times[0] < runs[2 * pickK].times[0])) pickK = k; }
    if (pickK >= 0) { best = { ...cands[pickK], r: fill(runs[2 * pickK]) }; kept += sets[pickK].length; save(best, { from: +start.toFixed(3) }); say(`${fmt(best.r.times[0])}  (${(start - best.r.times[0]).toFixed(3)} s under the start; ${sets[pickK].length} bumps kept of ${won.length} that gained; try ${tried})`); lastSay = Date.now(); if (tried >= nextSnap) { snap(best, tried); nextSnap *= 3; } }
  }
  if (Date.now() - lastSay > 60000) { say(`still ${fmt(best.r.times[0])} after ${tried} tries, ${kept} kept`); lastSay = Date.now(); }
}

snap(best, tried);
// the result, driven for three laps in a row from one start
const fin = env.lap(best.d, best.sc, 1, 3), w = best.r.wheels, past = Math.max(...Array.from(best.d, (x, i) => Math.abs(x) - T.halfW));
save(best, { from: +start.toFixed(3), three: fin.times.map(x => +x.toFixed(3)), top: +(fin.top * 3.6).toFixed(0) });
say(`done: ${tried} tries, ${kept} bumps kept. Best lap ${fmt(best.r.times[0])}, ${(start - best.r.times[0]).toFixed(3)} s under where it started (${fmt(start)}).`);
say(`three laps in a row from one start: ${fin.times.map(fmt).join(', ')}${ok(fin) && fin.times.length === 3 ? '' : '  (NOT within the rule: ' + JSON.stringify({ lost: fin.lost, bad: fin.bad.length }) + ')'}. Top speed ${(fin.top * 3.6).toFixed(0)} km/h.`);
say(`on the best lap: ${w[1].toFixed(1)} s with one wheel off the road, ${w[2].toFixed(1)} s with two, ${w[3].toFixed(1)} s with three, never four. The path goes at most ${past.toFixed(2)} m past the road's edge.`);
process.exit(0);
