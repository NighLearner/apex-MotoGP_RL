// Runs a race of test drivers on the real physics and reports how the traffic behaves.
//   node race-check.mjs [circuit] [rivals] [laps]        (default: monza 10 3)
//   HUMAN=1: the rivals drive like people (an open multiplayer room's AI cars: rivals.js); LEVEL=0.9: their level
//   PRO=1: the rivals drive as the top level (the plan practised for this circuit: tools/circuits/practice.mjs)
//   ME=0.93: the stand-in player's pace
//   FLICK=1: also counts how often front wheels flick from one side to the other (the wobble seen at low speed)
//   HITS=1: where the hard knocks happen (a barrier, or another car when contact is on: car.hit counts both)
//   TOW=1: every car is told of the others, as in the game (main.js, linkWake), so a car behind another meets less air
// One more car, the "player", starts last and is driven by the same driver at a middling pace.
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
import { makeRivals, gridSlot, raceDistance } from '../../src/rivals.js';
import { collideCars } from '../../src/contact.js';
import { proFrom } from '../../src/pro.js';
const CONTACT = process.env.CONTACT !== '0'; // CONTACT=0: cars pass through each other
const [id = 'monza', nArg = '10', lapsArg = '3'] = process.argv.slice(2), n = +nArg, LAPS = +lapsArg;
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
const run = id === 'monaco' ? 1.8 : 11, T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), run), line = raceLine(T);
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
const rivals = await makeRivals(T, 11, line, Array.from({ length: n }, (_, k) => 'car' + (k + 1)), xml);
const me = await loadTorcs(T, 11, xml), g = gridSlot(T, n); me.place(g.s, g.d); rivals.human = process.env.HUMAN === '1'; if (process.env.LEVEL) rivals.level = +process.env.LEVEL;
if (process.env.PRO) { const f = new URL('../../public/circuits/pro/' + id + '.json', import.meta.url), plan = fs.existsSync(f) ? proFrom(T, JSON.parse(fs.readFileSync(f, 'utf8'))) : null; if (!plan) { console.log(id + ': no practised plan that fits this circuit'); process.exit(1); } rivals.setPro(plan); }
rivals.grid(rivals.list.map((_, k) => k));
const everyone = [...rivals.list.map(r => r.tc), me]; let touches = 0;
if (process.env.TOW === '1') { const sims = everyone.map(t => t.sim.simu); for (const c of sims) c.wake = sims.filter(o => o !== c); } // after the cars are placed: placing a car makes it anew
let at10 = null; const meInp = {}; const spun = new Set(); let meCross = 0, t = 0, late = 0, own = 0, overlap = 0, worstPair = 0, off = 0, hits = 0, nan = false;
const cars = () => [...rivals.list.map(r => r.car), me.car], laps = rivals.list.map(() => []), lastX = rivals.list.map(() => 0);
const w0 = performance.now();
for (let k = 0; k < 500; k++) { rivals.step(me.car, true, 0); me.step({}, true); } // a second on the grid
const hitAt = new Map(); // HITS=1: where the barrier touches happen (metres round the lap, to 50 m)
const FLICK = !!process.env.FLICK, flick = new Map(), flickN = [0, 0, 0], flickF = [0, 0, 0];
while (t < 900 && (meCross < LAPS + 1 || rivals.list.some(r => r.crossings < LAPS + 1))) {
  t += me.H; rivals.step(me.car, false, t); me.step(me.autoInput(line.v, meInp, +(process.env.ME || 0.93), line));
  if (CONTACT) touches += collideCars(everyone);
  if (FLICK && Math.round(t / me.H) % 8 === 0) for (const c of cars()) { // every 0.016 s, as a frame would show it: the front wheel turning one way, then back
    const f = flick.get(c) || { a: c.wsteer[0], b: c.wsteer[0] }, now = c.wsteer[0], band = c.vx < 20 ? 0 : c.vx < 40 ? 1 : 2;
    flickN[band]++; if ((f.b - f.a) * (now - f.b) < 0 && Math.abs(f.b - f.a) > 0.003) flickF[band]++;
    f.a = f.b; f.b = now; flick.set(c, f);
  }
  if (me.car.prevS > T.len * 0.75 && me.car.s < T.len * 0.25 && me.car.vx > 0) meCross++;
  rivals.list.forEach((r, i) => { if (r.lastCross === t) { if (r.crossings > 1) laps[i].push(t - lastX[i]); lastX[i] = t; } });
  if (Math.round(t / me.H) % 10 === 0) { // every 0.02 s: cars inside each other, cars off the road
    const C = cars(); let pairs = 0;
    for (let a = 0; a < C.length; a++) { if (!Number.isFinite(C[a].x + C[a].vx)) nan = true; if (Math.abs(Math.atan2(Math.sin(C[a].h - T.th[C[a].idx]), Math.cos(C[a].h - T.th[C[a].idx]))) > 2) spun.add(a); if (C[a].grassWheels === 4) { off += 0.02; if (process.env.EV && !C[a].wasOff) { const r = rivals.list[a]; console.log(`    off: car ${a + 1} at s=${C[a].s.toFixed(0)} m, t=${t.toFixed(0)} s, ${(C[a].vx * 3.6).toFixed(0)} km/h, line allows ${(line.v[C[a].idx] * 3.6).toFixed(0)}, offset ${r ? r.off.toFixed(1) : 'player'}, cap ${r && r.cap < 1e9 ? (r.cap * 3.6).toFixed(0) : '-'}`); } } C[a].wasOff = C[a].grassWheels === 4; if (C[a].hit > 0.3) { hits++; if (process.env.HITS) { const k = Math.round(C[a].s / 50) * 50; hitAt.set(k, (hitAt.get(k) || 0) + 1); } }
      for (let b = a + 1; b < C.length; b++) { let g = Math.abs(C[a].s - C[b].s); g = Math.min(g, T.len - g); if (g < 5.2 && Math.abs(C[a].d - C[b].d) < 1.9) { pairs++; if (t > 12) late += 0.02; if (b < C.length - 1) own += 0.02; } } }
    overlap += pairs * 0.02; worstPair = Math.max(worstPair, pairs);
  }
  if (nan) break;
  if (!at10 && t >= 10) at10 = rivals.list.map(r => Math.round(r.car.vx * 3.6));
}
const wall = (performance.now() - w0) / 1000;
console.log(`${id}: ${n} rivals + 1, ${LAPS} laps, ${fmt(t)} of racing computed in ${wall.toFixed(1)} s (${(wall / t * 1000 / (n + 1)).toFixed(2)} ms per car per second of racing)${nan ? '  NOT A NUMBER: BROKEN' : ''}`);
rivals.list.forEach((r, i) => console.log(`  ${r.id.padEnd(6)} pace ${r.pace.toFixed(3)}  grid ${i + 1}  laps ${laps[i].map(fmt).join(' ')}  finished ${r.crossings >= LAPS + 1 ? 'yes' : 'NO'}`));
const order = [...rivals.list.map(r => ({ id: r.id, d: raceDistance(T, r.crossings, r.car.s) })), { id: 'PLAYER', d: raceDistance(T, meCross, me.car.s) }].sort((a, b) => b.d - a.d).map(o => o.id); // the stand-in player too: where it ends shows which rivals never got by it
console.log(`  two cars inside each other (their 5.2 x 1.9 m boxes overlap): ${overlap.toFixed(1)} car-pair seconds in all, ${late.toFixed(1)} after the first 12 s, ${own.toFixed(1)} between two rivals (the rest is the stand-in player, who drives straight through them), at most ${worstPair} pairs at once`);
console.log(`  contact ${CONTACT ? 'on' : 'off'}: ${(touches * me.H).toFixed(1)} car-pair seconds of touching; spun round (facing backwards at some point): ${spun.size} cars`);
console.log(`  speeds 10 s after the lights, pole first: ${at10.join(' ')} km/h`);
if (process.env.HITS) console.log('  hard knocks by place: ' + [...hitAt].sort((p, q) => q[1] - p[1]).map(([k, n]) => k + ' m ' + n).join(', '));
console.log(`  all four wheels off the road: ${off.toFixed(1)} car seconds | hard knocks (a barrier or another car): ${hits}, steps against a barrier: ${cars().reduce((q, c) => q + (c.walled || 0), 0)} | order at the end: ${order.join(' ')}`);
if (FLICK) console.log('  front wheel flicks (turn one way then back by more than 0.17 degrees within 0.03 s), per 100 frames: under 72 km/h ' + (100 * flickF[0] / Math.max(1, flickN[0])).toFixed(2) + ', 72-144 km/h ' + (100 * flickF[1] / Math.max(1, flickN[1])).toFixed(2) + ', above ' + (100 * flickF[2] / Math.max(1, flickN[2])).toFixed(2));
