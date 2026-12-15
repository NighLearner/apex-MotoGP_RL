// One-on-one races between the quickest Pro car and a player, to see whether the Pro car keeps its place and, from
// behind, gets past. No browser.
//   node tools/circuits/duel-check.mjs [recording]        (default: the newest in tools/perf/races/, made by src/rec.js)
//   LAPS=3: the length of race 3. SHOW=1: both cars every half second while they are within 30 m of each other.
// Races 1 and 2 are against the recorded race itself: the player's car is where the recording says it was at every
// moment (it cannot be touched and does not react). Race 3 is against a real car with contact: the game's usual
// driver (the Hard level's) at PACE (default 0.93), which starts ahead.
//   1. as it was driven: the Pro car on pole, the recorded player behind it.
//   2. from behind: the Pro car leaves the grid LATE seconds late (default 1.2) and has to catch and pass the recorded player.
//   3. from behind, with contact: the Pro car starts behind the usual driver.
// For each: who was ahead at the end and by how much, every change of place, how long the Pro car was held under nine
// tenths of the speed it does alone while the other car was within 12 m (and by which rule), the time the two cars
// were in the same place (in the game: a crash) or hard touches, spins, wheels off.
import fs from 'node:fs';
import { HARBOR, buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
import { makeRivals, gridSlot, raceDistance } from '../../src/rivals.js';
import { collideCars } from '../../src/contact.js';
import { proFrom } from '../../src/pro.js';
const E = process.env, dir = new URL('../perf/races/', import.meta.url), newest = () => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.ndjson')).sort().pop() : null;
const file = process.argv[2] || (newest() ? new URL(newest(), dir).pathname : null); if (!file) { console.log('no recording'); process.exit(1); }
let head = null; const rows = [];
for (const l of fs.readFileSync(file, 'utf8').split('\n')) { if (!l) continue; let j; try { j = JSON.parse(l); } catch { continue; } if (Array.isArray(j)) { if (j[0] !== 'ai') rows.push(j); } else if (j.k === 'head') head = j; }
const C = Object.fromEntries(head.cols.map((c, i) => [c, i])), id = head.circuit, fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0'), kmh = v => Math.round(v * 3.6);
const read = p => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8'), xml = read('public/torcs/apex-f1.xml'), c = id === 'harbor' ? null : JSON.parse(read('public/circuits/' + id + '.json'));
const T = fitRunoff(buildTrack(c ? { name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours } : HARBOR), id === 'monaco' ? 1.8 : 11), N = T.N, line = raceLine(T);
const plan = proFrom(T, JSON.parse(read('public/circuits/pro/' + id + '.json'))); if (!plan) { console.log(id + ': no Pro plan that fits'); process.exit(1); }
const rec = rows.filter(r => r[C.phase] === 1), recEnd = rec[rec.length - 1][C.raceT];
console.log(`${file.split('/').pop()}: ${id}. The recorded player raced ${fmt(recEnd)} (driving level ${head.drive}); the Pro car's plan laps in ${fmt(plan.lap)}.`);
// the recorded player at a moment of the race
let ri = 0; const ghost = { s: 0, d: 0, vx: 0, x: 0 };
function recAt(t) { while (ri < rec.length - 1 && rec[ri + 1][C.raceT] <= t) ri++; const r = rec[ri]; ghost.s = r[C.s]; ghost.d = r[C.d]; ghost.vx = r[C.vx]; ghost.x = r[C.crossings]; return ghost; }

// kind: 'alone', 'rec' (against the recording) or 'car' (against the usual driver, with contact)
async function race(name, kind, late, laps, solo) {
  const rivals = await makeRivals(T, 11, line, ['pro'], xml), r = rivals.list[0], him = kind === 'car' ? await loadTorcs(T, 11, xml) : null, inp = {}, PACE = +(E.PACE || 0.93);
  rivals.setPro(plan); rivals.laps = laps; rivals.grid([kind === 'car' ? 1 : 0]); ri = 0;
  const wake = kind === 'rec' ? { DynGCg: { pos: { x: 0, y: 0, az: 0 } }, DynGC: { vel: { x: 0 } }, aero: { Cd: r.tc.sim.simu.aero.Cd } } : null; if (wake) r.tc.sim.simu.wake = [wake]; // the recorded car's slipstream, as the game gives the Pro car behind a player
  if (him) { const g = gridSlot(T, 0); him.place(g.s, g.d); r.tc.sim.simu.wake = [him.sim.simu]; him.sim.simu.wake = [r.tc.sim.simu]; }
  for (let k = 0; k < 500; k++) { rivals.step(him ? him.car : null, true, 0); if (him) him.step({}, true); }
  let t = 0, hisX = 0, sign = 0, held = 0, near = 0, touches = 0, same = 0, wasHit = false, off4 = 0, spun = false, done = false, gap = 0; const why = {}, events = [], speeds = kind === 'alone' ? new Float32Array(N) : null;
  while (t < 300 * laps && !done) {
    t += 0.002; const o = kind === 'rec' ? recAt(t) : him ? him.car : null;
    if (wake) { const i = Math.round(o.s / T.ds) % N; wake.DynGCg.pos.x = T.z[i] + T.nz[i] * o.d; wake.DynGCg.pos.y = T.x[i] + T.nx[i] * o.d; wake.DynGCg.pos.az = T.th[i]; wake.DynGC.vel.x = o.vx; }
    rivals.step(o, t < late, t);
    if (him) { him.step(him.autoInput(line.v, inp, PACE, line)); collideCars([r.tc, him]); if (him.car.prevS > T.len * 0.75 && him.car.s < T.len * 0.25 && him.car.vx > 0) hisX++; }
    const p = r.car; if (speeds && r.crossings >= 1) speeds[p.idx] = Math.max(speeds[p.idx], p.vx);
    if (p.grassWheels === 4) off4 += 0.002; if (Math.abs(Math.atan2(Math.sin(p.h - T.th[p.idx]), Math.cos(p.h - T.th[p.idx]))) > 2) spun = true;
    if (o && Math.round(t / 0.002) % 25 === 0) { // twenty times a second
      gap = raceDistance(T, r.crossings, p.s) - raceDistance(T, him ? hisX : o.x, o.s); const sg = Math.sign(gap), hit = him && Math.max(p.hit, him.car.hit) > 0.3;
      if (hit && !wasHit) touches++; wasHit = hit; if (!him && Math.abs(gap) < 4.6 && Math.abs(o.d - p.d) < 1.9 && t > late) same += 0.05;
      if (sign && sg && sg !== sign && t > 1) events.push(`${fmt(t)} at ${Math.round(p.s)} m: ${sg > 0 ? 'the PRO car passed' : 'the player passed'} (Pro ${kmh(p.vx)} km/h, player ${kmh(o.vx)} km/h, ${Math.abs(o.d - p.d).toFixed(1)} m apart sideways)`);
      if (sg) sign = sg;
      if (Math.abs(gap) < 12 && t > late + 4) { near += 0.05; if (solo && p.vx < 0.9 * solo[p.idx]) { held += 0.05; const w = r.why || (Math.abs(r.off) > 0.5 ? 'off its line in a bend' : 'other'); why[w] = (why[w] || 0) + 0.05; } }
      if (E.SHOW && Math.abs(gap) < 30 && t > late + 3 && Math.round(t / 0.002) % 250 === 0) console.log(`     ${fmt(t)}  Pro at ${String(Math.round(p.s)).padStart(4)} m, ${kmh(p.vx)} km/h (alone ${solo ? kmh(solo[p.idx]) : '?'}), ${r.off.toFixed(1)} m off its line, ${r.why || '-'} | player ${kmh(o.vx)} km/h, ${(o.d - p.d).toFixed(1)} m to its left | Pro ahead by ${gap.toFixed(1)} m`);
    }
    done = kind === 'rec' ? t >= recEnd - 0.05 : r.crossings >= laps + 1 || hisX >= laps + 1;
  }
  if (kind === 'alone') return speeds;
  console.log(`${name}: at the end (${fmt(t)}) ${gap > 0 ? 'the PRO car was ahead by ' : 'the player was ahead by '}${Math.abs(gap).toFixed(0)} m. Within 12 m of each other for ${near.toFixed(1)} s; the Pro car held under nine tenths of its own speed for ${held.toFixed(1)} s${held ? ' (' + Object.entries(why).map(([k, v]) => k + ' ' + v.toFixed(1) + ' s').join(', ') + ')' : ''}. ${him ? 'Hard touches ' + touches : 'In the same place ' + same.toFixed(1) + ' s'}, Pro spun ${spun ? 'YES' : 'no'}, Pro with all four wheels off ${off4.toFixed(1)} s.`);
  for (const e of events.slice(0, 12)) console.log('   ' + e);
}
const solo = await race('', 'alone', 0, 1);
await race('1. as it was driven (Pro on pole, the recorded player behind)', 'rec', 0, 1, solo);
const LATE = +(E.LATE || 1.2);
await race(`2. from behind (Pro leaves ${LATE} s late, against the recording)`, 'rec', LATE, 1, solo);
await race(`3. from behind, with contact (against the usual driver at ${E.PACE || 0.93}, ${E.LAPS || 3} laps)`, 'car', 0, +(E.LAPS || 3), solo);
