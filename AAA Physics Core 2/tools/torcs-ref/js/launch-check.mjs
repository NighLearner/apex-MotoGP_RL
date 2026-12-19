// Keyboard launch on Harbor Ring's start straight: hold the throttle key, no steering. Prints what the car does.
//   node launch-check.mjs [skillLevel 0..3]
import fs from 'node:fs';
import { HARBOR, buildTrack } from '../../../src/track.js';
import { loadTorcs } from '../../../src/torcsCar.js';
const xml = fs.readFileSync(new URL('../../../public/torcs/' + (process.env.APEX_CAR_FILE || 'apex-f1.xml'), import.meta.url), 'utf8');
const T = buildTrack(HARBOR), tc = await loadTorcs(T, 11, xml, { skillLevel: process.argv[2] === undefined ? 3 : +process.argv[2] }), car = tc.car;
tc.place(T.len - 26, 2.2);
const inp = { accel: true };
for (let n = 1; n <= 4000; n++) {
  tc.step(inp);
  if (n % 250 === 0) {
    const g = tc.sim.simu, rear = (g.wheel[2].spinVel * g.wheel[2].radius + g.wheel[3].spinVel * g.wheel[3].radius) / 2;
    console.log(`t=${(n * 0.002).toFixed(1)} ${(car.vx * 3.6).toFixed(0).padStart(4)} km/h rearWheels ${(rear * 3.6).toFixed(0).padStart(4)} km/h gear ${car.gear} thr ${car.thr.toFixed(2)} d=${car.d.toFixed(2).padStart(6)} yawOff=${((car.h - T.th[car.idx]) * 57.3).toFixed(1).padStart(6)} vy=${car.vy.toFixed(2)} grass=${car.grassWheels}`);
  }
}
