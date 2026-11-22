// Runs the game's own buildTrack() on every file in public/circuits/ and prints a table of checks.
//   node tools/circuits/check.mjs          (exit code 1 if any circuit fails)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrack, wrapPi } from '../../src/track.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, '../../public/circuits');
const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).circuits;

// Which way the real first corner turns (from the official circuit maps). null = not checked.
const TURN1 = {
  monza: 'R', spa: 'R', silverstone: 'R', monaco: 'R', suzuka: 'R', interlagos: 'L', cota: 'L', zandvoort: 'R', imola: 'L',
  redbullring: 'R', bahrain: 'R', yasmarina: 'L', melbourne: 'R', hungaroring: 'R', catalunya: 'R', montreal: 'L', mexico: 'R',
  shanghai: 'R', baku: 'L', singapore: 'L', jeddah: 'L', miami: 'R', lasvegas: 'L', lusail: 'R', madrid: null,
};
// Published total elevation change in metres where one is well known (Formula 1 circuit facts).
const PUBLISHED = { spa: 102, cota: 41, monaco: 42, suzuka: 40, interlagos: 43, redbullring: 65, monza: 13, silverstone: 11, hungaroring: 35, catalunya: 30, baku: 27 };

const LIMIT = { lengthPct: 1.5, minRadius: 6, maxGap: 60, kinkDeg: 3 };
const rows = [];
let bad = 0;
for (const e of index) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, e.file), 'utf8'));
  const T = buildTrack(d), N = T.N, P = d.pts, fails = [];

  const lenErr = (T.len - d.lengthKm * 1000) / (d.lengthKm * 1000) * 100;
  if (Math.abs(lenErr) > LIMIT.lengthPct) fails.push('length');

  let gapMin = 1e9, gapMax = 0;
  for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length], g = Math.hypot(q[0] - P[i][0], q[1] - P[i][1]); gapMin = Math.min(gapMin, g); gapMax = Math.max(gapMax, g); }
  if (gapMax > LIMIT.maxGap) fails.push('gap');
  if (gapMin < 2) fails.push('duplicate point');

  // Heading change from one 2 m sample to the next. A kink is one step that stands out from the steps on both
  // sides of it; a smooth run into a hairpin does not count, however tight.
  const step = i => wrapPi(T.th[(i + 1 + N) % N] - T.th[(i + N) % N]);
  let stepMax = 0, kink = 0;
  for (let i = 0; i < N; i++) {
    const s = step(i);
    stepMax = Math.max(stepMax, Math.abs(s)); kink = Math.max(kink, Math.abs(s - (step(i - 1) + step(i + 1)) / 2));
  }
  stepMax *= 180 / Math.PI; kink *= 180 / Math.PI;
  if (kink > LIMIT.kinkDeg) fails.push('kink');

  let kMax = 0, kAt = 0;
  for (let i = 0; i < N; i++) if (Math.abs(T.k[i]) > kMax) { kMax = Math.abs(T.k[i]); kAt = i; }
  const rMin = 1 / kMax;
  if (rMin < LIMIT.minRadius) fails.push('radius');

  // first real corner after the line: at least 10 m tighter than a 150 m radius
  let t1 = '-', t1At = 0;
  for (let i = 0, run = 0; i < N; i++) {
    run = Math.abs(T.k[i]) > 1 / 150 ? run + 1 : 0;
    if (run >= 5) { t1 = T.k[i] > 0 ? 'L' : 'R'; t1At = Math.round((i - 4) * T.ds); break; }
  }
  const want = TURN1[d.id];
  if (want && t1 !== want) fails.push('turn 1');

  // z points south, so a positive shoelace sum is clockwise on a north-up map
  let area = 0;
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; area += T.x[i] * T.z[j] - T.x[j] * T.z[i]; }
  const winding = area > 0 ? 'clockwise' : 'anticlockwise';
  if (!d.figureEight && winding !== d.direction) fails.push('direction');

  let yMin = 1e9, yMax = -1e9, slope = 0;
  for (let i = 0; i < N; i++) { yMin = Math.min(yMin, T.y[i]); yMax = Math.max(yMax, T.y[i]); slope = Math.max(slope, Math.abs(T.slope[i])); }
  const xs = P.map(p => p[0]), zs = P.map(p => p[1]);
  const off = Math.hypot((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2);
  if (off > 1) fails.push('not centred');
  if (Math.abs(Math.min(...P.map(p => p[2]))) > 0.01) fails.push('lowest point not 0');
  if (slope > 0.22) fails.push('slope');

  // a figure of eight: how far above the lower track does the upper one cross?
  let bridge = '';
  if (d.figureEight) {
    let best = 1e9, dy = 0;
    for (let i = 0; i < N; i++) for (let j = i + 150; j < N; j++) {
      if (N - j + i < 150) continue;
      const g = Math.hypot(T.x[i] - T.x[j], T.z[i] - T.z[j]);
      if (g < best) { best = g; dy = Math.abs(T.y[i] - T.y[j]); }
    }
    bridge = ` (crossing: ${dy.toFixed(1)} m apart in height)`;
  }

  if (fails.length) bad++;
  rows.push({
    circuit: d.id, pts: P.length, 'gap m': `${gapMin.toFixed(0)}-${gapMax.toFixed(0)}`, 'official m': Math.round(d.lengthKm * 1000), 'built m': Math.round(T.len),
    'len err %': lenErr.toFixed(2), 'max turn/2m °': stepMax.toFixed(1), 'kink °': kink.toFixed(1), 'min radius m': `${rMin.toFixed(1)} @${Math.round(kAt * T.ds)}`,
    'turn 1': `${t1} @${t1At}` + (want ? '' : ' ?'), winding: d.figureEight ? 'figure 8' : winding, 'rise m': (yMax - yMin).toFixed(1),
    'published m': PUBLISHED[d.id] ?? '', 'max slope %': (slope * 100).toFixed(1), heights: d.heights, result: (fails.length ? 'FAIL ' + fails.join(', ') : 'ok') + bridge,
  });
}
console.table(rows);
console.log(`limits: length within ${LIMIT.lengthPct}%, min radius >= ${LIMIT.minRadius} m, control point gap <= ${LIMIT.maxGap} m, kink (one 2 m heading step standing out from its neighbours) <= ${LIMIT.kinkDeg}°`);
console.log('"min radius m" and "turn 1" show the distance from the start line in metres. "rise m" is after the game\'s own height smoothing.');
if (bad) { console.log(`${bad} circuit(s) FAILED`); process.exit(1); }
