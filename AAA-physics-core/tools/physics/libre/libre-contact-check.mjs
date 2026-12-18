// Rear hit on LibreCorsa's physics, as two browsers in a room see it: car B, held straight, drives into car A parked on
// the Monza straight; each car is resolved against the other's reported pose with their contact (glue.ts). The cars
// must share the speed (equal cars, little bounce), not pass through each other.
//   node tools/physics/libre/libre-contact-check.mjs
const A0 = new URL('../../../', import.meta.url).pathname;
const fs = await import('node:fs');
const { buildTrack, fitRunoff } = await import(A0 + '/src/track.js');
const { raceLine } = await import(A0 + '/src/raceline.js');
const { loadLibre } = await import(A0 + '/src/libreCar.js');
const c = JSON.parse(fs.readFileSync(A0 + '/public/circuits/monza.json', 'utf8'));
const T = fitRunoff(buildTrack(c), 11), line = raceLine(T);
const A = await loadLibre(T, line), B = await loadLibre(T, line); A.place(420, 0); B.place(330, 0);
const pose = tc => { const c = tc.car, v = tc.sim.simu.DynGCg.vel; return [c.x, c.z, c.h, v.y, v.x, c.r]; };
let t = 0, first = null, minGap = 1e9;
for (let k = 0; k < 4000; k++) {
  A.step({}); B.step({ accel: true, wheel: Math.max(-0.1, Math.min(0.1, -0.05 * (B.car.d - A.car.d) - 0.8 * Math.atan2(Math.sin(B.car.h - T.th[B.car.idx]), Math.cos(B.car.h - T.th[B.car.idx])))) }); t += 0.002;
  const pa = pose(A), pb = pose(B);
  const hb = B.touchRemote(pa[0], pa[1], pa[2], pa[3], pa[4], pa[5], 0.002), ha = A.touchRemote(pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], 0.002);
  const gap = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]); minGap = Math.min(minGap, gap);
  if ((hb || ha) && !first) first = k;
  if (first !== null && (k - first) % 25 === 0 && k - first <= 300) console.log(`${(t).toFixed(2)}s B ${(B.car.vx * 3.6).toFixed(0)} km/h A ${(A.car.vx * 3.6).toFixed(0)} km/h gap ${gap.toFixed(2)} hitB ${hb} hitA ${ha} sideways B ${B.car.d.toFixed(2)} A ${A.car.d.toFixed(2)}`);
}
console.log('closest centres', minGap.toFixed(2));
const ok = minGap > 4.5 && Math.abs(A.car.vx - B.car.vx) < 3 && A.car.vx > 10;
console.log(ok ? 'passed: the cars met nose to tail and shared the speed' : 'FAILED');
process.exit(ok ? 0 : 1);
