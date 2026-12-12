// Fuel, with no browser: the game's car keeps a full tank (torcsCar.js sets TORCS's fuel rule to no use), so it never
// runs dry and every lap is driven at the same weight. The test driver laps Monza 25 times, more than a tank used to
// last (18 laps): the tank must still be full, the car still lapping, and lap 25 as long as lap 2. And, to show the
// rule is what does it: with TORCS's usual fuel use switched back on, the same car burns fuel and gets quicker.
//   node tools/checks/fuel-check.mjs
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8'), c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11), line = raceLine(T);
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
async function run(laps, simOptions) {
  const tc = await loadTorcs(T, 11, xml, simOptions), car = tc.car, inp = {}, times = []; tc.place(T.len - 26, line.d[Math.round((T.len - 26) / T.ds) % T.N]);
  const tank = tc.sim.simu.tank, f0 = tc.sim.simu.fuel; let t = 0, start = -1;
  for (let k = 0; k < (laps + 1) * 200 / tc.H && times.length < laps; k++) { tc.step(tc.autoInput(line.v, inp, 1, line)); t += tc.H; if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (start >= 0) times.push(t - start); start = t; } }
  return { tank, f0, fuel: tc.sim.simu.fuel, times, kmh: car.vx * 3.6 };
}
const a = await run(25);
check('the car starts on a full tank', a.f0 === a.tank && a.tank === 100, [a.f0, a.tank]);
check('25 laps of Monza later the tank is still full', a.fuel === a.tank, a.fuel);
check('and the car is still lapping (all 25 laps done)', a.times.length === 25 && a.kmh > 100, [a.times.length, Math.round(a.kmh)]);
check(`lap 25 is as long as lap 2, to a twentieth of a second (${a.times[1].toFixed(2)} and ${a.times[24].toFixed(2)} s)`, Math.abs(a.times[24] - a.times[1]) < 0.05, [a.times[1], a.times[24]]);
const b = await run(6, { fuelFactor: 1 });
check(`with TORCS's usual fuel use switched back on the same car burns fuel (${(a.tank - b.fuel).toFixed(1)} l in 6 laps) and gets quicker`, b.fuel < b.tank - 20 && b.times[5] < b.times[1] - 0.1, [b.fuel, b.times[1], b.times[5]]);
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
