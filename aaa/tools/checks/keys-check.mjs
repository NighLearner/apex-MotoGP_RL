// Steering and braking on keys (keySteer in src/torcsCar.js), on the real physics, no browser.
// The game's own driver takes the car to a straight and to a bend at Monza; there the keys take over for a moment.
//   node tools/checks/keys-check.mjs
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11), line = raceLine(T);
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const wheel = tc => tc.sim.car.ctrl.steer, HELP = { line, brake: false, steer: 1, pace: 1, keys: true };
// drive on the game's own driver until `where(car)` says stop (or 120 s pass); returns the car
async function driveTo(where, sens) {
  const tc = await loadTorcs(T, 11, xml), own = {}; if (sens) tc.setSens(sens, 1.25); tc.place(T.len - 26, 0);
  for (let n = 0; n < 120 / tc.H && !(n > 2000 && where(tc.car)); n++) { tc.autoInput(line.v, own, 0.8, line); tc.step({ accelAxis: own.accelAxis, brakeAxis: own.brakeAxis, wheel: own.wheel }); }
  return tc;
}
const hold = (tc, inp, secs) => { for (let n = 0; n < secs / tc.H; n++) tc.step({ accel: true, ...inp }); };
const straight = car => Math.abs(T.k[car.idx]) < 0.0003 && Math.abs(T.k[(car.idx + 40) % T.N]) < 0.0003 && car.vx > 50 && Math.abs(car.d) < 2;
const leftBend = car => T.k[(car.idx + Math.round((4 + car.vx * 0.25) / T.ds)) % T.N] > 0.006 && car.vx > 25;

// on a straight
let tc = await driveTo(straight); const v = tc.car.vx;
hold(tc, { left: true, help: HELP }, 0.25); const gentle = wheel(tc);
check('on a straight a held key gives a gentle lock at once: a small share of the wheel', gentle > 0.005 && gentle < 0.12, { gentle, kmh: Math.round(v * 3.6) });
hold(tc, { help: HELP }, 0.2); check('the wheel eases straight within a fifth of a second of the key coming up', Math.abs(wheel(tc)) < 0.01, wheel(tc));
tc = await driveTo(straight); hold(tc, { right: true, help: HELP }, 0.25);
check('the other key steers the other way by as much', Math.abs(wheel(tc) + gentle) < 0.02, [wheel(tc), gentle]);
tc = await driveTo(straight); hold(tc, { left: true, help: HELP }, 0.25); const short = wheel(tc); hold(tc, { left: true, help: HELP }, 0.45);
check('held on, it winds on: more lock after 0.7 s than after 0.25 s', wheel(tc) > short * 1.15, [short, wheel(tc)]); // read before the car starts to slide: a slide is met with opposite lock
tc = await driveTo(straight, 2); hold(tc, { left: true, help: HELP }, 0.25);
check('the Keyboard steering setting at Very fast gives a bigger gentle lock', wheel(tc) > gentle * 1.5, [gentle, wheel(tc)]);
tc = await driveTo(straight, 0.5); hold(tc, { left: true, help: HELP }, 0.25);
check('and at Very slow a smaller one', wheel(tc) < gentle * 0.7, [gentle, wheel(tc)]);

// in a left-hand bend
tc = await driveTo(leftBend); const sim = tc.sim.simu, lock = sim.steer.steerLock, wb = sim.wheel[0].staticPos.x - sim.wheel[2].staticPos.x;
hold(tc, { left: true, help: HELP }, 0.25); const inBend = wheel(tc);
const j = (tc.car.idx + Math.round((4 + tc.car.vx * 0.25) / T.ds)) % T.N, need = Math.atan(wb * T.k[j]) / lock; // what the road a quarter of a second ahead of where the car now is asks for
check('in a bend a key held towards it gives about the lock the bend needs', inBend > need * 0.7 && inBend < need * 1.7, { need: +need.toFixed(3), got: +inBend.toFixed(3), kmh: Math.round(tc.car.vx * 3.6) });
tc = await driveTo(leftBend); hold(tc, { right: true, help: HELP }, 0.25);
check('a key held against the bend gives only the gentle lock', wheel(tc) < 0 && Math.abs(wheel(tc)) < inBend, [wheel(tc), inBend]);
tc = await driveTo(leftBend); for (let n = 0; n < 0.3 / tc.H; n++) tc.step({ left: true, brake: true, help: HELP }); const eased = tc.sim.car.ctrl.brakeCmd;
check('the brake key in a bend gives part of the brake, never less than a third', eased >= 0.33 && eased < 0.99, eased);
tc = await driveTo(straight); for (let n = 0; n < 0.3 / tc.H; n++) tc.step({ brake: true, help: HELP });
const t3 = await driveTo(straight); for (let n = 0; n < 0.3 / t3.H; n++) t3.step({ brake: true, help: { ...HELP, keys: false } });
check('the brake key on a straight is left as it was, and is more than in the bend', Math.abs(tc.sim.car.ctrl.brakeCmd - t3.sim.car.ctrl.brakeCmd) < 1e-6 && tc.sim.car.ctrl.brakeCmd > eased, [tc.sim.car.ctrl.brakeCmd, t3.sim.car.ctrl.brakeCmd, eased]);

// what it must leave alone
tc = await driveTo(straight); hold(tc, { steer: 0.5, help: HELP }, 0.25); const stick = wheel(tc);
const t2 = await driveTo(straight); hold(t2, { steer: 0.5, help: { ...HELP, keys: false } }, 0.25);
check('a stick is read as before', Math.abs(stick - wheel(t2)) < 1e-6 && stick !== 0, [stick, wheel(t2)]);
tc = await driveTo(straight); hold(tc, { left: true, help: null }, 0.25); const pro = wheel(tc);
check('with no help (the Pro level) the keys are TORCS\'s own: the wheel winds on faster than the gentle lock', pro > gentle * 2, [pro, gentle]);
hold(tc, { help: null }, 0.01); check('and snaps straight when the key comes up', wheel(tc) === 0, wheel(tc));
console.log(bad ? 'FAILED: ' + bad : 'all passed'); process.exit(bad ? 1 : 0);
