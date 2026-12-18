// A race of AI cars on the 2026 car as the game runs them (light AI cars with the game's setup), with near and far on:
// car 1 stands in for the player (the camera follows it), so the others go over to the simple far model when they are
// away from it and back to the physics when they come near. Prints lap times, finishing order, overtakes, contacts,
// time off the road, how many cars ran the physics, and the computer time.
//   FAR=2|5|off node tools/physics/libre/far-race-check.mjs [circuit] [AI cars] [laps]   LEVEL= (0.9)  SEED= (1)
import fs from 'node:fs';
const R = new URL('../../../', import.meta.url).pathname;
const { buildTrack, fitRunoff, gravelTraps } = await import(R + 'src/track.js');
const { raceLine } = await import(R + 'src/raceline.js');
const { makeRivals } = await import(R + 'src/rivals.js');
const { loadLibre, setFarSpeeds } = await import(R + 'src/libreCar.js');
const { CAR } = await import(R + 'src/car.js');
const { engineSetup, monzaSetup } = await import(R + 'src/monzaEngine.js');
const [id = 'monza', nArg = '6', lapsArg = '3'] = process.argv.slice(2), n = +nArg, LAPS = +lapsArg, FAR = process.env.FAR || '2';
let seed = +(process.env.SEED || 1); Math.random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const c = JSON.parse(fs.readFileSync(R + `public/circuits/${id}.json`, 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), c.runoff || CAR.runoff), line = raceLine(T); gravelTraps(T, line);
if (fs.existsSync(R + `public/circuits/far/${id}.json`)) setFarSpeeds(T, JSON.parse(fs.readFileSync(R + `public/circuits/far/${id}.json`, 'utf8')));
const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
const rivals = await makeRivals(T, CAR.runoff, line, Array.from({ length: n }, (_, k) => 'car' + (k + 1)), undefined, async () => { const tc = await loadLibre(T, line, true); tc.tune.set(engineSetup(monzaSetup)); return tc; });
rivals.level = +(process.env.LEVEL || 0.9); rivals.order = process.env.ORDER || '';
rivals.grid(rivals.list.map((_, k) => k));
const eye = { x: 0, z: 0 }; if (FAR !== 'off') { rivals.farMax = +FAR; rivals.eye = eye; }
const tcs = rivals.list.map(r => r.tc), sims = tcs.map(t => t.sim.simu); for (const s of sims) s.wake = sims.filter(o => o !== s);
const cars = rivals.list.map(r => r.car), laps = rivals.list.map(() => []), lastX = rivals.list.map(() => 0);
let t = 0, contacts = 0, offS = 0, passes = 0, nan = false, nearSum = 0, nearN = 0, nearMax = 0, switches = 0; const H = 0.002, was = tcs.map(t => t.isFar);
const order = () => rivals.list.map((r, i) => [r.crossings * T.len + r.car.s, i]).sort((a, b) => b[0] - a[0]).map(e => e[1]).join();
const follow = () => { eye.x = cars[0].x; eye.z = cars[0].z; };
for (let k = 0; k < 500; k++) { follow(); rivals.step(null, true, 0); }
let last = order(); const w0 = performance.now();
while (t < 900 && rivals.list.some(r => r.crossings < LAPS + 1)) {
  t += H; follow(); rivals.step(null, false, t);
  for (let a = 0; a < tcs.length; a++) for (let b = a + 1; b < tcs.length; b++) if (tcs[a].touch(tcs[b]) > 0.5) contacts++;
  rivals.list.forEach((r, i) => { if (r.lastCross === t) { if (r.crossings > 1) laps[i].push(t - lastX[i]); lastX[i] = t; } });
  if (Math.round(t / H) % 10 === 0) {
    let near = 0; tcs.forEach((tc, i) => { if (!tc.isFar) near++; if (tc.isFar !== was[i]) { switches++; was[i] = tc.isFar; } }); nearSum += near; nearN++; nearMax = Math.max(nearMax, near);
    for (const c of cars) { if (!Number.isFinite(c.x + c.vx + c.h)) nan = true; if (c.grassWheels === 4) offS += 0.02; }
    if (t > 8) { const o = order(); if (o !== last) passes++; last = o; }
  }
  if (nan) break;
}
const wall = (performance.now() - w0) / 1000, fin = rivals.list.map((r, i) => [r.finish || 1e9, i + 1]).sort((a, b) => a[0] - b[0]).map(e => e[1]);
console.log(`${id}: ${n} AI cars, ${LAPS} laps, near/far ${FAR}: ${fmt(t)} of racing in ${wall.toFixed(1)} s = ${(wall / t * 1000).toFixed(1)} ms of computing per second of racing${nan ? '  NOT A NUMBER: BROKEN' : ''}`);
rivals.list.forEach((r, i) => console.log(`  car ${i + 1}: pace ${r.pace.toFixed(3)} laps ${laps[i].map(fmt).join(' ')} finish ${r.finish ? fmt(r.finish) : '-'}`));
console.log(`  finishing order ${fin.join(' ')}; changes of order ${passes}; contacts ${contacts}; car-seconds with four wheels off ${offS.toFixed(1)}; cars on the physics: average ${(nearSum / nearN).toFixed(1)}, most ${nearMax}; switches ${switches}`);
