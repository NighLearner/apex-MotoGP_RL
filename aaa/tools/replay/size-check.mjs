// How big is a replay? Runs a race of AI cars on the real physics, records it as the game does (src/replay.js), packs it
// and reads it back, and reports the file size and how far the replayed cars are from where they really were.
//   node tools/replay/size-check.mjs [circuit] [cars] [laps]       (default: monza 11 5)
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
import { makeRivals, raceDistance } from '../../src/rivals.js';
import { collideCars } from '../../src/contact.js';
import { makeTape, packTape, packToFit, unpackTape, poseAt, HZ, shapeOf } from '../../src/replay.js';
const [id = 'monza', nArg = '11', lapsArg = '5'] = process.argv.slice(2), n = +nArg, LAPS = +lapsArg;
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), id === 'monaco' ? 1.8 : 11), line = raceLine(T);
const rivals = await makeRivals(T, 11, line, Array.from({ length: n }, (_, k) => 'car' + (k + 1)), xml);
rivals.grid(rivals.list.map((_, k) => k));
const everyone = rivals.list.map(r => r.tc);
const tape = makeTape({ circuit: id, shape: shapeOf(c.pts), laps: LAPS, cars: rivals.list.map((r, k) => ({ team: 'ferrari', name: 'Driver ' + (k + 1), bot: true })) });
const truth = []; // every second: the real positions, to compare with the replay
const pose = r => ({ x: r.car.x, y: r.car.y, z: r.car.z, h: r.car.h, roll: r.car.roll, pitch: r.car.pitch, delta: r.car.delta, v: r.car.vx, dist: raceDistance(T, r.crossings, r.car.s), rpm: r.car.rpm, thr: r.car.thr, gear: r.car.gear, brake: r.car.brk > 0.05 });
let t = 0, step = 0; const H = everyone[0].H, every = Math.round(1 / HZ / H);
for (let k = 0; k < 500; k++) rivals.step(null, true, 0);
while (t < 3600 && rivals.list.some(r => r.crossings < LAPS + 1)) {
  if (step % every === 0) { tape.add(rivals.list.map(pose)); if (step % (every * HZ) === 0) truth.push(rivals.list.map(r => [r.car.x, r.car.z, r.car.h])); }
  t += H; step++; rivals.step(null, false, t); collideCars(everyone);
}
for (const stride of [1, 2, 4]) {
  const file = await packTape(tape, stride), back = await unpackTape(file), o = {};
  let worst = 0, sum = 0, cnt = 0, worstH = 0;
  for (let s = 0; s < truth.length; s++) for (let k = 0; k < n; k++) { poseAt(back, k, s, o); const [x, z, h] = truth[s][k], e = Math.hypot(o.x - x, o.z - z); worst = Math.max(worst, e); sum += e; cnt++; worstH = Math.max(worstH, Math.abs(Math.atan2(Math.sin(o.h - h), Math.cos(o.h - h)))); }
  console.log(`${id} ${n} cars ${LAPS} laps, ${(tape.seconds / 60).toFixed(1)} min, ${HZ / stride} a second: ${(file.length / 1024).toFixed(0)} KB  (${(file.length / 1024 / (tape.seconds / 60)).toFixed(0)} KB a minute); at the samples: worst ${worst.toFixed(3)} m, mean ${(sum / cnt).toFixed(4)} m, worst heading ${(worstH * 180 / Math.PI).toFixed(2)} deg`);
}
const fit = await packToFit(tape); console.log(`packed to fit 1 MB: ${(fit.length / 1024).toFixed(0)} KB`);
// between samples: how far a straight line between two samples is from the real path, at 20 and 10 a second
