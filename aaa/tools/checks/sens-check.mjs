// Does the steering-sensitivity setting do what its tiles say? The car stands on Monza's start straight (held on the
// brakes, so only the driver's hands are measured) and, for each of the five steps:
//   keys  - a steering key is held: seconds until the wheel command reaches full lock;
//   stick - the stick is held half-way, then fully: the share of full lock asked for.
// The middle step must match TORCS's own setting (what the game had before the option existed).
//   node tools/checks/sens-check.mjs
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11);
const KEY = [['Very slow', 0.5], ['Slow', 0.7], ['Normal', 1], ['Fast', 1.4], ['Very fast', 2]], STICK = [['Very gentle', 2], ['Gentle', 1.6], ['Normal', 1.25], ['Sharp', 1], ['Very sharp', 0.8]];
const tc = await loadTorcs(T, 11, xml), blank = () => ({ wheel: undefined, steer: undefined, accelAxis: undefined, brakeAxis: undefined, accel: false, brake: true, left: false, right: false, help: null });
const lock = set => { if (set) tc.setSens(...set); tc.place(T.len - 26, 0); const inp = blank(); inp.left = true; let t = 0; while (t < 5 && tc.sim.car.ctrl.steer < 0.999) { tc.step(inp); t += tc.H; } return t; };
const push = (set, ax) => { if (set) tc.setSens(...set); tc.place(T.len - 26, 0); const inp = blank(); inp.steer = ax; for (let k = 0; k < 200; k++) tc.step(inp); return Math.abs(tc.sim.car.ctrl.steer); };
const stock = { lock: lock(null), half: push(null, 0.5), full: push(null, 1) };
console.log(`before the option existed: key to full lock ${stock.lock.toFixed(2)} s | half stick ${(stock.half * 100).toFixed(0)}% | full stick ${(stock.full * 100).toFixed(0)}%`);
let bad = 0;
for (let i = 0; i < 5; i++) {
  const set = [KEY[i][1], STICK[i][1]], t = lock(set), h = push(set, 0.5), f = push(set, 1), hr = push(set, -0.5);
  console.log(`${KEY[i][0].padEnd(10)} key to full lock ${t.toFixed(2)} s   | ${STICK[i][0].padEnd(12)} half stick ${(h * 100).toFixed(0).padStart(3)}% (other way ${(hr * 100).toFixed(0)}%), full stick ${(f * 100).toFixed(0)}%`);
  if (Math.abs(f - stock.full) > 0.04 || Math.abs(h - hr) > 0.005) bad++;
  if (i === 2 && (Math.abs(t - stock.lock) > 0.005 || Math.abs(h - stock.half) > 0.005)) bad++;
}
console.log(bad ? `FAILED: ${bad} thing(s) wrong` : 'ok: the middle step is the old behaviour, full stick stays within 4% of where it was, left and right match');
process.exit(bad ? 1 : 0);
