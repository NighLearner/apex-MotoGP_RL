// The numbers for the one-on-one part of the film about the lap search (tools/film/search3d.mjs), from a race recorded
// by src/rec.js on Harbor Ring: where the player's car and the AI car really were, how far the AI car was off the plan
// it had that day, and where today's Pro car is when the same recorded drive is replayed against it.
//   node tools/film/search-film-data.mjs <recording.ndjson> <the Pro plan of that day.json> <out.json>
import fs from 'node:fs';
import { HARBOR, buildTrack, fitRunoff } from '../../src/track.js';
import { raceLine } from '../../src/raceline.js';
import { makeRivals } from '../../src/rivals.js';
import { proFrom } from '../../src/pro.js';
const [file, oldPlan, out] = process.argv.slice(2);
let head = null; const rows = [], ai = [];
for (const l of fs.readFileSync(file, 'utf8').split('\n')) { if (!l) continue; let j; try { j = JSON.parse(l); } catch { continue; } if (Array.isArray(j)) (j[0] === 'ai' ? ai : rows).push(j); else if (j.k === 'head') head = j; }
const C = Object.fromEntries(head.cols.map((c, i) => [c, i])), T = fitRunoff(buildTrack(HARBOR), 11), N = T.N, L = T.len, line = raceLine(T);
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
// distance that only goes up: a lap's length is added every time the place on the lap starts again
const run = () => { let add = 0, last = null; return s => { if (last !== null && s < last - L / 2) add += L; last = s; return +(s + add).toFixed(1); }; };
const race = rows.filter(r => r[C.phase] === 1), t0 = race[0][C.clock], hm = run(), him = race.map(r => [+(r[C.clock] - t0).toFixed(3), hm(r[C.s]), r[C.d], r[C.vx], r[C.yaw], r[C.wheel]]);
const old = JSON.parse(fs.readFileSync(oldPlan, 'utf8')), am = run();
const aiOld = ai.filter(a => a[1] >= t0).map(a => { const [s, d, v] = a[2], i = Math.round(s / T.ds) % N; return [+(a[1] - t0).toFixed(3), am(s), d, v, +(d - old.d[i] / 1000).toFixed(2)]; });
// today's Pro car against the same recorded drive
const plan = proFrom(T, JSON.parse(fs.readFileSync(new URL('../../public/circuits/pro/harbor.json', import.meta.url), 'utf8')));
const rivals = await makeRivals(T, 11, line, ['pro'], xml), r = rivals.list[0]; rivals.setPro(plan); rivals.laps = 1; rivals.grid([0]);
let ri = 0; const ghost = { s: 0, d: 0, vx: 0 }, end = race[race.length - 1][C.raceT], nm = run(), aiNew = [];
const recAt = t => { while (ri < race.length - 1 && race[ri + 1][C.raceT] <= t) ri++; const q = race[ri]; ghost.s = q[C.s]; ghost.d = q[C.d]; ghost.vx = q[C.vx]; return ghost; };
const wake = { DynGCg: { pos: { x: 0, y: 0, az: 0 } }, DynGC: { vel: { x: 0 } }, aero: { Cd: r.tc.sim.simu.aero.Cd } }; r.tc.sim.simu.wake = [wake];
for (let k = 0; k < 500; k++) rivals.step(null, true, 0);
for (let n = 0, t = 0; t < end; n++) { t += 0.002; const o = recAt(t), i = Math.round(o.s / T.ds) % N; wake.DynGCg.pos.x = T.z[i] + T.nz[i] * o.d; wake.DynGCg.pos.y = T.x[i] + T.nx[i] * o.d; wake.DynGCg.pos.az = T.th[i]; wake.DynGC.vel.x = o.vx; rivals.step(o, false, t);
  if (n % 8 === 0) { const p = r.car; aiNew.push([+t.toFixed(3), nm(p.s), +p.d.toFixed(3), +p.vx.toFixed(2), +Math.atan2(Math.sin(p.h - T.th[p.idx]), Math.cos(p.h - T.th[p.idx])).toFixed(4)]); } }
fs.writeFileSync(out, JSON.stringify({ circuit: head.circuit, len: L, him, aiOld, aiNew }));
const at = (a, t) => a.reduce((b, x) => Math.abs(x[0] - t) < Math.abs(b[0] - t) ? x : b);
for (const t of [10, 11, 12, 13, 14, 15]) { const h = at(him, t), a = at(aiOld, t), b = at(aiNew, t); console.log(`${t} s: he ${Math.round(h[3] * 3.6)} km/h | the AI that day ${Math.round(a[3] * 3.6)} km/h, ${a[4]} m off its plan, ${(a[1] - h[1]).toFixed(1)} m ahead | today's Pro ${Math.round(b[3] * 3.6)} km/h, ${(b[1] - h[1]).toFixed(1)} m ahead`); }
