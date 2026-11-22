// Prints the surface values the game's ground uses, loaded the way TORCS's track module loads them (track4.cpp AddTrackSurface).
import fs from 'node:fs';
import path from 'node:path';
import { GfParmReadBuf, GfParmGetNum } from '../../../src/torcs/index.js';
import { TRACK } from './run.mjs';
const f = Math.fround;
const h = GfParmReadBuf(fs.readFileSync(TRACK, 'utf8'), { resolveEntity: id => fs.readFileSync(path.resolve(path.dirname(TRACK), id), 'utf8') });
const out = {};
for (const m of ['asphalt-e3-1', 'curb-red-e3', 'grass-e3', 'barrier-e3']) {
	const p = 'Surfaces/' + m;
	out[m] = {
		kFriction: GfParmGetNum(h, p, 'friction', null, 0.8),
		kRollRes: GfParmGetNum(h, p, 'rolling resistance', null, 0.001),
		kRoughness: f(GfParmGetNum(h, p, 'roughness', null, 0.0) / 2.0),
		kRoughWaveLen: f(2.0 * Math.PI / GfParmGetNum(h, p, 'roughness wavelength', null, 1.0)),
		kDammage: GfParmGetNum(h, p, 'dammage', null, 10.0),
		kRebound: GfParmGetNum(h, p, 'rebound', null, 0.5)
	};
}
console.log(JSON.stringify(out, null, 1));
