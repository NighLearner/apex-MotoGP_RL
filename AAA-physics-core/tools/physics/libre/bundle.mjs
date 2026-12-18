// Builds vendor/librecorsa/lc26.js: LibreCorsa's F1 2026 car physics (its LC26 car on its rigid-body engine) as one
// file, for the ?phys=libre trial. Taken from LibreCorsa at commit 0b3dbd9 (14 Nov 2026), the last commit released
// under the MIT License (the project moved to the AGPL on 15 Nov 2026). Their own circuit (RISE Motordrome, not open)
// is imported by their track-data.ts at load: it is replaced by an empty stand-in, so none of it is in the file.
//   node tools/physics/libre/bundle.mjs <folder holding that commit's src/>
// The folder: git clone --filter=blob:none --no-checkout https://github.com/librecorsa/librecorsa.git x && cd x &&
// git sparse-checkout set --no-cone '/src/lib/**' '/src/types/**' '/LICENSE' && git checkout 0b3dbd9b102dc318ff7e98cce9cbf328fab5e879
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const src = resolve(process.argv[2] || '');
const here = fileURLToPath(new URL('.', import.meta.url)), out = resolve(here, '../../../vendor/librecorsa/lc26.js');
const licence = readFileSync(join(src, 'LICENSE'), 'utf8').trim();
if (!/^MIT License/.test(licence)) throw Error('Not the MIT-licensed LibreCorsa: ' + licence.slice(0, 40));

// the smallest circuit their track-data.ts accepts at load; the trial replaces it with ours before the car is made
const stand = { metadata: { lengthMeters: 400, baseAltitudeM: 0 }, drsZones: [], cameras: [], spawnGrid: [], turns: [],
  samples: [0, 1, 2, 3].map(i => ({ s: i * 100, p: [[0, 0, 0], [100, 0, 0], [100, 0, 100], [0, 0, 100]][i], w: 12, b: 0, ro: 0, g: 1, v: 300,
    rL: 3, rR: 3, gL: 0, gR: 0, wL: 20, wR: 20, kL: 0, kR: 0, sec: 1, turn: 0, zone: 'grass' })) };
const noCircuit = {
  name: 'no-circuit',
  setup(b) {
    b.onResolve({ filter: /public\/tracks\// }, a => ({ path: a.path, namespace: 'no-circuit' }));
    b.onLoad({ filter: /.*/, namespace: 'no-circuit' }, () => ({ contents: JSON.stringify(stand), loader: 'json' }));
  }
};
const entry = `
export { createLc26Sim, LC26_SIM_PROFILE } from './lib/sim/f12026-car/Lc26Sim';
export { buildLc26Config } from './lib/sim/f12026-car/Lc26Config';
export { LC26_TUNE } from './lib/sim/f12026-car/Lc26Tune';
export { setActiveTrack, getActiveTrackData, LAT_PROFILE_OFFSETS } from './lib/track-data';
export { TrackWallQuery } from './lib/sim/f12026-car/TrackColliderQuery';
export { resolveSimPair, resolveSimVsRemote } from ${JSON.stringify(join(dirname(fileURLToPath(import.meta.url)), 'glue.ts'))};
export { evaluateAeroWakeDeficit } from './lib/sim/aero-wake';
`;
const r = await esbuild.build({
  stdin: { contents: entry, resolveDir: join(src, 'src'), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', external: ['three'], plugins: [noCircuit],
  alias: { '@': join(src, 'src') }, write: false, legalComments: 'none', metafile: true, logLevel: 'error'
});
const code = r.outputFiles[0].text;
// their circuit's file name stays in a path comment; its data must come only from the stand-in above
const circuitFiles = Object.entries(r.metafile.inputs).filter(([k]) => /public\//.test(k));
if (circuitFiles.some(([k, v]) => !k.startsWith('no-circuit:') || v.bytes !== JSON.stringify(stand).length)) throw Error('their circuit is in the bundle');
const head = '/*!\n * LibreCorsa F1 2026 car physics, commit 0b3dbd9b102dc318ff7e98cce9cbf328fab5e879 (14 Nov 2026),\n'
  + ' * https://github.com/librecorsa/librecorsa, bundled by tools/physics/libre/bundle.mjs. Their circuit is not included.\n *\n'
  + licence.split('\n').map(l => (' * ' + l).trimEnd()).join('\n') + '\n */\n';
writeFileSync(out, head + code);
console.log(out, (code.length / 1024).toFixed(0) + ' KB from', Object.keys(r.metafile.inputs).length, 'files');
