// A race where every car is on LibreCorsa's physics (the ?phys=libre trial), in node: AI cars driven by their driver
// through our race logic (rivals.js), their contact between every pair, their slipstream. Prints laps, overtakes,
// contacts, cars off the road and computer time per car.
//   node tools/physics/libre/libre-race-check.mjs [circuit] [AI cars] [laps]        LEVEL= (default 0.9, Normal)
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../../src/track.js';
import { raceLine } from '../../../src/raceline.js';
import { makeRivals, gridSlot } from '../../../src/rivals.js';
import { loadLibre } from '../../../src/libreCar.js';
const [id = 'monza', nArg = '5', lapsArg = '2'] = process.argv.slice(2), n = +nArg, LAPS = +lapsArg;
const c = JSON.parse(fs.readFileSync(new URL('../../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), id === 'monaco' ? 1.8 : 11), line = raceLine(T);
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
const rivals = await makeRivals(T, 11, line, Array.from({ length: n }, (_, k) => 'car' + (k + 1)), undefined, () => loadLibre(T, line));
rivals.level = +(process.env.LEVEL || 0.9);
rivals.grid(rivals.list.map((_, k) => k));
const tcs = rivals.list.map(r => r.tc), sims = tcs.map(t => t.sim.simu); for (const s of sims) s.wake = sims.filter(o => o !== s);
const cars = rivals.list.map(r => r.car), laps = rivals.list.map(() => []), lastX = rivals.list.map(() => 0);
let t = 0, contacts = 0, offS = 0, passes = 0, worstTow = 1, nan = false; const H = 0.002;
const order = () => rivals.list.map((r, i) => [r.crossings * T.len + r.car.s, i]).sort((a, b) => b[0] - a[0]).map(e => e[1]).join();
for (let k = 0; k < 500; k++) rivals.step(null, true, 0);
let last = order(); const w0 = performance.now();
while (t < 600 && rivals.list.some(r => r.crossings < LAPS + 1)) {
  t += H; rivals.step(null, false, t);
  for (let a = 0; a < tcs.length; a++) for (let b = a + 1; b < tcs.length; b++) if (tcs[a].touch(tcs[b]) > 0.5) contacts++;
  rivals.list.forEach((r, i) => { if (r.lastCross === t) { if (r.crossings > 1) laps[i].push(t - lastX[i]); lastX[i] = t; } });
  if (Math.round(t / H) % 10 === 0) {
    for (const s of sims) worstTow = Math.min(worstTow, s.towK);
    for (const c of cars) { if (!Number.isFinite(c.x + c.vx)) nan = true; if (c.grassWheels === 4) offS += 0.02; }
    if (t > 8) { const o = order(); if (o !== last) passes++; last = o; }
  }
  if (nan) break;
}
const wall = (performance.now() - w0) / 1000;
console.log(`${id}: ${n} AI cars on LibreCorsa physics, ${LAPS} laps, ${fmt(t)} of racing computed in ${wall.toFixed(1)} s = ${(wall / t * 1000 / n).toFixed(2)} ms per car per second of racing${nan ? '  NOT A NUMBER: BROKEN' : ''}`);
rivals.list.forEach((r, i) => console.log(`  car ${i + 1}: pace ${r.pace.toFixed(3)} laps ${laps[i].map(fmt).join(' ')} crossings ${r.crossings}`));
console.log(`  contacts ${contacts}, changes of order ${passes}, car-seconds with four wheels off ${offS.toFixed(1)}, strongest slipstream: drag x${worstTow.toFixed(2)}`);
