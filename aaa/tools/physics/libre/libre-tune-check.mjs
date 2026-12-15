// The tuning panel's numbers (KNOBS in src/libreCar.js) change what the car does, and a car nobody tunes is the car as
// before. On Monza's main straight: full throttle from 100 km/h for 4 s, then full brakes from the speed reached.
//   node tools/physics/libre/libre-tune-check.mjs
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../../src/track.js';
import { raceLine } from '../../../src/raceline.js';
import { loadLibre } from '../../../src/libreCar.js';
const c = JSON.parse(fs.readFileSync(new URL('../../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), 11), line = raceLine(T);
let fails = 0; const ok = (cond, what) => { console.log((cond ? 'ok   ' : 'FAIL ') + what); if (!cond) fails++; };

// a straight piece of Monza ahead of the start line
const START = T.len - 1050;
async function run(vals, reset) {
  const tc = await loadLibre(T, line); tc.place(START, 0, 0, 100 / 3.6);
  if (vals) { tc.tune.set(vals); if (reset) tc.place(START, 0, 0, 100 / 3.6); }
  const H = tc.H; let t = 0;
  for (; t < 4; t += H) tc.step({ accel: true });
  const top = tc.car.vx * 3.6, s0 = tc.car.s; let stop = 0;
  for (t = 0; t < 8 && tc.car.vx > 100 / 3.6; t += H) tc.step({ brake: true });
  stop = ((tc.car.s - s0) % T.len + T.len) % T.len;
  return { tc, top, stop, t };
}
const base = await run(null), again = await run(null);
ok(base.top === again.top && base.stop === again.stop, `the same run twice is the same car: ${base.top.toFixed(2)} km/h, ${base.stop.toFixed(2)} m`);
const stockOnly = await run({});
ok(stockOnly.top === base.top && stockOnly.stop === base.stop, 'setting nothing changes nothing');
const st = base.tc.tune.stock;
const asStock = await run({ ...st });
ok(Math.abs(asStock.top - base.top) < 0.5 && Math.abs(asStock.stop - base.stop) < 1, `every number set to stock: ${asStock.top.toFixed(2)} km/h, ${asStock.stop.toFixed(2)} m`);
console.log('stock', JSON.stringify(st));
const weak = await run({ brakes: 70, abs: 12 }), strong = await run({ brakes: 130, abs: 12 });
ok(weak.stop > strong.stop + 3, `brake strength: 70% stops in ${weak.stop.toFixed(1)} m, 130% in ${strong.stop.toFixed(1)} m (stock ${base.stop.toFixed(1)})`);
const slow = await run({ power: 70 }, true), fast = await run({ power: 120 }, true), notYet = await run({ power: 70 });
ok(slow.top < base.top - 5 && fast.top > base.top + 3, `engine power after a reset: 70% ${slow.top.toFixed(1)} km/h, 120% ${fast.top.toFixed(1)} (stock ${base.top.toFixed(1)})`);
ok(Math.abs(notYet.top - base.top) < 0.5 && notYet.tc.tune.pending, 'engine power waits for the reset, and says so');
const lowGrip = await run({ grip: 85 });
ok(lowGrip.tc.raw.vehicle.trackEvolution.gripMultiplier === 0.85, 'tyre grip is still set after 12 s of driving');
ok(lowGrip.stop > base.stop + 2, `tyre grip 85%: stops in ${lowGrip.stop.toFixed(1)} m (stock ${base.stop.toFixed(1)})`);
const clamped = base.tc.tune.set({ grip: 999, abs: -4, nonsense: 5, tc: 'x' });
ok(clamped.grip === 115 && clamped.abs === 0 && !('nonsense' in clamped) && !('tc' in clamped), 'out-of-range numbers are clamped; unknown ones and words are dropped: ' + JSON.stringify(clamped));
const live = base.tc.tune; live.set({ bias: 60, keysLow: 70, keysHigh: 200, keysBack: 150, tc: 0 });
ok(Math.abs(live.live.bias - 0.6) < 0.01 && live.live.tc === 0 && Math.abs(live.live.keys.lowSpeedRate - 0.91) < 1e-9 && Math.abs(live.live.keys.highSpeedRate - 1.6) < 1e-9 && live.live.keys.returnRate === 1.5, 'brake balance, TC and the three key steering speeds reach the car: ' + JSON.stringify(live.live));
live.reset(); ok(JSON.stringify(live.values) === JSON.stringify(st), 'back to stock');
{ // reverse, as the game's own car: brake held at a standstill backs the car up, the throttle takes it forward again
  const tc = await loadLibre(T, line); tc.place(START, 0, 0, 0); const go = (inp, secs) => { for (let t = 0; t < secs; t += tc.H) tc.step(inp); return { gear: tc.raw.telemetry.gear, kmh: Math.round(tc.car.vx * 3.6) }; };
  const back = go({ brake: true }, 4), fwd = go({ accel: true }, 4), atSpeed = go({ brake: true }, 0.8);
  ok(back.gear === -1 && back.kmh < -10 && back.kmh > -50, 'brake held at a standstill backs the car up, slowly: ' + JSON.stringify(back));
  ok(fwd.gear >= 1 && fwd.kmh > 60, 'the throttle takes it forward again: ' + JSON.stringify(fwd));
  ok(atSpeed.gear >= 1, 'the brake at speed only brakes: ' + JSON.stringify(atSpeed));
}
{ // every slider at its lowest and highest, alone and all together, drives on without an error (slipstream 60 froze every tester's game, 16 Dec)
  const { KNOBS } = await import('../../../src/libreCar.js'); let bad = [];
  for (const end of ['min', 'max']) for (const k of [...KNOBS.map(k => [k]), KNOBS]) {
    const tc = await loadLibre(T, line); tc.place(START, 0, 0, 40); tc.tune.set(Object.fromEntries(k.map(x => [x.key, x[end]])));
    try { for (let t = 0; t < 1; t += tc.H) tc.step({ accel: true }); if (!(tc.car.vx >= 0)) throw new Error('speed ' + tc.car.vx); } catch (e) { bad.push(`${k.length > 1 ? 'all' : k[0].key} ${end}: ${e.message}`); }
  }
  ok(!bad.length, 'every slider at its ends drives without an error' + (bad.length ? ': ' + bad.join('; ') : ''));
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
