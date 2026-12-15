// Do the AI cars race each other? A race of AI cars on the game's own physics and rules, with the slipstream linked
// and contact on as in the game, and every change of place counted.
//   node tools/circuits/overtake-check.mjs [circuit=monza] [cars=10] [laps=5]
//   PRO=1: the top level (the plan practised for the circuit). LEVEL=0.9: another level. SEED=3: another draw of who is quick.
//   ORDER=grid: the quickest on pole and the slowest last (how it was before; then nobody has anybody to pass).
//   ME=0.93: the pace of the stand-in player that starts last (the game's usual driver); ME=none: no stand-in.
// Counted from 15 s after the lights (the start is a scramble): an overtake = two cars within 40 m changing places;
// it "stuck" if the passed car did not take the place back within 10 s. Also: how far each car came from where it
// started, cars off the road and spins.
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
import { makeRivals, gridSlot, raceDistance } from '../../src/rivals.js';
import { collideCars } from '../../src/contact.js';
import { proFrom } from '../../src/pro.js';
const E = process.env, [id = 'monza', nArg = '10', lapsArg = '5'] = process.argv.slice(2), n = +nArg, LAPS = +lapsArg, ME = E.ME === 'none' ? 0 : +(E.ME || 0.93);
{ let s = (+(E.SEED || 1)) * 2654435761 >>> 0; Math.random = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; } // the same draw every run
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8'), xml = read('../../public/torcs/apex-f1.xml'), c = JSON.parse(read('../../public/circuits/' + id + '.json'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), id === 'monaco' ? 1.8 : 11), line = raceLine(T);
const rivals = await makeRivals(T, 11, line, Array.from({ length: n }, (_, k) => 'car' + (k + 1)), xml);
const me = ME ? await loadTorcs(T, 11, xml) : null; if (me) { const g = gridSlot(T, n); me.place(g.s, g.d); }
if (E.LEVEL) rivals.level = +E.LEVEL; if (E.ORDER) rivals.order = E.ORDER;
if (E.PRO) { const plan = proFrom(T, JSON.parse(read('../../public/circuits/pro/' + id + '.json'))); if (!plan) { console.log(id + ': no practised plan that fits'); process.exit(1); } rivals.setPro(plan); }
rivals.grid(rivals.list.map((_, k) => k));
const everyone = [...rivals.list.map(r => r.tc), ...(me ? [me] : [])], sims = everyone.map(t => t.sim.simu); for (const s of sims) s.wake = sims.filter(o => o !== s);
const names = [...rivals.list.map(r => r.id), ...(me ? ['PLAYER'] : [])], N = names.length;
let t = 0, meCross = 0, off = 0, prev = null; const meInp = {}, spun = new Set(), events = [];
const dist = () => [...rivals.list.map(r => raceDistance(T, r.crossings, r.car.s)), ...(me ? [raceDistance(T, meCross, me.car.s)] : [])];
for (let k = 0; k < 500; k++) { rivals.step(me ? me.car : null, true, 0); if (me) me.step({}, true); }
while (t < 2400 && rivals.list.some(r => r.crossings < LAPS + 1)) {
  t += 0.002; rivals.step(me ? me.car : null, false, t);
  if (me) { me.step(me.autoInput(line.v, meInp, ME, line)); if (me.car.prevS > T.len * 0.75 && me.car.s < T.len * 0.25 && me.car.vx > 0) meCross++; }
  collideCars(everyone);
  if (Math.round(t / 0.002) % 100 === 0) { // five times a second
    const d = dist();
    everyone.forEach((x, a) => { const cc = x.car; if (cc.grassWheels === 4) off += 0.2; if (Math.abs(Math.atan2(Math.sin(cc.h - T.th[cc.idx]), Math.cos(cc.h - T.th[cc.idx]))) > 2) spun.add(a); });
    if (prev && t > 15) for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) if ((prev[a] - prev[b]) * (d[a] - d[b]) < 0 && Math.abs(d[a] - d[b]) < 40) events.push(d[a] > d[b] ? [t, a, b] : [t, b, a]); // [when, who got by, whom]
    prev = d;
  }
}
const stuck = events.filter(([at, a, b]) => !events.some(([t2, a2, b2]) => a2 === b && b2 === a && t2 > at && t2 <= at + 10));
const order = dist().map((d, k) => [d, k]).sort((x, y) => y[0] - x[0]).map(x => x[1]), place = k => order.indexOf(k) + 1;
const ai = stuck.filter(([, a, b]) => a < n && b < n).length, quick = rivals.list.map((r, k) => [r.pace, k]).sort((x, y) => y[0] - x[0])[0][1];
console.log(`${id} ${E.PRO ? 'Pro' : 'level ' + (E.LEVEL || 1)}, ${n} AI cars${me ? ' + a stand-in at ' + ME : ''}, ${LAPS} laps (${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}): ${events.length} overtakes, ${stuck.length} that stuck (${ai} between AI cars) | the quickest car started ${quick + 1} and finished ${place(quick)} | off the road ${off.toFixed(0)} car s, spun ${spun.size}, finished ${rivals.list.filter(r => r.crossings >= LAPS + 1).length} of ${n}`);
if (E.SHOW) { console.log('   pace by grid place: ' + rivals.list.map(r => r.pace.toFixed(3)).join(' ')); console.log('   finish: ' + order.map(k => names[k]).join(' ')); console.log('   stuck: ' + stuck.slice(0, 24).map(([at, a, b]) => `${Math.round(at)}s ${names[a]}>${names[b]}`).join(', ')); }
