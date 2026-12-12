// Hands the car to Auto drive from bad positions all round each circuit and checks it gets going again.
// For every circuit: 10 places round the lap x 5 situations. A case passes when the car is back on the racing line,
// pointing the right way and moving, within 60 s, and then covers 600 m without leaving the road or stopping.
//   node rescue-check.mjs [id ...]      EV=1 prints every failure
import fs from 'node:fs';
import { HARBOR, buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { raceLine } from '../../src/raceline.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos', 'harbor'];
const RUNOFF = { monaco: 1.8 };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
for (const id of ids) {
  const c = id === 'harbor' ? null : JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
  const T = fitRunoff(buildTrack(c ? { name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours } : HARBOR), RUNOFF[id] || 11), tc = await loadTorcs(T, 11, xml), car = tc.car, line = raceLine(T), inp = {};
  const fails = []; let pass = 0, total = 0, worst = 0, sum = 0;
  for (let p = 0; p < 10; p++) {
    const s = (p + 0.37) / 10 * T.len, i = Math.round(s / T.ds) % T.N, wl = T.halfW + T.runL[i] - 1.3, wr = T.halfW + T.runR[i] - 1.3;
    const cases = [['facing backwards on the road', line.d[i], Math.PI, 0], ['nose into the left barrier', Math.max(0, wl - 1.2), 1.4, 0], ['nose into the right barrier', -Math.max(0, wr - 1.2), -1.4, 0], ['sideways across the road', 0, 1.57, 0], ['spinning at 150 km/h', line.d[i], 2.2, 42]];
    for (const [name, d, turned, speed] of cases) {
      tc.place(s, d, turned, speed); total++;
      let t = 0, back = null, s0 = 0, far = 0, why = '', maxRoll = 0, prevS = car.s;
      for (let n = 0; n < 110 / tc.H; n++) {
        tc.step(tc.autoInput(line.v, inp, 1, line)); t += tc.H;
        if (!Number.isFinite(car.x + car.vx + car.y)) { why = 'numbers broke (NaN)'; break; }
        maxRoll = Math.max(maxRoll, Math.abs(car.roll), Math.abs(car.pitch)); if (maxRoll > 0.8) { why = 'car tipped over'; break; }
        const rel = wrap(car.h - T.th[car.idx]);
        if (back === null) { if (Math.abs(car.d - line.d[car.idx]) < 1.5 && Math.abs(rel) < 0.3 && car.vx > 8 && car.grassWheels === 0) { back = t; far = 0; } else if (t > 60) { why = `not back on the line after 60 s (at d=${car.d.toFixed(1)}, turned ${(rel * 57.3).toFixed(0)} deg, ${(car.vx * 3.6).toFixed(0)} km/h)`; break; } }
        else { let ds = car.s - prevS; if (ds < -T.len / 2) ds += T.len; if (ds > T.len / 2) ds -= T.len; far += ds; if (far > 600) break; if (car.grassWheels === 4 && car.vx > 1) { why = 'left the road again after getting back'; break; } if (t - back > 45) { why = 'got back to the line but then stopped making progress'; break; } }
        prevS = car.s;
      }
      if (!why && back === null) why = 'ran out of time';
      if (why) fails.push(`    ${name} at ${s.toFixed(0)} m (road ${(2 * T.halfW).toFixed(0)} m wide, room ${T.runL[i].toFixed(1)} / ${T.runR[i].toFixed(1)} m): ${why}`); else { pass++; worst = Math.max(worst, back); sum += back; }
    }
  }
  console.log(`${id.padEnd(12)} ${pass} of ${total} recovered${pass ? `, in ${(sum / pass).toFixed(1)} s on average, slowest ${worst.toFixed(1)} s` : ''}`);
  if (process.env.EV) for (const f of fails.slice(0, 14)) console.log(f);
}
