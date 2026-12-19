// The tuning panel's numbers on the game's own car (src/torcsTune.js, tune in src/torcsCar.js): a car nobody tunes is the
// car as before, each number changes what the car does, and a change made while driving keeps the car where it was, at
// its speed and in its gear. Monza's main straight: full throttle from a standstill for 6 s, then full brakes.
//   node tools/physics/torcs-tune-check.mjs
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), 11);
let fails = 0; const ok = (cond, what) => { console.log((cond ? 'ok   ' : 'FAIL ') + what); if (!cond) fails++; };
const START = T.len - 1050;
async function run(vals) {
  const tc = await loadTorcs(T, 11, xml); tc.place(START);
  if (vals) { tc.tune.set(vals); for (let t = 0; t < 0.3; t += tc.H) tc.step({}, true); tc.place(START); }
  let t = 0; for (; t < 6; t += tc.H) tc.step({ accel: true });
  const top = tc.car.vx * 3.6, s0 = tc.car.s;
  for (t = 0; t < 8 && tc.car.vx > 100 / 3.6; t += tc.H) tc.step({ brake: true });
  return { tc, top, stop: ((tc.car.s - s0) % T.len + T.len) % T.len };
}
const base = await run(null), again = await run(null), stockSet = await run({ ...base.tc.tune.stock });
ok(base.top === again.top && base.stop === again.stop, `the same run twice is the same car: ${base.top.toFixed(2)} km/h, ${base.stop.toFixed(2)} m`);
ok(stockSet.top === base.top && stockSet.stop === base.stop, 'every number set to stock is the car as it was');
console.log('stock', JSON.stringify(base.tc.tune.stock));
const weak = await run({ brakes: 60 }), strong = await run({ brakes: 140 });
ok(weak.stop > base.stop + 3 && Math.abs(strong.stop - base.stop) > 3, `brake strength (on keys with no help, more pressure locks the wheels): 60% ${weak.stop.toFixed(1)} m, 140% ${strong.stop.toFixed(1)} m (stock ${base.stop.toFixed(1)})`);
const slow = await run({ power: 70 }), fast = await run({ power: 130 });
ok(slow.top < base.top - 5 && fast.top > base.top + 3, `engine power: 70% ${slow.top.toFixed(1)} km/h, 130% ${fast.top.toFixed(1)} (stock ${base.top.toFixed(1)})`);
const grip = await run({ grip: 110 });
ok(Math.abs(grip.tc.tune.live.mu[0] - base.tc.tune.live.mu[0] * 1.1) < 0.01, 'tyre grip reaches the tyres: ' + JSON.stringify(grip.tc.tune.live.mu));
{ // a change while driving: the car stays where it was, at its speed, in its gear
  const tc = await loadTorcs(T, 11, xml); tc.place(START);
  for (let t = 0; t < 5; t += tc.H) tc.step({ accel: true });
  const b = { s: tc.car.s, kmh: tc.car.vx * 3.6, gear: tc.car.gear };
  tc.tune.set({ wingR: 14 }); for (let t = 0; t < 0.3; t += tc.H) tc.step({ accel: true });
  const a = { s: tc.car.s, kmh: tc.car.vx * 3.6, gear: tc.car.gear };
  ok(tc.tune.live.file && a.s - b.s > b.kmh / 3.6 * 0.3 * 0.85 && a.kmh > b.kmh + 3 && a.gear >= b.gear, `a change while driving keeps the car going: before ${JSON.stringify(b)}, 0.3 s later ${JSON.stringify(a)}`);
  tc.tune.set({ keys: 150 }); ok(tc.tune.live.handsK === 1.5, 'key steering speed reaches the hands');
  const took = tc.tune.set({ grip: 999, nonsense: 1, lock: 'x' }); ok(took.grip === 120 && !('nonsense' in took) && !('lock' in took), 'clamped and unknown numbers dropped: ' + JSON.stringify(took));
  tc.tune.reset(); for (let t = 0; t < 0.3; t += tc.H) tc.step({}); ok(!tc.tune.live.file && tc.tune.live.handsK === 1, 'back to stock');
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
