// Where do players lose the car? Test drivers on the real physics, at each driving level, five minutes a circuit, and for
// every slide (the car moving more than 8 degrees away from where it points, above 50 km/h) what the driver was doing
// when it began: on the throttle, braking or coasting; and whether it ended in a spin.
// Drivers:
//   pad    : a controller, used well (the game's own driver at 97% of the ideal pace: gradual throttle and brake)
//   eager  : a controller, but the throttle squeezed fully as soon as the corner opens (a common human habit)
//   keys   : a keyboard, sensible: brakes where it should, holds the steering key until the car points right
//   rough  : a keyboard, never brakes, throttle held (the careless player)
//   flick  : a controller, but the stick pushed all the way to one side to turn, as people do with a thumb
//   late   : a keyboard, sensible, but brakes late (aims for 8% more speed than the ideal lap everywhere)
//   node tools/circuits/slide-check.mjs [circuit ...]      (default: monza suzuka imola)
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['monza', 'suzuka', 'imola'];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
// the driving levels as the game sets them (DRIVE in src/main.js)
const LEVELS = [['Pro', null], ['Standard', { brake: true, steer: 1, pace: 1 }], ['Beginner', { brake: true, steer: 1, pace: 0.82, grass: true }]];
const DRIVERS = (process.env.WHO || 'pad,eager,keys,rough').split(','), SECS = +(process.env.SECS || 300), SLIP = 8 * Math.PI / 180;
const total = {};
for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), id === 'monaco' ? 1.8 : 11), line = raceLine(T);
  for (const [level, help] of LEVELS) for (const who of DRIVERS) {
    const tc = await loadTorcs(T, 11, xml), car = tc.car, inp = {}, own = {}; tc.easyGrass(!!(help && help.grass)); tc.place(T.len - 26, 0);
    let still = 0, back = 0, press = 0, sliding = 0, slideFrom = '', spun = false;
    const r = { slides: 0, slideSecs: 0, spins: 0, from: { throttle: 0, braking: 0, coasting: 0 }, spunFrom: { throttle: 0, braking: 0, coasting: 0 }, offSecs: 0, laps: 0 };
    for (let n = 0; n < SECS / tc.H; n++) {
      inp.wheel = inp.steer = inp.accelAxis = inp.brakeAxis = undefined; inp.accel = inp.brake = inp.left = inp.right = false;
      tc.autoInput(line.v, own, who === 'pad' || who === 'eager' || who === 'flick' ? 0.97 : who === 'late' ? 1.08 : 0.9, line);
      still = Math.hypot(car.vx, car.vy) < 1 && back <= 0 ? still + tc.H : 0; if (still > 2) { back = 2; still = 0; } back -= tc.H;
      if (who === 'pad' || who === 'eager' || who === 'flick') {
        if (who === 'flick') inp.steer = Math.abs(own.wheel) > 0.08 ? -Math.sign(own.wheel) : 0; else inp.wheel = own.wheel; inp.brakeAxis = own.brakeAxis; // flick: the stick as the game reads it (+ = right), so the steering help sees it
        inp.accelAxis = who === 'eager' && (own.accelAxis || 0) > 0.15 && !(own.brakeAxis > 0) ? 1 : own.accelAxis;
        if (back > 0) { inp.accelAxis = 0; inp.brakeAxis = 1; }
      } else {
        const j = (car.idx + Math.round((10 + Math.max(0, car.vx) * 0.35) / T.ds)) % T.N, aim = wrap(Math.atan2(T.x[j] - car.x, T.z[j] - car.z) - car.h);
        if (n % 50 === 0) press = aim > 0.03 ? 1 : aim < -0.03 ? -1 : 0;
        const rough = who === 'rough';
        inp.accel = back <= 0 && (rough || (own.accelAxis || 0) > 0.25); inp.brake = back > 0 || (!rough && (own.brakeAxis || 0) > 0.15); inp.left = back <= 0 && press > 0; inp.right = back <= 0 && press < 0;
      }
      inp.help = help ? { line, brake: help.brake, steer: help.steer, pace: help.pace, keys: help.steer === 1 } : null;
      const doing = (inp.brake || (inp.brakeAxis || 0) > 0.1) ? 'braking' : (inp.accel || (inp.accelAxis || 0) > 0.3) ? 'throttle' : 'coasting';
      const prevS = car.s; tc.step(inp);
      if (prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) r.laps++;
      if (car.grassWheels === 4) r.offSecs += tc.H;
      const fast = car.vx > 50 / 3.6, slip = Math.abs(Math.atan2(car.vy, Math.max(1, car.vx)));
      if (fast && slip > SLIP) { if (!sliding) { r.slides++; slideFrom = doing; r.from[doing]++; } sliding += tc.H; r.slideSecs += tc.H; } else if (slip < SLIP * 0.6 || !fast) sliding = 0;
      const turned = Math.abs(wrap(car.h - T.th[car.idx])) > 1.6; if (turned && !spun) { r.spins++; r.spunFrom[slideFrom || doing]++; } spun = turned;
    }
    const k = level + ' / ' + who, a = total[k] || (total[k] = { slides: 0, slideSecs: 0, spins: 0, from: { throttle: 0, braking: 0, coasting: 0 }, spunFrom: { throttle: 0, braking: 0, coasting: 0 }, offSecs: 0, laps: 0 });
    for (const f of ['slides', 'slideSecs', 'spins', 'offSecs', 'laps']) a[f] += r[f]; for (const f in r.from) { a.from[f] += r.from[f]; a.spunFrom[f] += r.spunFrom[f]; }
    console.log(`${id.padEnd(8)} ${k.padEnd(18)} laps ${String(r.laps).padStart(2)}  slides ${String(r.slides).padStart(3)} (throttle ${r.from.throttle}, braking ${r.from.braking}, coasting ${r.from.coasting})  sliding ${r.slideSecs.toFixed(0).padStart(3)} s  spins ${r.spins}  off road ${r.offSecs.toFixed(0)} s`);
  }
}
console.log('\nall circuits together, per lap:');
for (const [k, a] of Object.entries(total)) { const l = Math.max(1, a.laps); console.log(`${k.padEnd(18)} slides ${(a.slides / l).toFixed(1).padStart(4)} a lap (throttle ${a.from.throttle}, braking ${a.from.braking}, coasting ${a.from.coasting})  spins ${a.spins} (after throttle ${a.spunFrom.throttle}, braking ${a.spunFrom.braking}, coasting ${a.spunFrom.coasting})  laps ${a.laps}`); }
