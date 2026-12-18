// Old car (TORCS, what browsergp.com drives today) against the new 2026 car (staging, default Verstappen setup) on the
// same circuits: each car alone, on its own test driver at full pace, two laps from a flying start; the second lap is
// the one printed. The two test drivers are different programs, so the gap is a rough guide to the cars, not a verdict.
//   node tools/physics/car-compare.mjs [circuit ...]      (default: the circuits in the menu)
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { loadLibre } from '../../src/libreCar.js';
import { raceLine } from '../../src/raceline.js';
import { awdXml } from '../../src/phys.js';
import { engineSetup, monzaSetup } from '../../src/monzaEngine.js';
import { FEATURED } from '../../src/boardview.js';

const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : FEATURED;
const RUNOFF = { monaco: 1.8 };
const fmt = t => t ? Math.floor(t / 60) + ':' + (t % 60).toFixed(3).padStart(6, '0') : 'none';

async function laps(make, T, line) {
  const tc = await make(), car = tc.car;
  tc.place(T.len - 26, line.d[Math.round((T.len - 26) / T.ds) % T.N]);
  let t = 0, start = -1, off = 0; const out = [], inp = {};
  for (let n = 0; n < 480 / tc.H && out.length < 2; n++) {
    tc.step(tc.autoInput(line.v, inp, 1, line)); t += tc.H;
    if (!Number.isFinite(car.x + car.vx)) return { laps: out, off, nan: true };
    if (car.grassWheels === 4) off += tc.H;
    if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { if (start >= 0) out.push(t - start); start = t; }
  }
  return { laps: out, off };
}

console.log('circuit       old car RWD   old car AWD   new car      new - old AWD');
for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), RUNOFF[id] || 11), line = raceLine(T);
  const rwd = await laps(() => loadTorcs(T, undefined, xml), T, line);
  const awd = await laps(() => loadTorcs(T, undefined, awdXml(xml)), T, line);
  const neu = await laps(async () => {
    const tc = await loadLibre(T, line); tc.tune.set(engineSetup(monzaSetup)); tc.place(0);
    if (tc.tune.pending) throw new Error('default setup not applied');
    return tc;
  }, T, line);
  const a = awd.laps[1], n = neu.laps[1];
  console.log(`${id.padEnd(13)} ${fmt(rwd.laps[1]).padEnd(13)} ${fmt(a).padEnd(13)} ${fmt(n).padEnd(12)} ${a && n ? (n - a >= 0 ? '+' : '') + (n - a).toFixed(3) + ' s' : '-'}` +
    `   off road s: ${rwd.off.toFixed(1)} / ${awd.off.toFixed(1)} / ${neu.off.toFixed(1)}${neu.nan || awd.nan ? '  NOT A NUMBER' : ''}`);
}
