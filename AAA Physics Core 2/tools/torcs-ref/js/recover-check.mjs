// Auto drive taking over from bad places: on the grass, facing backwards, nose against the barrier, spun on the grass.
// Prints how long it takes to be back on the racing line and what the following lap is.
import fs from 'node:fs';
import { HARBOR, buildTrack } from '../../../src/track.js';
import { loadTorcs } from '../../../src/torcsCar.js';
import { raceLine } from '../../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const T = buildTrack(HARBOR), tc = await loadTorcs(T, 11, xml), car = tc.car, line = raceLine(T), inp = {};
const cases = [['on the grass, facing forward', 300, 12, 0], ['on the road, facing backwards', 300, 0, Math.PI], ['on the grass, facing backwards', 300, -12, 3.0], ['nose against the left barrier', 300, 15.2, 1.45], ['nose against the right barrier, in a corner', 760, -15, -1.5], ['sideways across the road', 1500, 1, 1.57],
  ['rolling backwards at 110 km/h on the road', 300, 0, 0, -30], ['at 250 km/h aimed at the left barrier', 300, 0, 0.35, 70], ['at 200 km/h, 40 degrees sideways on the grass', 760, 10, 0.7, 55], ['rolling backwards at 60 km/h on the grass', 1500, -11, 0.4, -17]];
for (const [name, s, d, turned, speed = 0] of cases) {
  tc.place(s, d, turned, speed);
  let minV = 0, backT = 0;
  let t = 0, back = null, lapStart = -1, lap = null, maxD = 0, nan = false, laterOff = 0;
  for (let n = 0; n < 200 / tc.H && lap === null; n++) {
    tc.step(tc.autoInput(line.v, inp, 1, line)); t += tc.H;
    if (!Number.isFinite(car.x + car.vx)) { nan = true; break; }
    if (back !== null) { minV = Math.min(minV, car.vx); if (car.vx < -1) backT += tc.H; }
    const rel = Math.atan2(Math.sin(car.h - T.th[car.idx]), Math.cos(car.h - T.th[car.idx]));
    if (back === null && Math.abs(car.d - line.d[car.idx]) < 1.5 && Math.abs(rel) < 0.3 && car.vx > 8 && car.grassWheels === 0) back = t;
    if (back !== null) { maxD = Math.max(maxD, Math.abs(car.d)); if (car.grassWheels === 4) laterOff += tc.H; }
    if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (lapStart >= 0) lap = t - lapStart; lapStart = t; }
  }
  console.log(`${name.padEnd(46)} back on the line after ${back === null ? 'NEVER' : back.toFixed(1) + ' s'} | next full lap ${lap ? lap.toFixed(2) + ' s' : 'not finished'} | off the road afterwards ${laterOff.toFixed(1)} s | went backwards after that for ${backT.toFixed(1)} s${nan ? ' | NaN' : ''}`);
}
