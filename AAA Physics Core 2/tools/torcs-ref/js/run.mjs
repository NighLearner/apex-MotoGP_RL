// Runs the JavaScript port of TORCS simuv2 (aaa/src/torcs) on the flat test strip of ../SPEC.md.
//
//   node run.mjs [scenario ...] [--skill=3] [--height=0.2] [--tire=0] [--every=10]
//
// With no scenario names it runs every ../scenarios/*.txt. Writes ../out-js/<scenario>.csv and
// ../out-js/params.json. The flags change a start condition for chasing a difference; the
// defaults are the values the native harness uses (harness/harness.cpp).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	createSim, GfParmReadBuf, GfParmGetNum, TR_STR, TR_LPOS_SEGMENT, TR_TOMIDDLE, TR_TOLEFT
} from '../../../src/torcs/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '..');
const DATA = path.join(ROOT, 'upstream/torcs-src/torcs/torcs/data');
export const CAR = process.env.APEX_CAR || path.join(DATA, 'cars/models/car1-ow1/car1-ow1.xml'); // APEX_CAR = another car file to test
export const TRACK = path.join(DATA, 'tracks/road/e-track-3/e-track-3.xml');
const OUT = path.join(ROOT, 'out-js');

const DT = 0.002;
const f = Math.fround;

const STRIP_HALF_WIDTH = 50.0;
const STRIP_ROAD_EDGE = 6.5;
const STRIP_KERB_EDGE = 7.8;
const surfaceName = ['asphalt-e3-1', 'curb-red-e3', 'grass-e3'];

// Same calls, defaults and conversions as AddTrackSurface in modules/track/track4.cpp
// (the track file is version 4). The values are floats there, so they are floats here.
function loadSurface(trackHandle, material) {
	const p = 'Surfaces/' + material;
	if (GfParmGetNum(trackHandle, p, 'friction', null, -1.0) < 0.0) {
		throw new Error('surface ' + material + ' has no friction entry in the track file');
	}
	return {
		material: material,
		kFriction: GfParmGetNum(trackHandle, p, 'friction', null, 0.8),
		kRollRes: GfParmGetNum(trackHandle, p, 'rolling resistance', null, 0.001),
		kRoughness: f(GfParmGetNum(trackHandle, p, 'roughness', null, 0.0) / 2.0),
		kRoughWaveLen: f(2.0 * Math.PI / GfParmGetNum(trackHandle, p, 'roughness wavelength', null, 1.0)),
		kDammage: GfParmGetNum(trackHandle, p, 'dammage', null, 10.0),
		kRebound: GfParmGetNum(trackHandle, p, 'rebound', null, 0.5)
	};
}

// The flat test strip: Z = 0, normal (0,0,1), direction +X, three surfaces by |Y| of the point.
export function makeStrip(trackXmlFile) {
	const trackHandle = GfParmReadBuf(fs.readFileSync(trackXmlFile, 'utf8'), {
		resolveEntity: (systemId) => fs.readFileSync(path.resolve(path.dirname(trackXmlFile), systemId), 'utf8')
	});
	const seg = surfaceName.map((name, i) => ({
		name: name,
		id: i,
		type: TR_STR,
		width: 2.0 * STRIP_HALF_WIDTH,
		surface: loadSurface(trackHandle, name),
		side: [null, null]
	}));

	function global2Local(segment, X, Y, p, type) {
		p.type = type;
		p.toStart = X;
		p.toMiddle = Y;
		p.toRight = Y + STRIP_HALF_WIDTH;
		p.toLeft = STRIP_HALF_WIDTH - Y;
		if (type === TR_LPOS_SEGMENT) {
			const ay = Math.abs(Y);
			p.seg = (ay <= STRIP_ROAD_EDGE) ? seg[0] : (ay <= STRIP_KERB_EDGE) ? seg[1] : seg[2];
		} else {
			p.seg = seg[0];
		}
	}

	return {
		seg: seg,
		RtTrackGlobal2Local: global2Local,
		RtTrackGlobal2LocalD: global2Local,
		RtTrackLocal2Global(p, out, flag) {
			out.x = p.toStart;
			if (flag === TR_TOMIDDLE) {
				out.y = p.toMiddle;
			} else if (flag === TR_TOLEFT) {
				out.y = STRIP_HALF_WIDTH - p.toLeft;
			} else {
				out.y = p.toRight - STRIP_HALF_WIDTH;
			}
		},
		RtTrackHeightL(p) { return 0.0; },
		RtTrackHeightG(segment, X, Y) { return 0.0; },
		RtTrackSurfaceNormalL(p, norm) { norm.x = 0.0; norm.y = 0.0; norm.z = 1.0; },
		RtTrackSideTgAngleL(p) { return 0.0; },
		// No neighbour: the wheel code then never blends two surfaces under one tyre.
		RtTrackGetSideNeighbourSeg(main, current, side) { return null; }
	};
}

