// Lap times of one AI car on the light physics against the same car on the simple far model (src/libreCar.js), at
// several paces, alone on the circuit. node tools/physics/libre/far-check.mjs [circuits] [paces]
// e.g. monza,monaco,suzuka,spa,oval 0.8,0.9,0.985. Prints lap 2 and 3 of each and how far apart they are.
import fs from 'node:fs';
const R = new URL('../../../', import.meta.url).pathname;
const { buildTrack, fitRunoff } = await import(R + 'src/track.js');
const { raceLine } = await import(R + 'src/raceline.js');
const { loadLibre, setFarSpeeds } = await import(R + 'src/libreCar.js');
const { CAR } = await import(R + 'src/car.js'); const { engineSetup, monzaSetup } = await import(R + 'src/monzaEngine.js'); const { gravelTraps } = await import(R + 'src/track.js');
const ids = (process.argv[2] || 'monza,monaco,suzuka,spa,oval').split(','), paces = (process.argv[3] || '0.8,0.9,0.985').split(',').map(Number);
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
let worst = 0;
for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(R + `public/circuits/${id}.json`, 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), c.runoff || CAR.runoff), line = raceLine(T); gravelTraps(T, line);
  if (!process.env.NODATA && fs.existsSync(R + `public/circuits/far/${id}.json`)) setFarSpeeds(T, JSON.parse(fs.readFileSync(R + `public/circuits/far/${id}.json`, 'utf8')));
  for (const pace of paces) {
    const laps = {};
    for (const mode of ['physics', 'far']) {
      const tc = await loadLibre(T, line, true); tc.tune.set(engineSetup(monzaSetup)); tc.place(T.len - 26, 0); if (mode === 'far') tc.setFar(true);
      const inp = {}, got = []; let t = 0, last = null, t0 = performance.now();
      for (let n = 0; got.length < 3 && t < 900; n++) {
        tc.step(tc.autoInput(line.v, inp, pace, line)); t += tc.H; const c = tc.car;
        if (c.prevS > T.len * 0.75 && c.s < T.len * 0.25 && c.vx > 0) { if (last !== null) got.push(t - last); last = t; }
      }
      laps[mode] = { got, ms: performance.now() - t0 };
    }
    const p = laps.physics.got, f = laps.far.got, d = [1, 2].map(k => p[k] && f[k] ? 100 * (f[k] - p[k]) / p[k] : NaN);
    for (const x of d) if (Number.isFinite(x)) worst = Math.max(worst, Math.abs(x));
    console.log(`${id.padEnd(8)} pace ${pace}: physics ${p.slice(1).map(fmt).join(' ')}  far ${f.slice(1).map(fmt).join(' ')}  far is ${d.map(x => (x >= 0 ? '+' : '') + x.toFixed(2) + '%').join(' ')}  (computer time ${laps.physics.ms.toFixed(0)} vs ${laps.far.ms.toFixed(0)} ms)`);
  }
}
console.log(`largest difference ${worst.toFixed(2)}%`);
