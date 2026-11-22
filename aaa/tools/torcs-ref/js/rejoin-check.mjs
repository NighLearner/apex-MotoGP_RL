// Pulling away from a standstill with the throttle key held: on the grass beside the road, and on the road. Prints gears, speeds and how far the car turns.
//   node rejoin-check.mjs [sideways position in m, default 10 = grass]
import fs from 'node:fs';
import { HARBOR, buildTrack } from '../../../src/track.js';
import { loadTorcs } from '../../../src/torcsCar.js';
const xml = fs.readFileSync(new URL('../../../public/torcs/' + (process.env.APEX_CAR_FILE || 'apex-f1.xml'), import.meta.url), 'utf8');
const T = buildTrack(HARBOR), tc = await loadTorcs(T, 11, xml), car = tc.car;
const d0 = process.argv[2] === undefined ? 10 : +process.argv[2];
tc.place(100, d0);
const e = tc.sim.car, omega = e.priv.enginerpmRedLine * e.info.wheel[2].wheelRadius * 0.95;
console.log('upshift speeds km/h:', [1, 2, 3, 4, 5, 6].map(g => (omega / e.priv.gearRatio[g + e.priv.gearOffset] * 3.6).toFixed(0)).join(', '));
let first2 = null;
for (let n = 1; n <= 6000; n++) {
  tc.step({ accel: true });
  if (first2 === null && car.gear >= 2) first2 = n * 0.002;
  if (n % 500 === 0) {
    const g = tc.sim.simu, rear = (g.wheel[2].spinVel * g.wheel[2].radius + g.wheel[3].spinVel * g.wheel[3].radius) / 2;
    console.log(`t=${String(n * 0.002).padStart(2)} car ${(car.vx * 3.6).toFixed(0).padStart(4)} km/h  rear wheels ${(rear * 3.6).toFixed(0).padStart(4)} km/h  gear ${car.gear}  rpm ${car.rpmReal.toFixed(0).padStart(5)}  throttle ${car.thr.toFixed(2)}  turned ${((car.h - T.th[car.idx]) * 57.3).toFixed(0).padStart(5)} deg  d=${car.d.toFixed(1)}  grass wheels ${car.grassWheels}`);
  }
}
console.log('reached 2nd gear at', first2 === null ? 'never in 12 s' : first2.toFixed(2) + ' s');