export function readScenario(file) {
	let y0 = null;
	const lines = [];
	for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
		const s = raw.trim();
		if (!s || s[0] === '#') continue;
		if (s.startsWith('start')) {
			y0 = parseFloat(s.slice(5));
			continue;
		}
		const v = s.split(/\s+/).map(Number);
		if (v.length !== 6 || v.some(Number.isNaN)) throw new Error(file + ': bad line: ' + raw);
		// The controls are floats in tCarCtrl.
		lines.push({ endStep: Math.round(v[0] / DT), steer: f(v[1]), accel: f(v[2]), brake: f(v[3]), clutch: f(v[4]), gear: Math.trunc(v[5]) });
	}
	if (y0 === null || !lines.length) throw new Error(file + ': needs a start line and at least one control line');
	return { y0, lines };
}

// The native harness goes through the float trkPos.toRight and RtTrackLocal2Global, so the
// start Y is the float of (float(y0 + 50) - 50). The start height is the float 0.2f.
export function startY(y0) {
	return f(f(y0 + STRIP_HALF_WIDTH) - STRIP_HALF_WIDTH);
}

// printf("%.6f")
function fmt6(x) {
	if (Object.is(x, -0)) return '-0.000000';
	return x.toFixed(6);
}

// printf("%.9g")
function fmtG9(x) {
	if (Number.isNaN(x)) return 'nan';
	if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf';
	if (x === 0) return Object.is(x, -0) ? '-0' : '0';
	const e = x.toExponential(8);
	const exp = parseInt(e.slice(e.indexOf('e') + 1), 10);
	if (exp < -4 || exp >= 9) {
		let mant = e.slice(0, e.indexOf('e'));
		if (mant.includes('.')) mant = mant.replace(/0+$/, '').replace(/\.$/, '');
		const a = Math.abs(exp);
		return mant + 'e' + (exp < 0 ? '-' : '+') + (a < 10 ? '0' + a : a);
	}
	let s = x.toFixed(8 - exp);
	if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
	return s;
}

function writeParams(file, log) {
	const rows = log.map((c) => {
		const isStr = typeof c.value === 'string' || (c.value === null && typeof c.default !== 'number');
		const def = isStr ? (c.default === null || c.default === undefined ? 'null' : JSON.stringify(c.default)) : fmtG9(c.default);
		const val = isStr ? JSON.stringify(c.value === null || c.value === undefined ? '' : c.value) : fmtG9(c.value);
		return '  {"path": ' + JSON.stringify(c.path) + ', "key": ' + JSON.stringify(c.key) +
			', "unit": ' + (c.unit === null ? 'null' : JSON.stringify(c.unit)) +
			', "default": ' + def + ', "value": ' + val + '}';
	});
	fs.writeFileSync(file, '[\n' + rows.join(',\n') + '\n]\n');
}

const HEADER = 't,X,Y,Z,roll,pitch,yaw,vx,vy,vz,yawRate,rpm,gear,w0,w1,w2,w3,fz0,fz1,fz2,fz3';

