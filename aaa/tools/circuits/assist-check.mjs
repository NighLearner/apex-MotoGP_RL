// Does the driving help let a careless driver finish laps? A pretend beginner on a keyboard: the throttle is held down
// all the time and the brake is never used for a corner. The steering keys are tapped towards the middle of the road
// ahead, in longer taps the further off the aim is. Stopped for 2 s, it backs up for 2 s, as a person would.
// 5 minutes each at the game's three driving levels: Pro (no help), Standard (the car brakes for corners and the steering
// is steadied) and Beginner (the same, braking earlier, on grass that is easy to drive over).
//   node assist-check.mjs [id ...]
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../public/torcs/' + (process.env.CAR_XML || 'apex-f1.xml'), import.meta.url), 'utf8');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos'];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0');
for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), id === 'monaco' ? 1.8 : 11), line = raceLine(T);
  // the three driving levels of the game (DRIVE in main.js): braking help, how early it brakes, steadied steering, easy grass
  for (const [name, brake, steer, pace, grass, hands] of [['Pro (no help)', false, 0, 0.9, false, true], ['Standard', true, 1, 1, false, true], ['Beginner', true, 1, 0.82, true, true]]) {
    const tc = await loadTorcs(T, 11, xml), car = tc.car, inp = {}; tc.easyGrass(grass); tc.place(T.len - 26, 0);
    let t = 0, laps = [], lapStart = -1, off = 0, hits = 0, stuck = 0, still = 0, back = 0;
    for (let n = 0; n < 300 / tc.H; n++) {
      const j = (car.idx + Math.round((10 + Math.max(0, car.vx) * 0.35) / T.ds)) % T.N, aim = wrap(Math.atan2(T.x[j] - car.x, T.z[j] - car.z) - car.h);
      const tap = Math.min(1, Math.abs(aim) / 0.22) > (n % 60) / 60; // a tap's length out of every 0.12 s
      still = Math.hypot(car.vx, car.vy) < 1 && back <= 0 ? still + tc.H : 0; if (still > 2) { back = 2; still = 0; } back -= tc.H;
      inp.wheel = inp.steer = inp.accelAxis = inp.brakeAxis = undefined; inp.accel = back <= 0; inp.brake = back > 0; inp.left = hands && back <= 0 && aim > 0.015 && tap; inp.right = hands && back <= 0 && aim < -0.015 && tap;
      inp.help = brake || steer ? { line, brake, steer, pace, keys: steer === 1 && process.env.OLDKEYS !== '1' } : null;
      tc.step(inp); t += tc.H;
      if (car.grassWheels === 4) off += tc.H; if (car.hit > 0.3) hits++; if (Math.hypot(car.vx, car.vy) < 1) stuck += tc.H;
      if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (lapStart >= 0) laps.push(t - lapStart); lapStart = t; }
    }
    console.log(`${id.padEnd(11)} ${name.padEnd(14)} laps ${String(laps.length).padStart(2)} ${laps.length ? '(best ' + fmt(Math.min(...laps)) + ')' : ''.padEnd(13)} | off the road ${off.toFixed(0).padStart(3)} s | against a barrier ${(hits * tc.H).toFixed(0).padStart(3)} s | stopped ${stuck.toFixed(0).padStart(3)} s`);
  }
}
