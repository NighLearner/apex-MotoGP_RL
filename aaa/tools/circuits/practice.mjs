// Practice for the top level of opponents ("Pro", src/pro.js): laps a circuit on the game's physics until it knows how
// fast every part of it can be driven, and writes that plan to public/circuits/pro/<id>.json.
//   node tools/circuits/practice.mjs [id ...]        (default: every circuit in public/circuits/index.json)
//   LAPS=70: laps of practice. DRY=1: write nothing.
//
// How: the plan starts as nine tenths of what the car's grip allows on paper. After each lap it is slowed a little over
// the 180 m before every place the car got into trouble (ran more than 1.6 m off its line, slid, put a wheel off the
// road, touched a barrier) and raised a little wherever the car was on its line with nothing sliding. A spin slows the
// plan more and the car starts again from before the line. The quickest lap with no trouble is kept. That lap is one
// step from a mistake, so the plan is then made safe to race on: see below.
import fs from 'node:fs';
import { buildTrack, fitRunoff, wrapPi } from '../../src/track.js';
import { loadTorcs, PRO_GRIP } from '../../src/torcsCar.js';
import { proLine, lineSum } from '../../src/pro.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const all = JSON.parse(fs.readFileSync(new URL('../../public/circuits/index.json', import.meta.url), 'utf8')).circuits.map(c => c.id);
const ids = process.argv.slice(2).length ? process.argv.slice(2) : all, LAPS = +(process.env.LAPS || 70), RUNOFF = { monaco: 1.8 };
const E = process.env, MU = PRO_GRIP.mu, KD = PRO_GRIP.kDown, G = 9.81, VMAX = 88, TOL = +(E.TOL || 1.6), SLIDE = +(E.SLIDE || 0.1), DOWN = +(E.DOWN || 0.975), UP = +(E.UP || 0.012), WIN = +(E.WIN || 0), ROOM = +(E.ROOM || 0.5);
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
fs.mkdirSync(new URL('../../public/circuits/pro/', import.meta.url), { recursive: true });

