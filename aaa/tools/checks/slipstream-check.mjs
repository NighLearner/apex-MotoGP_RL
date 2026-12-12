// Slipstream (TORCS's own rule, torcs/aero.js), with no browser: two of the game's cars on Monza's start straight, one
// 20 m behind the other, both flat out from a standstill. Without being told of each other they keep their gap; told of
// each other, the car behind meets less air, goes faster and closes up. Also: a car alongside gets no tow, and a slow
// car gives none.
//   node tools/checks/slipstream-check.mjs
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8'), c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11), H = 0.002;
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const gap = (a, b) => Math.hypot(a.car.x - b.car.x, a.car.z - b.car.z), kmh = t => t.car.vx * 3.6;
// lead 20 m ahead of the follower (side = metres to one side of it), both flat out for `secs`; linked = told of each other
async function run(linked, secs, side = 0, leadThrottle = true) {
  const lead = await loadTorcs(T, 11, xml, { skillLevel: 0 }), follow = await loadTorcs(T, 11, xml, { skillLevel: 0 });
  const s0 = 40; lead.place(s0 + (side ? 0 : 20), side); follow.place(s0, 0);
  if (linked) { lead.sim.simu.wake = [follow.sim.simu]; follow.sim.simu.wake = [lead.sim.simu]; }
  const g0 = gap(lead, follow), log = []; let least = 1, leastLead = 1;
  for (let n = 1; n <= secs / H; n++) {
    lead.step({ accel: leadThrottle }); follow.step({ accel: true });
    if (follow.car.vx > 55) { least = Math.min(least, follow.sim.simu.dragK); leastLead = Math.min(leastLead, lead.sim.simu.dragK); }
    if (n % (1 / H) === 0) log.push({ t: n * H, lead: Math.round(kmh(lead)), follow: Math.round(kmh(follow)), gap: +gap(lead, follow).toFixed(1), air: +follow.sim.simu.dragK.toFixed(2) });
    if (gap(lead, follow) < 6) break; // about to touch: far enough
  }
  return { g0, g1: gap(lead, follow), vLead: kmh(lead), vFollow: kmh(follow), least, leastLead, log };
}
const alone = await run(false, 8), tow = await run(true, 8);
console.log('not linked:', JSON.stringify(alone.log.slice(-3))); console.log('linked:    ', JSON.stringify(tow.log));
check('two cars not told of each other keep their gap (within 1.5 m over 8 s) and meet clean air', Math.abs(alone.g1 - alone.g0) < 1.5 && alone.least === 1, [alone.g0, alone.g1, alone.least]);
check('told of each other: the car behind meets less air above 200 km/h', tow.least < 0.9 && tow.least > 0.2, tow.least);
check('and closes the gap by more than 5 m in the same time', tow.g0 - tow.g1 > 5, [tow.g0, tow.g1]);
check('the car in front gets a little help too, but far less (TORCS: at most 15%)', tow.leastLead < 1 && tow.leastLead >= 0.85 && tow.leastLead > tow.least, [tow.leastLead, tow.least]);
// the game's own rule on top of TORCS's: no tow below 110 km/h, the whole of it from 170 km/h
const low = tow.log.filter(r => r.follow < 108), mid = tow.log.filter(r => r.follow > 112 && r.follow < 168), high = tow.log.filter(r => r.follow > 185);
check('below 110 km/h the car behind meets the same air as a car alone', low.length > 1 && low.every(r => r.air === 1), low);
check('between 110 and 170 km/h the tow comes in, and above it is there in full', mid.every(r => r.air < 1) && high.filter(r => r.air < 0.9).length >= 2, [mid, high]);
const beside = await run(true, 7, 4);
check('a car 4 m to the side, level with it, gets no tow', beside.least === 1 && beside.leastLead === 1, [beside.least, beside.leastLead]);
const slow = await run(true, 6, 0, false); // the car in front never moves
check('a car standing still gives no tow', slow.least === 1, slow.least);
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
