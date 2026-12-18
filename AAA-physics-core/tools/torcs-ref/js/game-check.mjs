// Drives the game's TORCS car round Harbor Ring with the test driver, outside the browser, and prints what happened.
//   node game-check.mjs [pace] [seconds]
import fs from 'node:fs';
import { HARBOR, buildTrack, speedProfile } from '../../../src/track.js';
import { loadTorcs } from '../../../src/torcsCar.js';
const xml = fs.readFileSync(new URL('../../../public/torcs/' + (process.env.APEX_CAR_FILE || 'apex-f1.xml'), import.meta.url), 'utf8');
const T = buildTrack(HARBOR), tc = await loadTorcs(T, 11, xml), car = tc.car;
const pace = +process.argv[2] || 0.85, secs = +process.argv[3] || 150;
const prof = speedProfile(T, 1.0, 0.0015, 75), inp = {};
tc.place(T.len - 26, 2.2);
console.log(`start: y=${car.y.toFixed(3)} roll=${car.roll.toFixed(4)} pitch=${car.pitch.toFixed(4)} d=${car.d.toFixed(2)} track ${T.len.toFixed(0)} m`);
let t = 0, lapStart = -1, laps = [], vmax = 0, maxD = 0, hits = 0, grassT = 0, nan = false, minY = 9, maxY = -9, t0 = Date.now();
for (let n = 0; n < secs / tc.H; n++) {
  tc.step(tc.autoInput(prof, inp, pace)); t += tc.H;
  if (!Number.isFinite(car.x + car.vx + car.h)) { nan = true; console.log('NaN at', t); break; }
  vmax = Math.max(vmax, car.vx); maxD = Math.max(maxD, Math.abs(car.d)); if (car.hit > 0.01) hits++; if (car.off) grassT += tc.H;
  minY = Math.min(minY, car.y - 0); maxY = Math.max(maxY, car.y);
  if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (lapStart >= 0) laps.push(t - lapStart); lapStart = t; }
  if (n % 5000 === 0) console.log(`t=${t.toFixed(0).padStart(3)} s=${car.s.toFixed(0).padStart(5)} d=${car.d.toFixed(2).padStart(6)} ${(car.vx * 3.6).toFixed(0).padStart(4)} km/h gear ${car.gear} rpm ${car.rpmReal.toFixed(0)} thr ${car.thr.toFixed(2)} brk ${car.brk.toFixed(2)} grassWheels ${car.grassWheels}`);
}
console.log(`laps: ${laps.map(l => l.toFixed(2)).join(', ') || 'none'} | top ${(vmax * 3.6).toFixed(0)} km/h | furthest from centre ${maxD.toFixed(2)} m | steps touching wall ${hits} | time on grass ${grassT.toFixed(1)} s | NaN ${nan} | ${(secs / tc.H / ((Date.now() - t0) / 1000) / 500).toFixed(0)}x real time`);
