// How much does the driving help get in the way of someone who can drive, and how much does it save someone who cannot?
// Two pretend drivers, on the real physics, under each kind of help:
//   - a good driver: brakes and steers properly at 97% of the ideal pace (the game's own driver gives the inputs).
//     The help should cost this driver nothing; what it costs is the "too guiding" a player feels.
//   - a careless driver (the one in assist-check.mjs): throttle held down, never brakes, taps the steering keys.
//   - a keyboard driver who knows the track: brakes and lifts where the good driver does, but with keys, so the
//     throttle and the brake are all or nothing and the steering is taps. What is left of the gap to the good driver
//     is what a keyboard costs.
// Kinds of help: none; the braking help at three settings of how early it brakes (pace: 0.82 is the Beginner level's,
// 0.9 the Standard level's, 1.0 would brake only where the ideal lap itself brakes); and steadied steering alone.
//   node tools/circuits/level-feel.mjs [id ...]        (default: monza suzuka)
import fs from 'node:fs';
import { buildTrack, fitRunoff, planSides, gravelTraps } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../public/torcs/' + (process.env.CAR_XML || 'apex-f1.xml'), import.meta.url), 'utf8');
const FLICK = !!process.env.FLICK; // FLICK=1: also count front-wheel flicks, the wobble (12 Dec)
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['monza', 'suzuka'];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0');
const HELPS = [['no help (Pro)', false, 0, 0.9, false], ['Beginner now: brakes at 0.82', true, 1, 0.82, true], ['Standard now: brakes at 0.90', true, 1, 0.9, false], ['brakes at 0.86, easy grass', true, 1, 0.86, true], ['brakes at 1.00, steadied', true, 1, 1.0, false], ['steadied steering only', false, 1, 0.9, false]];
for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), id === 'monaco' ? 1.8 : 11), line = raceLine(T); if (process.env.LOOK2) planSides(T, line); else if (!process.env.NOGRAVEL) gravelTraps(T, line); // LOOK2=1: with the newer look's paved run-off and gravel beside the road
  console.log(id);
  for (const [name, brake, steer, pace, grass] of HELPS.filter((h, i) => !process.env.HELP || process.env.HELP.split(",").includes(String(i)))) {
    const out = [];
    for (const who of (process.env.WHO || 'good,careless,keys').split(',')) {
      const tc = await loadTorcs(T, 11, xml), car = tc.car, inp = {}, own = {}; tc.easyGrass(grass); tc.place(T.len - 26, 0);
      let offs = 0, wasOff = false, offT = 0, stuckT = 0, puts = 0; let t = 0, laps = [], lapStart = -1, off = 0, still = 0, back = 0, cut = 0, spins = 0, spun = false; // cut = seconds the help had the brake on while the driver wanted throttle
      let fa = 0, fb = 0; const fN = [0, 0, 0], fF = [0, 0, 0];
      let press = 0; const KEYS2 = process.env.OLDKEYS !== '1'; // the game's own steering and braking on keys (torcsCar.js keySteer); OLDKEYS=1: TORCS's // press = the steering key a hold-the-key driver has down
      for (let n = 0; n < 300 / tc.H; n++) {
        inp.wheel = inp.steer = inp.accelAxis = inp.brakeAxis = undefined; inp.accel = inp.brake = inp.left = inp.right = false;
        if (who === 'good') { tc.autoInput(line.v, own, 0.97, line); inp.accelAxis = own.accelAxis; inp.brakeAxis = own.brakeAxis; inp.wheel = own.wheel; }
        else if (who === 'hold' || who === 'holdcareless') { // steers by holding a key down, as people do: looks every tenth of a second, and keeps the key down until the car points where it should
          tc.autoInput(line.v, own, 0.9, line);
          const j = (car.idx + Math.round((10 + Math.max(0, car.vx) * 0.35) / T.ds)) % T.N, aim = wrap(Math.atan2(T.x[j] - car.x, T.z[j] - car.z) - car.h);
          if (n % 50 === 0) press = aim > 0.03 ? 1 : aim < -0.03 ? -1 : 0;
          still = Math.hypot(car.vx, car.vy) < 1 && back <= 0 ? still + tc.H : 0; if (still > 2) { back = 2; still = 0; } back -= tc.H;
          const careless = who === 'holdcareless';
          inp.accel = back <= 0 && (careless || (own.accelAxis || 0) > 0.25); inp.brake = back > 0 || (!careless && (own.brakeAxis || 0) > 0.15); inp.left = back <= 0 && press > 0; inp.right = back <= 0 && press < 0;
        }
        else if (who === 'keys') { // the good driver's choices, pressed on keys
          tc.autoInput(line.v, own, 0.9, line); // when to brake and when to be on the throttle: the good driver's, a little cautious; the steering is the careless driver's taps towards the road ahead
          const j = (car.idx + Math.round((10 + Math.max(0, car.vx) * 0.35) / T.ds)) % T.N, aim = wrap(Math.atan2(T.x[j] - car.x, T.z[j] - car.z) - car.h), tap = Math.min(1, Math.abs(aim) / 0.22) > (n % 60) / 60;
          still = Math.hypot(car.vx, car.vy) < 1 && back <= 0 ? still + tc.H : 0; if (still > 2) { back = 2; still = 0; } back -= tc.H;
          inp.accel = back <= 0 && (own.accelAxis || 0) > 0.25; inp.brake = back > 0 || (own.brakeAxis || 0) > 0.15; inp.left = back <= 0 && aim > 0.015 && tap; inp.right = back <= 0 && aim < -0.015 && tap;
        }
        else {
          const j = (car.idx + Math.round((10 + Math.max(0, car.vx) * 0.35) / T.ds)) % T.N, aim = wrap(Math.atan2(T.x[j] - car.x, T.z[j] - car.z) - car.h), tap = Math.min(1, Math.abs(aim) / 0.22) > (n % 60) / 60;
          still = Math.hypot(car.vx, car.vy) < 1 && back <= 0 ? still + tc.H : 0; if (still > 2) { back = 2; still = 0; } back -= tc.H;
          inp.accel = back <= 0; inp.brake = back > 0; inp.left = back <= 0 && aim > 0.015 && tap; inp.right = back <= 0 && aim < -0.015 && tap;
        }
        const wanted = who === 'good' ? (inp.accelAxis || 0) > 0.3 : inp.accel;
        inp.help = brake || steer ? { line, brake, steer, pace, keys: KEYS2 && steer === 1 } : null;
        tc.step(inp); t += tc.H;
        if (FLICK && Math.round(t / tc.H) % 8 === 0) { const now = car.wsteer[0], band = car.vx < 20 ? 0 : car.vx < 40 ? 1 : 2; fN[band]++; if ((fb - fa) * (now - fb) < 0 && Math.abs(fb - fa) > 0.003) fF[band]++; fa = fb; fb = now; } // the front wheel turning one way then back (as race-check FLICK=1)
        if (wanted && brake && (inp.brakeAxis || 0) > 0 && !(inp.accelAxis > 0)) cut += tc.H;
        if (car.grassWheels === 4) { if (!wasOff) offs++; wasOff = true; off += tc.H; offT += tc.H; } else { wasOff = false; offT = 0; }
        stuckT = Math.hypot(car.vx, car.vy) < 2 ? stuckT + tc.H : 0;
        if (process.env.PUTBACK !== '0' && (offT > 4 || stuckT > 4)) { tc.place(car.s, 0); puts++; offT = stuckT = 0; back = 0; still = 0; lapStart = -1; } // as a person presses R (the game's Back on the road): after 4 s off the road or stuck; that lap does not count
        const turned = Math.abs(wrap(car.h - T.th[car.idx])) > 1.6; if (turned && !spun) spins++; spun = turned;
        if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (lapStart >= 0) laps.push(t - lapStart); lapStart = t; }
      }
      if (FLICK) out.push(`${who} flicks/100 frames <72 ${(100 * fF[0] / Math.max(1, fN[0])).toFixed(2)} 72-144 ${(100 * fF[1] / Math.max(1, fN[1])).toFixed(2)} >144 ${(100 * fF[2] / Math.max(1, fN[2])).toFixed(2)}`);
      out.push(`${who}: ${laps.length ? 'best ' + fmt(Math.min(...laps)) : 'no lap    '} ${String(laps.length).padStart(2)} laps, offs ${String(offs).padStart(2)}, spins ${String(spins).padStart(2)}, put back ${String(puts).padStart(2)}, held back ${cut.toFixed(0).padStart(3)} s`);
    }
    console.log('  ' + name.padEnd(30) + out.join('  |  '));
  }
}
