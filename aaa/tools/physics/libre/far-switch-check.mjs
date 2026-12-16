// An AI car on the simple far model handed back to the physics at speed, at 50 points round each lap: does it carry on
// cleanly? For each point: drive the far model from the grid to there, switch to the physics, drive 5 s. Counts spins
// (heading more than 0.6 rad off the road's), times off the road (3+ wheels on grass or gravel), speed lost in the first
// 0.5 s, and how long each switch took. node tools/physics/libre/far-switch-check.mjs [circuits] [pace]
import fs from 'node:fs';
const R = new URL('../../../', import.meta.url).pathname;
const { buildTrack, fitRunoff, gravelTraps, wrapPi } = await import(R + 'src/track.js');
const { raceLine } = await import(R + 'src/raceline.js');
const { loadLibre, setFarSpeeds } = await import(R + 'src/libreCar.js');
const { CAR } = await import(R + 'src/car.js');
const { engineSetup, monzaSetup } = await import(R + 'src/monzaEngine.js');
const ids = (process.argv[2] || 'monza,monaco,suzuka,spa,oval').split(','), pace = +(process.argv[3] || 0.9);
let bad = 0;
for (const id of ids) {
  const c = JSON.parse(fs.readFileSync(R + `public/circuits/${id}.json`, 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), c.runoff || CAR.runoff), line = raceLine(T); gravelTraps(T, line);
  setFarSpeeds(T, JSON.parse(fs.readFileSync(R + `public/circuits/far/${id}.json`, 'utf8')));
  const tc = await loadLibre(T, line, true); tc.tune.set(engineSetup(monzaSetup));
  const inp = {}, ms = [], out = { spins: 0, off: 0, lost: [], jump: 0 };
  for (let k = 0; k < 50; k++) {
    const at = (k + 0.5) / 50 * T.len; tc.place(T.len - 26, 0); tc.setFar(true);
    let crossed = false;
    for (let n = 0; n < 300 / tc.H; n++) { tc.step(tc.autoInput(line.v, inp, pace, line)); const car = tc.car; if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25) crossed = true; if (crossed && car.s >= at) break; }
    const c0 = { ...tc.car }, t0 = performance.now(); tc.setFar(false); ms.push(performance.now() - t0);
    if (Math.hypot(tc.car.x - c0.x, tc.car.z - c0.z) > 0.5 || Math.abs(wrapPi(tc.car.h - c0.h)) > 0.05) out.jump++;
    let spun = false, off = false, v05 = 0;
    for (let n = 0; n < 5 / tc.H; n++) {
      tc.step(tc.autoInput(line.v, inp, pace, line)); const car = tc.car;
      if (n === Math.round(0.5 / tc.H)) v05 = car.vx;
      if (Math.abs(wrapPi(car.h - T.th[car.idx])) > 0.6) spun = true; if (car.grassWheels >= 3) off = true;
    }
    if (spun) out.spins++; if (off) out.off++; out.lost.push(c0.vx - v05);
  }
  ms.sort((a, b) => a - b); out.lost.sort((a, b) => a - b);
  bad += out.spins + out.jump;
  console.log(`${id.padEnd(8)} 50 switches: spins ${out.spins}, off the road ${out.off}, jumps ${out.jump}, speed lost in 0.5 s median ${(out.lost[25] * 3.6).toFixed(1)} km/h worst ${(out.lost[49] * 3.6).toFixed(1)} km/h, switch time median ${ms[25].toFixed(1)} ms worst ${ms[49].toFixed(1)} ms`);
}
console.log(bad ? `FAILED: ${bad} spins or jumps` : 'all clean');
process.exitCode = bad ? 1 : 0;
