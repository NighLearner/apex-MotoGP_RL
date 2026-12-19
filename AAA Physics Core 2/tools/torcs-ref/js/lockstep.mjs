// Step-by-step check of the JavaScript port against the native code, free of accumulated drift.
//
//   sh lockstep/build.sh                      (once; needs harness/build/obj from harness/build.sh)
//   node lockstep.mjs [scenario or file.txt ...] [--tol=1e-5] [--show=12] [--height=0.2] [--skill=3] [--tire=0]
//
// For every step k: the complete native car state after step k-1 is copied into the JavaScript
// car, one JavaScript step is run with the scenario's controls, and the result is compared with
// the native state after step k (members listed in lockstep/fields.mjs). A translation mistake
// shows as a large one-step error in whatever is active at that moment; float rounding shows as
// about 1e-7 of a member's size, more where large numbers cancel (accelerations, suspension speed).
// Error = |js - native| / (largest |native| of that member in the run).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { STATE, CONFIG } from './lockstep/fields.mjs';
import { makeStrip, readScenario, startY, CAR, TRACK, ROOT } from './run.mjs';
import { createSim } from '../../../src/torcs/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DBG = path.join(ROOT, 'out-js/dbg');
const f = Math.fround;

const opt = { tol: 1e-5, show: 12, height: 0.2, skill: 3, tire: 0 };
let names = [];
for (const a of process.argv.slice(2)) {
	const m = /^--(\w+)=(.*)$/.exec(a);
	if (m) opt[m[1]] = Number(m[2]); else names.push(a);
}
if (!names.length) {
	names = fs.readdirSync(path.join(ROOT, 'scenarios')).filter((n) => n.endsWith('.txt')).map((n) => n.slice(0, -4)).sort();
}

const getter = (p) => new Function('car', 'return car.' + p);
const setter = (p) => new Function('car', 'v', 'car.' + p + ' = v');
const stateGet = STATE.map(getter);
const stateSet = STATE.map((p) => (p.startsWith('ctrl.') ? null : setter(p)));
const configGet = CONFIG.map(getter);

function same(a, b) { return a === b || (Number.isNaN(a) && Number.isNaN(b)); }

for (const arg of names) {
	const file = arg.endsWith('.txt') ? path.resolve(arg) : path.join(ROOT, 'scenarios', arg + '.txt');
	const name = path.basename(file, '.txt');
	const bin = path.join(DBG, name + '.bin');
	execFileSync(path.join(DBG, 'dump'), [CAR, TRACK, file, bin, String(opt.height), String(opt.skill), String(opt.tire)]);
	const buf = fs.readFileSync(bin);
	const data = new Float64Array(buf.buffer, buf.byteOffset, buf.byteLength / 8);
	fs.unlinkSync(bin);
	const NS = STATE.length, NC = CONFIG.length;
	const nSteps = (data.length - NC) / NS - 1;	// fewer than the scenario's when the car was taken out of the race
	const rec = (k, i) => data[NC + k * NS + i];

	const { y0, lines } = readScenario(file);
	const sim = createSim(fs.readFileSync(CAR, 'utf8'), makeStrip(TRACK), {
		x: 0, y: startY(y0), yaw: 0, heightInit: f(opt.height), skillLevel: opt.skill, tireFactor: opt.tire, maxDammage: 10000
	});
	const car = sim.simu;

	console.log('== ' + name + ' (' + nSteps + ' steps)');
	let cfgBad = 0;
	for (let i = 0; i < NC; i++) {
		const a = data[i], b = configGet[i](car);
		if (!same(a, b) && Math.abs(a - b) > 2e-7 * Math.max(Math.abs(a), 1e-30)) {
			cfgBad++;
			console.log('  config ' + CONFIG[i] + ': native ' + a + ' js ' + b);
		}
	}
	console.log('  after SimConfig: ' + (NC - cfgBad) + ' of ' + NC + ' set-up values agree to 2e-7');

	const fieldMax = new Float64Array(NS);
	for (let k = 0; k <= nSteps; k++) for (let i = 0; i < NS; i++) fieldMax[i] = Math.max(fieldMax[i], Math.abs(rec(k, i)));
	for (let i = 0; i < NS; i++) {
		const a = rec(0, i), b = stateGet[i](car);
		if (!same(a, b) && Math.abs(a - b) > 2e-7 * Math.abs(a)) console.log('  start ' + STATE[i] + ': native ' + a + ' js ' + b);
	}

	const worst = new Float64Array(NS), worstK = new Int32Array(NS), worstA = new Float64Array(NS), worstB = new Float64Array(NS);
	const over = new Int32Array(NS);
	let li = 0;
	for (let k = 1; k <= nSteps; k++) {
		for (let i = 0; i < NS; i++) if (stateSet[i]) stateSet[i](car, rec(k - 1, i));
		while (k > lines[li].endStep) li++;
		const l = lines[li];
		sim.step({ steer: l.steer, accelCmd: l.accel, brakeCmd: l.brake, clutchCmd: l.clutch, gear: l.gear });
		for (let i = 0; i < NS; i++) {
			const a = rec(k, i), b = stateGet[i](car);
			if (same(a, b)) continue;
			const e = Math.abs(a - b) / Math.max(fieldMax[i], 1e-12);
			if (e > opt.tol) over[i]++;
			if (e > worst[i] || Number.isNaN(e)) { worst[i] = e; worstK[i] = k; worstA[i] = a; worstB[i] = b; }
		}
	}
	const iColl = STATE.indexOf('collision'), iDmg = STATE.indexOf('dammage');
	let collSteps = 0;
	for (let k = 1; k <= nSteps; k++) if (rec(k, iColl) !== 0) collSteps++;
	console.log('  native run: chassis touched the ground in ' + collSteps + ' steps, final damage ' + rec(nSteps, iDmg) + ', final gear ' + rec(nSteps, STATE.indexOf('transmission.gearbox.gear')));
	const order = Array.from({ length: NS }, (_, i) => i).sort((p, q) => worst[q] - worst[p]);
	const nOver = order.filter((i) => worst[i] > opt.tol).length;
	console.log('  members with a one-step error above ' + opt.tol + ': ' + nOver + ' of ' + NS + '. Largest:');
	for (const i of order.slice(0, opt.show)) {
		console.log('    ' + STATE[i].padEnd(34) + ' err ' + worst[i].toExponential(2) + ' at step ' + String(worstK[i]).padEnd(6) +
			' (t=' + (worstK[i] * 0.002).toFixed(3) + ') native ' + worstA[i].toPrecision(9) + ' js ' + worstB[i].toPrecision(9) +
			'  steps over: ' + over[i]);
	}
	console.log('');
}
