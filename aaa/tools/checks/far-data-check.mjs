// Every circuit has the far AI cars' speeds (public/circuits/far/<id>.json, tools/physics/libre/far-speeds.mjs), made for
// the circuit as it is now: same lap length. A circuit changed since must have them made again.
import fs from 'node:fs';
const R = new URL('../../', import.meta.url).pathname;
const { buildTrack, fitRunoff } = await import(R + 'src/track.js');
const { CAR } = await import(R + 'src/car.js');
let bad = 0;
for (const { id } of JSON.parse(fs.readFileSync(R + 'public/circuits/index.json', 'utf8')).circuits) {
  const f = R + `public/circuits/far/${id}.json`;
  if (!fs.existsSync(f)) { console.log(`FAIL ${id}: no far speeds (node tools/physics/libre/far-speeds.mjs ${id})`); bad++; continue; }
  const c = JSON.parse(fs.readFileSync(R + `public/circuits/${id}.json`, 'utf8')), d = JSON.parse(fs.readFileSync(f, 'utf8'));
  const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), c.runoff || CAR.runoff);
  if (Math.abs(T.len - d.len) > 0.5) { console.log(`FAIL ${id}: far speeds made for a ${d.len} m lap, the circuit is now ${T.len.toFixed(1)} m (node tools/physics/libre/far-speeds.mjs ${id})`); bad++; continue; }
  if (!d.kmh2 || d.kmh2.length !== d.paces.length || d.kmh2.some(a => a.length !== 1000 || a.some(x => !(x > 0)))) { console.log(`FAIL ${id}: far speeds file is broken`); bad++; continue; }
}
console.log(bad ? `${bad} failed` : 'ok   far AI speeds for every circuit');
process.exitCode = bad ? 1 : 0;
