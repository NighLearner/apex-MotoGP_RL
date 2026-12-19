// Writes public/circuits/far/<id>.json: how fast the AI car on the 2026 physics (the light AI car of src/libreCar.js with the setup the game gives it,
// alone, its own driver) goes at each point of a flying lap, at four paces. AI cars far from every player drive by
// these (the simple model in libreCar.js). Run again whenever a circuit, the racing line, the car or its driver change:
// node tools/physics/libre/far-speeds.mjs [circuits]   (all circuits: about 10 minutes)
// Each pace's speeds: one number per 1/1000 of the lap, km/h × 2, rounded: how fast it moves along the road (metres of
// the road's middle per second, so lap times come out right whatever line it takes), at the bin's middle.
import fs from 'node:fs';
const R = new URL('../../../', import.meta.url).pathname;
const { buildTrack, fitRunoff, gravelTraps } = await import(R + 'src/track.js');
const { raceLine } = await import(R + 'src/raceline.js');
const { loadLibre } = await import(R + 'src/libreCar.js');
const { CAR } = await import(R + 'src/car.js');
const { engineSetup, monzaSetup } = await import(R + 'src/monzaEngine.js'); // the setup the game gives every AI car (main.js aiCar)
export const FAR_PACES = [0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1], FAR_BINS = 1000;
const all = JSON.parse(fs.readFileSync(R + 'public/circuits/index.json', 'utf8')).circuits.map(c => c.id);
const ids = process.argv[2] ? process.argv[2].split(',') : all;
fs.mkdirSync(R + 'public/circuits/far', { recursive: true });
for (const id of ids) {
  const t0 = performance.now(), c = JSON.parse(fs.readFileSync(R + `public/circuits/${id}.json`, 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), c.runoff || CAR.runoff), line = raceLine(T); gravelTraps(T, line);
  const kmh2 = [], laps = [];
  for (const pace of FAR_PACES) {
    const tc = await loadLibre(T, line, true); tc.tune.set(engineSetup(monzaSetup)); tc.place(T.len - 26, 0);
    const sum = new Float64Array(FAR_BINS), n = new Uint32Array(FAR_BINS), inp = {}; let cross = 0, t = 0, start = 0;
    for (let k = 0; cross < 3 && t < 1200; k++) {
      tc.step(tc.autoInput(line.v, inp, pace, line)); t += tc.H; const car = tc.car;
      if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) { cross++; if (cross === 2) start = t; }
      if (cross === 2) { const b = Math.min(FAR_BINS - 1, Math.floor(car.s / T.len * FAR_BINS)); let ds = car.s - car.prevS; if (ds < -T.len / 2) ds += T.len; sum[b] += ds / tc.H; n[b]++; }
    }
    if (cross < 3) throw new Error(`${id} pace ${pace}: no flying lap in 1200 s`);
    const out = []; for (let b = 0; b < FAR_BINS; b++) { let j = b; while (!n[j % FAR_BINS]) j++; out.push(Math.round(sum[j % FAR_BINS] / n[j % FAR_BINS] * 3.6 * 2)); }
    kmh2.push(out); laps.push(+(t - start).toFixed(3));
  }
  fs.writeFileSync(R + `public/circuits/far/${id}.json`, JSON.stringify({ paces: FAR_PACES, laps, len: +T.len.toFixed(1), kmh2 }));
  console.log(`${id}: laps ${laps.map(x => x.toFixed(2)).join(' / ')} s at paces ${FAR_PACES.join(' / ')} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
}
