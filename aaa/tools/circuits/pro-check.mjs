// The top level of opponents ("Pro", src/pro.js) on every circuit, with no browser: is there a practised plan, does it
// still fit the circuit as the game builds it, and does one Pro car on its own lap as the file says, without leaving
// the road, touching a barrier or spinning, and quicker than the board's best lap it was made to beat (with the help the file gives its car)? Beside it, the lap of the usual driver at full pace (Hard), for the difference.
//   node tools/circuits/pro-check.mjs [id ...]        (default: every circuit in public/circuits/index.json)
// A circuit whose shape has changed fails here: run tools/circuits/practice.mjs <id> for it again.
import fs from 'node:fs';
import { HARBOR, buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
import { proFrom } from '../../src/pro.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const all = JSON.parse(fs.readFileSync(new URL('../../public/circuits/index.json', import.meta.url), 'utf8')).circuits.map(c => c.id);
const ids = process.argv.slice(2).length ? process.argv.slice(2) : all, RUNOFF = { monaco: 1.8 }, NONE = ['shanghai']; // NONE: practice found no lap without trouble there; Pro drives it as Hard
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
let bad = 0; const fail = m => { console.log('FAIL ' + m); bad++; };
check('a plan made for another circuit is refused', (() => { const T = track('monza'), f = file('spa'); return proFrom(T, f) === null && proFrom(T, null) === null && proFrom(T, { ...file('monza'), sum: 1 }) === null; })());
function check(name, ok) { if (ok) console.log('ok   ' + name); else fail(name); }
function track(id) { if (id === 'harbor') return fitRunoff(buildTrack(HARBOR), 11); const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8')); return fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), RUNOFF[id] || 11); } // harbor: the test circuit built into the game (not in the list, so only checked when named)
function file(id) { const f = new URL('../../public/circuits/pro/' + id + '.json', import.meta.url); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }
// from 500 m before the line: one lap to get up to speed, then the timed lap (the tank stays full, as in the game)
async function lap(T, prof, path, lane, help) {
  const tc = await loadTorcs(T, 11, xml), car = tc.car, inp = {}; tc.works(help); tc.place(T.len - 500, path.d[Math.round((T.len - 500) / T.ds) % T.N]);
  let t = 0, start = -1, n = 0, off = 0, hits = 0, spun = false;
  for (let k = 0; k < 1300 / tc.H; k++) {
    tc.step(tc.autoInput(prof, inp, 1, path, lane)); t += tc.H;
    if (n >= 2) { if (car.grassWheels === 4) off += tc.H; if (car.hit > 0.3) hits++; if (Math.abs(Math.atan2(Math.sin(car.h - T.th[car.idx]), Math.cos(car.h - T.th[car.idx]))) > 2) spun = true; }
    if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (++n === 3) return { time: t - start, off, hits, spun }; start = t; if (n === 1) { off = 0; hits = 0; } }
  }
  return { time: 0, off, hits, spun };
}
let sumPro = 0, sumHard = 0, boards = 0, beaten = 0;
for (const id of ids) {
  const T = track(id), f = file(id), plan = proFrom(T, f);
  if (!plan) { if (NONE.includes(id) && !f) console.log(`ok   ${id.padEnd(12)} has no practised plan: Pro drives it as Hard`); else fail(`${id}: ${f ? 'the practised plan no longer fits the circuit' : 'no practised plan'}`); continue; }
  const line = raceLine(T), pro = await lap(T, plan.v, plan.line, { off: 0, cap: Infinity, pro: true }, plan.help), hard = await lap(T, line.v, line, null);
  const beats = f.beats ? pro.time < f.beats : true; if (f.beats) { boards++; if (beats) beaten++; }
  const ok = pro.time > 0 && Math.abs(pro.time - f.lap) < 0.6 && pro.off === 0 && pro.hits === 0 && !pro.spun && pro.time < hard.time && beats;
  sumPro += pro.time; sumHard += hard.time;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(12)} Pro ${fmt(pro.time)} (file says ${fmt(f.lap)}) | Hard ${fmt(hard.time)} | Pro quicker by ${(hard.time - pro.time).toFixed(2)} s (${((1 - pro.time / hard.time) * 100).toFixed(1)}%)${f.beats ? ` | board's best ${fmt(f.beats)}: ${beats ? 'beaten by ' + (f.beats - pro.time).toFixed(2) + ' s' : 'NOT beaten'}` : ''}${plan.help ? ' | help: ' + JSON.stringify(plan.help) : ' | the plain car'}${pro.off || pro.hits || pro.spun ? ` | off the road ${pro.off.toFixed(1)} s, barrier ${pro.hits}, spun ${pro.spun}` : ''}`);
  if (!ok) bad++;
}
if (sumHard) console.log(`over these circuits Pro is ${((1 - sumPro / sumHard) * 100).toFixed(1)}% quicker than Hard` + (boards ? `; it beats the board's best lap (as it stood when the plan was made) on ${beaten} of ${boards}` : ''));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