function runScenario(name, opt, paramLog) {
	const { y0, lines } = readScenario(path.join(ROOT, 'scenarios', name + '.txt'));
	const ground = makeStrip(TRACK);

	const sim = createSim(fs.readFileSync(CAR, 'utf8'), ground, {
		x: 0, y: startY(y0), yaw: 0,
		heightInit: f(opt.height),
		skillLevel: opt.skill,
		fuelFactor: 1.0, damageFactor: 1.0, tireFactor: opt.tire,
		maxDammage: 10000,
		paramLog: paramLog
	});
	const car = sim.simu;

	const rows = [HEADER];
	const nSteps = lines[lines.length - 1].endStep;
	let li = 0;
	let maxVx = 0;
	for (let k = 1; k <= nSteps; k++) {
		// step k covers ((k-1)*DT, k*DT]; a line's controls apply up to and including its end step
		while (k > lines[li].endStep) li++;
		const l = lines[li];
		sim.car.ctrl.steer = l.steer;
		sim.car.ctrl.accelCmd = l.accel;
		sim.car.ctrl.brakeCmd = l.brake;
		sim.car.ctrl.clutchCmd = l.clutch;
		sim.car.ctrl.gear = l.gear;

		sim.step();

		const v = [
			car.DynGCg.pos.x, car.DynGCg.pos.y, car.DynGCg.pos.z,
			car.DynGCg.pos.ax, car.DynGCg.pos.ay, car.DynGCg.pos.az,
			car.DynGC.vel.x, car.DynGC.vel.y, car.DynGC.vel.z, car.DynGC.vel.az,
			car.engine.rads * 9.549296585, car.transmission.gearbox.gear,
			car.wheel[0].spinVel, car.wheel[1].spinVel, car.wheel[2].spinVel, car.wheel[3].spinVel,
			car.wheel[0].forces.z, car.wheel[1].forces.z, car.wheel[2].forces.z, car.wheel[3].forces.z
		];
		for (let i = 0; i < v.length; i++) {
			if (!Number.isFinite(v[i])) {
				throw new Error(name + ': value ' + i + ' is not finite at step ' + k + ' (t=' + (k * DT).toFixed(3) + ')');
			}
		}
		if (v[6] > maxVx) maxVx = v[6];
		if (sim.car.pub.state & 0xFF) {
			throw new Error(name + ': car removed from the simulation at step ' + k);
		}
		if (k % opt.every === 0) {
			rows.push(fmt6(k * DT) + ',' + v.map(fmt6).join(','));
		}
	}

	fs.writeFileSync(path.join(OUT, name + '.csv'), rows.join('\n') + '\n');
	console.log(name + ': steps=' + nSteps + ' t=' + (nSteps * DT).toFixed(3) +
		' X=' + car.DynGCg.pos.x.toFixed(3) + ' Y=' + car.DynGCg.pos.y.toFixed(3) +
		' maxVx=' + maxVx.toFixed(3) + ' m/s (' + (maxVx * 3.6).toFixed(1) + ' km/h)' +
		' fuel=' + car.fuel.toFixed(4) + ' dammage=' + car.dammage + ' collision=0x' + sim.car.priv.collision.toString(16));
}

function main() {
	const opt = { skill: 3, height: 0.2, tire: 0.0, every: 10 };
	let names = [];
	for (const a of process.argv.slice(2)) {
		const m = /^--(\w+)=(.*)$/.exec(a);
		if (m) {
			if (!(m[1] in opt)) throw new Error('unknown option ' + a);
			opt[m[1]] = Number(m[2]);
		} else {
			names.push(a.replace(/\.txt$/, ''));
		}
	}
	const all = names.length === 0;
	if (all) {
		names = fs.readdirSync(path.join(ROOT, 'scenarios')).filter((n) => n.endsWith('.txt')).map((n) => n.slice(0, -4)).sort();
	}
	fs.mkdirSync(OUT, { recursive: true });

	let first = true;
	for (const name of names) {
		const paramLog = first ? [] : null;
		runScenario(name, opt, paramLog);
		if (first) {
			writeParams(path.join(OUT, 'params.json'), paramLog);
			console.log('params: ' + paramLog.length + ' calls -> out-js/params.json');
		}
		first = false;
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
