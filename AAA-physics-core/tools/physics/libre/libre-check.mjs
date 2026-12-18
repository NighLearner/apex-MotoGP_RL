// Checks the ?phys=libre trial car (src/libreCar.js) on our circuits in node, before it goes in front of a player:
// which way it steers, that it launches, stops and laps on their own driver, that the barriers hold it, and how fast.
//   node tools/physics/libre/libre-check.mjs [circuit ...]     (default: monza)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildTrack, fitRunoff, gravelTraps } from '../../../src/track.js';
import { raceLine } from '../../../src/raceline.js';
import { loadLibre } from '../../../src/libreCar.js';

const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['monza'], f = (v, n = 1) => Number(v).toFixed(n);
for (const id of ids) {
  const c = JSON.parse(readFileSync(new URL('../../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), id === 'monaco' ? 1.8 : 11), line = raceLine(T); gravelTraps(T, line);
  const t0 = Date.now(), tc = await loadLibre(T, line), car = tc.car, H = tc.H;
  console.log('\n' + id + ': loaded in ' + (Date.now() - t0) + ' ms');

  // 1. at rest on the grid, then steering: a right key must move the car to the right (our d goes down)
  tc.place(T.len - 26, 0);
  console.log('at rest: y ' + f(car.y, 3) + ' m, heading off the road ' + f(car.h - T.th[car.idx], 3) + ' rad, d ' + f(car.d, 2));
  for (let k = 0; k < 1500; k++) tc.step({ accel: true });
  const d0 = car.d, v0 = car.vx * 3.6;
  for (let k = 0; k < 400; k++) tc.step({ accel: true, right: true });
  console.log('3 s flat out: ' + f(v0) + ' km/h, gear ' + car.gear + '; right key 0.8 s: d ' + f(d0, 2) + ' -> ' + f(car.d, 2) + ' (must go down)');
  assert.ok(v0 > 60, 'it launches'); assert.ok(car.d < d0 - 0.2, 'right is right');

  // 2. launch times and a 300 to 100 stop on the main straight (their own driver aids, as a player gets them)
  tc.place(T.len - 26, 0);
  const times = {}; let top = 0;
  for (let k = 0; k < 15000; k++) {
    tc.step({ accel: true, wheel: Math.max(-0.2, Math.min(0.2, -0.03 * car.d - 0.8 * ((car.h - T.th[car.idx] + 3 * Math.PI) % (2 * Math.PI) - Math.PI))) });
    const kmh = car.vx * 3.6; top = Math.max(top, kmh);
    for (const m of [100, 200, 300]) if (kmh >= m && times[m] === undefined) times[m] = k * H;
    if (car.s > 900 && car.s < 1100) break;
  }
  console.log('0-100 ' + f(times[100], 2) + ' s, 0-200 ' + f(times[200], 2) + ' s, 0-300 ' + f(times[300], 2) + ' s; ' + f(top) + ' km/h by the first corner');

  // 3. laps on their own driver (Auto drive in the game)
  tc.place(T.len - 26, 0);
  const inp = {}; let laps = 0, start = 0, off = 0, hits = 0, vmax = 0; const out = [];
  for (let k = 0; k < 4 * 150 / H && laps < 4; k++) {
    tc.step(tc.autoInput(line.v, inp, 1));
    if (car.grassWheels === 4) off += H; if (car.hit > 0.2) hits++; vmax = Math.max(vmax, car.vx * 3.6);
    if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (laps) out.push({ lap: laps, s: (k - start) * H, off, vmax }); laps++; start = k; off = 0; vmax = 0; }
  }
  for (const l of out) console.log('lap ' + l.lap + ' on their driver: ' + f(l.s, 3) + ' s, top ' + f(l.vmax) + ' km/h, four wheels off ' + f(l.off, 2) + ' s');
  console.log('barrier touches: ' + hits + ' steps; ' + f((Date.now() - t0) / 1000) + ' s of computer time for ' + f(laps * 90) + ' s of driving or so');
}
