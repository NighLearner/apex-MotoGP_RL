// Measures the car's downforce, then has the test driver follow the racing line and reports the lap.
//   node line-check.mjs [mu] [kDown] [brake share] [pace]
import fs from 'node:fs';
import { HARBOR, buildTrack } from '../../../src/track.js';
import { loadTorcs } from '../../../src/torcsCar.js';
import { raceLine, LINE_CAR } from '../../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../../public/torcs/' + (process.env.CAR_XML || 'apex-f1.xml'), import.meta.url), 'utf8');
const T = buildTrack(HARBOR), tc = await loadTorcs(T, 11, xml), car = tc.car, a = process.argv;
const spec = { ...LINE_CAR, mu: +a[2] || LINE_CAR.mu, kDown: +a[3] || LINE_CAR.kDown, brake: +a[4] || LINE_CAR.brake }, pace = +a[5] || 1;

// downforce: on the straight, the load on the four wheels above the car's weight, per (m/s)^2 and per kg
tc.place(T.len - 26, 0); let k = [];
for (let n = 0; n < 5000; n++) { tc.step({ accel: true, wheel: 0 }); if (n % 500 === 499) { const g = tc.sim.simu, fz = g.wheel.reduce((s, w) => s + w.forces.z, 0), m = g.mass + g.fuel, v = car.vx; k.push([(v * 3.6).toFixed(0), ((fz - m * 9.81) / (m * v * v)).toFixed(5)]); } }
console.log('downforce per kg per (m/s)^2 at km/h:', k.map(p => p.join(': ')).join(', '), '| mass', (tc.sim.simu.mass + tc.sim.simu.fuel).toFixed(0), 'kg');

const t0 = Date.now(), line = raceLine(T, spec); console.log('line built in', Date.now() - t0, 'ms; widest offset', Math.max(...line.d.map(Math.abs)).toFixed(2), 'm; slowest corner', (Math.min(...line.v) * 3.6).toFixed(0), 'km/h');
tc.place(T.len - 26, line.d[Math.round((T.len - 26) / T.ds) % T.N]);
let t = 0, lapStart = -1, laps = [], vmax = 0, off = 0, two = 0, maxErr = 0; const inp = {};
for (let n = 0; n < 260 / tc.H; n++) {
  tc.step(tc.autoInput(line.v, inp, pace, line)); t += tc.H;
  vmax = Math.max(vmax, car.vx); if (car.grassWheels === 4) off += tc.H; if (car.grassWheels >= 2) two += tc.H;
  if (lapStart >= 0) maxErr = Math.max(maxErr, Math.abs(car.d - line.d[car.idx]));
  if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (lapStart >= 0) laps.push(t - lapStart); lapStart = t; }
}
console.log(`mu ${spec.mu} kDown ${spec.kDown} brake ${spec.brake} pace ${pace}: laps ${laps.map(l => l.toFixed(2)).join(', ') || 'none'} | top ${(vmax * 3.6).toFixed(0)} km/h | all four wheels off ${off.toFixed(1)} s | two or more off ${two.toFixed(1)} s | furthest from the line ${maxErr.toFixed(2)} m`);
