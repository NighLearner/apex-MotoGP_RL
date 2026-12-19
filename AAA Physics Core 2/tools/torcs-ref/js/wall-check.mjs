// Drives the game's TORCS car into the left barrier on the start straight and prints what the wall does.
import fs from 'node:fs';
import { HARBOR, buildTrack } from '../../../src/track.js';
import { loadTorcs } from '../../../src/torcsCar.js';
const xml = fs.readFileSync(new URL('../../../public/torcs/' + (process.env.APEX_CAR_FILE || 'apex-f1.xml'), import.meta.url), 'utf8');
const T = buildTrack(HARBOR), tc = await loadTorcs(T, 11, xml), car = tc.car;
tc.place(100, 0);
let maxD = 0, maxHit = 0, nan = false;
for (let n = 1; n <= 6000; n++) {
  tc.step({ accel: n < 2500, left: n > 1000 && n < 1400 });
  if (!Number.isFinite(car.x + car.vx + car.h + car.y)) { nan = true; break; }
  maxD = Math.max(maxD, Math.abs(car.d)); maxHit = Math.max(maxHit, car.hit);
  if (n % 500 === 0) console.log(`t=${(n * 0.002).toFixed(0)} ${(Math.hypot(car.vx, car.vy) * 3.6).toFixed(0).padStart(4)} km/h d=${car.d.toFixed(2).padStart(6)} yawOff=${((car.h - T.th[car.idx]) * 57.3 % 360).toFixed(0).padStart(5)} hit=${car.hit.toFixed(2)} damage=${tc.sim.simu.dammage} grass=${car.grassWheels}`);
}
console.log(`furthest from centre ${maxD.toFixed(2)} m (barrier face at ${(T.halfW + T.runL[car.idx] - 0.15).toFixed(2)}) | strongest hit ${maxHit.toFixed(2)} | NaN ${nan}`);
