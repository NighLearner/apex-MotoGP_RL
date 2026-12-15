// Builds each circuit the way the game does and has the test driver lap it on the racing line.
//   node drive-check.mjs [id ...]      (default: the six in the game)
import fs from 'node:fs';
import { buildTrack, fitRunoff, planSides, gravelTraps } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../public/torcs/' + (process.env.CAR_XML || 'apex-f1.xml'), import.meta.url), 'utf8');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos'];
const RUNOFF = { monaco: 1.8 };
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
  const t0 = Date.now(), T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), RUNOFF[id] || 11), line = raceLine(T), tc = await loadTorcs(process.env.LOOK2 ? planSides(T, line) : process.env.NOGRAVEL ? T : gravelTraps(T, line), 11, xml), car = tc.car, ms = Date.now() - t0; // LOOK2=1: with the newer look's run-off
  const stat = a => { let mn = 1e9, zero = 0; for (const v of a) { mn = Math.min(mn, v); if (v < 0.3) zero++; } return mn.toFixed(1) + ' m min' + (zero ? ', no barrier for ' + (zero * T.ds).toFixed(0) + ' m' : ''); };
  tc.place(T.len - 26, line.d[Math.round((T.len - 26) / T.ds) % T.N]);
  let t = 0, lapStart = -1, laps = [], vmax = 0, off = 0, hits = 0, nan = false; const inp = {};
  let wasOff = false, v60 = 0, a60 = 0; const ev = [], hist = [];
  for (let n = 0; n < 420 / tc.H && laps.length < 2; n++) {
    tc.step(tc.autoInput(line.v, inp, 1, line)); t += tc.H;
    if (!Number.isFinite(car.x + car.vx + car.y)) { nan = true; break; }
    vmax = Math.max(vmax, car.vx); if (car.grassWheels === 4) off += tc.H; if (car.hit > 0.3) hits++;
    if (car.grassWheels === 4 && !wasOff && ev.length < 7 && process.env.EV) ev.push(`    off at s=${car.s.toFixed(0)} m, ${(car.vx * 3.6).toFixed(0)} km/h (line allows ${(line.v[car.idx] * 3.6).toFixed(0)}), 60 m earlier ${(v60 * 3.6).toFixed(0)} km/h (allowed ${(a60 * 3.6).toFixed(0)}), corner radius ${(1 / Math.max(line.kap[car.idx], 1e-4)).toFixed(0)} m, d=${car.d.toFixed(1)} line d=${line.d[car.idx].toFixed(1)}`);
    wasOff = car.grassWheels === 4; hist.push([car.s, car.vx, line.v[car.idx]]); if (hist.length > 400) hist.shift(); { const h0 = hist[Math.max(0, hist.length - 1 - Math.round(60 / Math.max(car.vx, 5) / tc.H))] || hist[0]; v60 = h0[1]; a60 = h0[2]; }
    if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (lapStart >= 0) laps.push(t - lapStart); lapStart = t; }
  }
  console.log(`${id.padEnd(12)} ${(T.len / 1000).toFixed(3)} km, ${c.width} m wide, built in ${ms} ms | laps ${laps.map(fmt).join(', ') || 'NONE in 7 min'} | top ${(vmax * 3.6).toFixed(0)} km/h, slowest corner ${(Math.min(...line.v) * 3.6).toFixed(0)} | off the road ${off.toFixed(1)} s, barrier hits ${hits} steps${nan ? ' | NaN' : ''} | room left ${stat(T.runL)}; right ${stat(T.runR)}`);
  if (ev.length) console.log(ev.join('\n'));
}