for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8')), w0 = Date.now();
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), RUNOFF[id] || 11), line = proLine(T), N = T.N, kap = line.kap;
  const tc = await loadTorcs(T, 11, xml), car = tc.car, v = new Float32Array(N), scale = new Float32Array(N).fill(0.9), lane = { off: 0, cap: Infinity, pro: true };
  // the plan from the scale: the speed each bend allows, then backwards so that every point can be reached under braking,
  // with the braking sharing the tyres' grip with the cornering
  const build = (sc, into = v) => {
    for (let i = 0; i < N; i++) { const den = kap[i] - MU * KD; into[i] = Math.min(VMAX, (den <= 1e-5 ? VMAX : Math.sqrt(MU * G / den)) * sc[i]); }
    for (let q = 2 * N; q >= 0; q--) { const i = q % N, j = (i + 1) % N, vn = into[j], tot = MU * sc[j] * sc[j] * (G + KD * vn * vn), lat = Math.min(tot, vn * vn * kap[j]); into[i] = Math.min(into[i], Math.sqrt(vn * vn + 2 * Math.sqrt(Math.max(0, tot * tot - lat * lat)) * T.ds)); }
    return into;
  };
  const restart = () => { tc.place(T.len - 500, line.d[Math.round((T.len - 500) / T.ds) % N]); fill(); };
  const troubleAt = () => { const e = Math.abs(car.d - line.d[car.idx]), fast = car.vx > 20, sl = Math.abs(Math.atan2(car.vy, Math.max(car.vx, 3)));
    return car.hit > 0.2 ? 3 : car.grassWheels >= 1 ? 3 : fast && e > TOL ? 2 : fast && sl > SLIDE ? 2 : e < ROOM && sl < 0.035 ? 0 : 1; }; // 0 = room to spare, 1 = fine, 2 or 3 = trouble
  const lost = () => Math.abs(wrapPi(car.h - T.th[car.idx])) > 1.3 || car.vx < 3;
  // The tank is filled again at the line on every lap: the car burns about 5 kg a lap and gets quicker as it gets lighter,
  // and a plan learnt on a light car is too fast for the full one that starts a race.
  const fill = () => { tc.sim.simu.fuel = process.env.FUEL ? +process.env.FUEL : tc.sim.simu.tank; }; // FUEL=50: practise at that many litres (a trial; the game starts every car on a full tank)
  const crossed = () => { const yes = car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0; if (yes) fill(); return yes; };

  // practice
  restart(); build(scale);
  let t = 0, lapStart = -1, lapN = 0, trouble = 0, best = 1e9, bestScale = null, spins = 0; const inp = {}, bad = new Uint8Array(N), room = new Uint8Array(N), log = [];
  const fresh = () => { bad.fill(0); room.fill(0); trouble = 0; };
  for (let n = 0; n < 12000 / tc.H && lapN < LAPS; n++) {
    tc.step(tc.autoInput(v, inp, 1, line, lane)); t += tc.H;
    if (!Number.isFinite(car.x + car.vx)) { console.log(id + ': NOT A NUMBER'); break; }
    if (lapStart >= 0 && lost()) { for (let q = 0; q < 160; q++) scale[(car.idx - q + N) % N] *= 0.94; build(scale); spins++; lapN++; restart(); lapStart = -1; fresh(); continue; }
    const k = troubleAt(); if (k >= 2) { if (!bad[car.idx]) trouble++; bad[car.idx] = Math.max(bad[car.idx], WIN ? Math.min(120, Math.max(12, Math.round(car.vx * WIN / T.ds))) : 90); } else if (k === 0) room[car.idx] = 1;
    if (crossed()) {
      if (lapStart >= 0) {
        const lap = t - lapStart; lapN++;
        if (!trouble && lap < best) { best = lap; bestScale = Float32Array.from(scale); }
        if (process.env.LOG) log.push(lap.toFixed(1) + (trouble ? '(' + trouble + ')' : ''));
        const down = new Uint8Array(N); for (let i = 0; i < N; i++) if (bad[i]) for (let q = 0; q < bad[i]; q++) down[(i - q + N) % N] = 1;
        const up = 1 + (lapN < LAPS * 0.6 ? UP : UP / 2);
        for (let i = 0; i < N; i++) { if (down[i]) scale[i] *= DOWN; else if (room[i] && !down[(i + 45) % N]) scale[i] = Math.min(1.12, scale[i] * up); }
        for (let pass = 0; pass < 2; pass++) { const s2 = Float32Array.from(scale); for (let i = 0; i < N; i++) scale[i] = (s2[(i - 1 + N) % N] + 2 * s2[i] + s2[(i + 1) % N]) / 4; } // no steps in the plan
        build(scale);
      }
      lapStart = t; fresh();
    }
  }
  if (log.length) console.log('   ' + log.join(' '));
  if (!bestScale) { console.log(`${id.padEnd(12)} no lap without trouble in ${LAPS} laps: no file written`); continue; }

  // Make it safe to race on. The quickest lap is one step from a mistake, and it was one lap. From a little under it, the
  // car now laps at the paces of a field of opponents, from a start before the line; wherever it gets into trouble the
  // plan is slowed there (never raised), until it laps with no trouble at every pace. Then a last half percent off.
  const run = (pace, laps) => { // gives { lap } after `laps` laps with no trouble, or { at: [samples] } where the trouble was
    restart(); let done = -1, start = 0, tt = 0, last = 0; const at = [];
    for (let n = 0; n < (laps + 1) * 400 / tc.H; n++) {
      tc.step(tc.autoInput(v, inp, pace, line, lane)); tt += tc.H;
      if (tt > 6 && lost()) return { at, spun: car.idx };
      if (done >= 0 && troubleAt() >= 2) at.push(car.idx);
      if (crossed()) { if (at.length) return { at }; if (done >= 0) last = tt - start; start = tt; if (++done === laps) return { lap: last }; }
    }
    return { at, spun: car.idx };
  };
  const safe = Float32Array.from(bestScale, x => x * 0.99); let rounds = 0, shipped = 0;
  for (; rounds < 80; rounds++) {
    build(safe); let r = null;
    for (const [pace, laps] of [[1, 5], [0.985, 3], [0.97, 3]]) { r = run(pace, laps); if (!r.lap) break; if (pace === 1) shipped = r.lap; }
    if (r.lap) break;
    const down = new Uint8Array(N); for (const i of r.at) for (let q = 0; q < 90; q++) down[(i - q + N) % N] = 1;
    for (let i = 0; i < N; i++) if (down[i]) safe[i] *= 0.975;
    if (r.spun !== undefined) for (let q = 0; q < 160; q++) safe[(r.spun - q + N) % N] *= 0.95;
    const s2 = Float32Array.from(safe); for (let i = 0; i < N; i++) safe[i] = Math.min(s2[i], (s2[(i - 1 + N) % N] + 2 * s2[i] + s2[(i + 1) % N]) / 4);
  }
  if (rounds === 80) { console.log(`${id.padEnd(12)} still in trouble after 80 rounds of slowing: no file written`); continue; }
  for (let i = 0; i < N; i++) safe[i] *= 0.995; build(safe); shipped = run(1, 3).lap || shipped;
  const out = { id, n: N, sum: lineSum(line), lap: +shipped.toFixed(2), v: Array.from(v, x => Math.round(x * 10)) };
  if (!process.env.DRY) fs.writeFileSync(new URL('../../public/circuits/pro/' + id + '.json', import.meta.url), JSON.stringify(out));
  console.log(`${id.padEnd(12)} practice: best lap with no trouble ${fmt(best)} (${spins} spins on the way) | ${rounds} rounds of slowing the fragile places | the plan as written laps in ${fmt(shipped)} | ${((Date.now() - w0) / 1000).toFixed(0)} s`);
}
