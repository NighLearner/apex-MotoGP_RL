// Writes the game's own track line for a circuit (centre, normal pointing to the driver's left?, half width, barrier distance runL/runR at every sample) for the ground-map tools.
//   node tools/circuits/ground/export-track.mjs monza > out.json
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../../src/track.js';
const id = process.argv[2] || 'monza';
const c = JSON.parse(fs.readFileSync(new URL('../../../public/circuits/' + id + '.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }));
const r = a => Array.from(a, v => Math.round(v * 1000) / 1000);
process.stdout.write(JSON.stringify({ id, N: T.N, ds: T.ds, len: T.len, x: r(T.x), z: r(T.z), nx: r(T.nx), nz: r(T.nz), hw: r(T.hw), kerbL: Array.from(T.kerbL || []), kerbR: Array.from(T.kerbR || []), runL: r(T.farL || T.runL), runR: r(T.farR || T.runR), gameRunL: r(T.runL), gameRunR: r(T.runR), pit: T.pit }));
