// The side-by-side touch of two-players.mjs, with both cars in one program and the ordinary contact between cars
// (as in single player), or with each car bumping a stand-in of the other (as in a room, MODE=standin), to compare.
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadTorcs } from '../../src/torcsCar.js';
import { collideCars, makeStandIn } from '../../src/contact.js';
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11), STAND = process.env.MODE === 'standin';
const A = await loadTorcs(T, 11, xml), B = await loadTorcs(T, 11, xml); A.place(120, 1.6, -0.04); B.place(120, -1.6, 0);
const inp = { accel: true }, both = [A, B]; let sA, sB;
const put = (s, tc) => { const g = tc.sim.simu.DynGCg; s.set(g.pos.x, g.pos.y, g.pos.z, g.pos.az, g.vel.x, g.vel.y, g.vel.az); };
for (let k = 0; k <= 2250; k++) {
  A.step(inp); B.step(inp);
  if (!STAND) collideCars(both);
  else { sA = sA || makeStandIn(A); sB = sB || makeStandIn(B); put(sA, A); put(sB, B); collideCars([A, sB]); collideCars([B, sA]); }
  if (k % 150 === 0) console.log((k * 0.002).toFixed(2), '|', ...both.map(t => `s ${t.car.s.toFixed(1)} d ${t.car.d.toFixed(2)} vx ${t.car.vx.toFixed(1)} h ${t.car.h.toFixed(2)} b ${t.car.bumped || 0}`).flatMap(x => [x, '|']));
}
