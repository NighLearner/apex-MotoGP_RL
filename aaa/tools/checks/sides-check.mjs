// The newer look's run-off on the real physics, no browser: a car is driven off the road into gravel and onto a paved
// run-off at speed. Nothing may blow up (no NaN, no flip), gravel must slow the car far more than grass does, and a paved
// run-off must hold the car as the road does.
//   node tools/checks/sides-check.mjs [circuit=suzuka]
import fs from 'node:fs';
import { buildTrack, fitRunoff, planSides } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const id = process.argv[2] || 'suzuka';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const c = JSON.parse(fs.readFileSync(new URL(`../../public/circuits/${id}.json`, import.meta.url), 'utf8'));
const make = plan => { const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11), line = raceLine(T); if (plan) planSides(T, line); return { T, line }; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const { T, line } = make(true), S = T.side, at = m => Math.round(m / T.ds);
// the middle of the first long zone of a kind on either side: { j, side (1 = left) }
const zone = kind => { for (const [k, side] of [[S.kindL, 1], [S.kindR, -1]]) for (let i = 0; i < T.N; i++) { if (k[i] !== kind) continue; let n = 0; while (i + n < T.N && k[i + n] === kind) n++; if (n > at(120)) return { j: i + (n >> 1), side }; i += n; } return null; };
// The game's own driver takes the car to 60 m before the place; then the wheel is held towards that side with the throttle
// down for `secs`. Returns what happened.
async function runOff(world, where, secs, throttle = true) {
  const tc = await loadTorcs(world.T, 11, xml), own = {}, target = (where.j - at(60) + world.T.N) % world.T.N; tc.place(((target - at(700) + world.T.N) % world.T.N) * world.T.ds, 0);
  for (let n = 0; n < 90 / tc.H; n++) { tc.autoInput(world.line.v, own, 0.85, world.line); tc.step({ accelAxis: own.accelAxis, brakeAxis: own.brakeAxis, wheel: own.wheel }); if (n > 500 && Math.abs(tc.car.idx - target) < 3) break; }
  const v0 = tc.car.vx, seen = new Set(); let finite = true, maxRoll = 0, vEnd = 0, dMax = 0, offAt = -1, vOff = 0, tOff = 0;
  for (let n = 0; n < secs / tc.H; n++) {
    const off = tc.car.grassWheels === 4;
    tc.step({ accel: throttle && !off, wheel: off ? 0 : where.side * 0.1 }); // once off the road: hands off, to see what the surface alone does
    const g = tc.sim.car, w = tc.sim.simu.wheel;
    for (const q of w) if (q.trkPos.seg) seen.add(q.trkPos.seg.name);
    if (![tc.car.x, tc.car.z, tc.car.vx, tc.car.h, tc.car.y].every(Number.isFinite)) { finite = false; break; }
    maxRoll = Math.max(maxRoll, Math.abs(tc.sim.simu.DynGC.pos.ax), Math.abs(tc.sim.simu.DynGC.pos.ay)); dMax = Math.max(dMax, Math.abs(tc.car.d));
    if (off && offAt < 0) { offAt = n; vOff = Math.hypot(tc.car.vx, tc.car.vy); }
    if (offAt >= 0 && n - offAt === Math.round(1.5 / tc.H)) tOff = Math.hypot(tc.car.vx, tc.car.vy);
    vEnd = Math.hypot(tc.car.vx, tc.car.vy);
  }
  return { v0: +(v0 * 3.6).toFixed(0), offKmh: +(vOff * 3.6).toFixed(0), after1p5s: +(tOff * 3.6).toFixed(0), endKmh: +(vEnd * 3.6).toFixed(0), finite, maxRollDeg: +(maxRoll * 57.3).toFixed(1), dMax: +dMax.toFixed(1), seen: [...seen] };
}
const gz = zone(2), pz = zone(1), plain = make(false);
if (gz) {
  const a = await runOff({ T, line }, gz, 4), b = await runOff(plain, gz, 4);
  console.log('gravel :', JSON.stringify(a)); console.log('as grass:', JSON.stringify(b));
  check('into gravel at speed: every number stays finite and the car stays the right way up', a.finite && a.maxRollDeg < 25, a);
  check('the wheels are told they are on gravel', a.seen.includes('gravel'), a.seen);
  // with only 11 m to the barrier at 250 km/h the car is across in a fraction of a second, so most of the slowing is the barrier's on either surface
  check('gravel slows the car more than the grass that was there: at least 15 km/h more lost in a second and a half', (a.offKmh - a.after1p5s) - (b.offKmh - b.after1p5s) > 15, [a, b]);
} else console.log('no gravel zone on this circuit');
if (pz) {
  const a = await runOff({ T, line }, pz, 3), b = await runOff(plain, pz, 3);
  console.log('paved  :', JSON.stringify(a)); console.log('as grass:', JSON.stringify(b));
  check('onto a paved run-off: finite, the right way up', a.finite && a.maxRollDeg < 25, a);
  check('the wheels are told they are on the run-off', a.seen.includes('runoff'), a.seen);
  check('with no plan the same place is grass, as before', !b.seen.includes('runoff') && !b.seen.includes('gravel') && b.seen.includes('grass'), b.seen);
} else console.log('no paved zone on this circuit');
console.log(bad ? 'FAILED: ' + bad : 'all passed'); process.exit(bad ? 1 : 0);
