// Compares ../out-js with ../out-native, and prints sanity numbers for the JavaScript output.
//
//   node compare.mjs [scenario ...] [--limit=0.001] [--until=T] [--a=../out-native] [--b=../out-js]
//
// --until=T compares only the rows up to time T (to separate a calm part from what follows).
//
// Per scenario and column: the largest absolute difference and its time, and the first time the
// difference passes the column's limit (limit * the column's scale below). yaw is compared
// modulo 2*pi. Also compares params.json entry by entry.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const G = 9.80665;

const opt = { limit: 0.001, until: Infinity, a: path.join(ROOT, 'out-native'), b: path.join(ROOT, 'out-js') };
let names = [];
for (const arg of process.argv.slice(2)) {
	const m = /^--(\w+)=(.*)$/.exec(arg);
	if (m) {
		opt[m[1]] = (m[1] === 'limit' || m[1] === 'until') ? Number(m[2]) : path.resolve(m[2]);
	} else {
		names.push(arg.replace(/\.(txt|csv)$/, ''));
	}
}
if (!names.length) {
	names = fs.readdirSync(path.join(ROOT, 'scenarios')).filter((n) => n.endsWith('.txt')).map((n) => n.slice(0, -4)).sort();
}

// How big a column's numbers are, so one limit can serve all columns.
const SCALE = {
	X: 1, Y: 1, Z: 1, roll: 1, pitch: 1, yaw: 1, vx: 1, vy: 1, vz: 1, yawRate: 1,
	rpm: 100, gear: 1, w0: 10, w1: 10, w2: 10, w3: 10, fz0: 1000, fz1: 1000, fz2: 1000, fz3: 1000
};

function readCsv(file) {
	const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
	const cols = lines[0].split(',');
	const rows = lines.slice(1).map((l) => l.split(',').map(Number));
	return { cols, rows };
}

function pad(s, n) { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function num(x) { return Math.abs(x) >= 1000 ? x.toFixed(1) : Math.abs(x) >= 1 ? x.toFixed(4) : x.toPrecision(3); }

function sanity(name, csv) {
	const c = (k) => csv.cols.indexOf(k);
	const rows = csv.rows;
	let bad = 0;
	for (const r of rows) for (const v of r) if (!Number.isFinite(v)) bad++;
	const out = ['  no NaN/inf: ' + (bad === 0 ? 'ok' : bad + ' bad values')];

	let top = 0, topT = 0, topS = 0, topST = 0;
	for (const r of rows) {
		if (r[c('vx')] > top) { top = r[c('vx')]; topT = r[0]; }
		const sp = Math.hypot(r[c('vx')], r[c('vy')]);
		if (sp > topS) { topS = sp; topST = r[0]; }
	}
	out.push('  top forward speed ' + top.toFixed(2) + ' m/s (' + (top * 3.6).toFixed(1) + ' km/h) at t=' + topT.toFixed(2) +
		'; top speed any direction ' + topS.toFixed(2) + ' m/s at t=' + topST.toFixed(2));

	// Deceleration of the speed (any direction) over a window, in g.
	const decel = (t0, t1) => {
		const a = rows.find((r) => r[0] >= t0 - 1e-9);
		const b = rows.find((r) => r[0] >= t1 - 1e-9);
		if (!a || !b) return null;
		const va = Math.hypot(a[c('vx')], a[c('vy')]);
		const vb = Math.hypot(b[c('vx')], b[c('vy')]);
		return { g: (va - vb) / (b[0] - a[0]) / G, va, vb };
	};
	if (name === 'launch_brake') {
		// full brake from t = 20 s
		for (const [t0, t1] of [[20.2, 20.7], [22.0, 22.5]]) {
			const d = decel(t0, t1);
			if (d) out.push('  braking, t=' + t0 + '..' + t1 + ': ' + d.g.toFixed(3) + ' g (speed ' + d.va.toFixed(2) + ' -> ' + d.vb.toFixed(2) + ' m/s)');
		}
		let best = 0, bestT = 0;
		for (let i = 0; i + 5 < rows.length; i++) {
			if (rows[i][0] < 20.0) continue;
			const va = Math.hypot(rows[i][c('vx')], rows[i][c('vy')]);
			const vb = Math.hypot(rows[i + 5][c('vx')], rows[i + 5][c('vy')]);
			const g = (va - vb) / (rows[i + 5][0] - rows[i][0]) / G;
			if (g > best) { best = g; bestT = rows[i][0]; }
		}
		out.push('  braking, best 0.1 s: ' + best.toFixed(3) + ' g at t=' + bestT.toFixed(2));
	}
	if (name === 'grass_coast') {
		// clutch in, no throttle from t = 10 s, all four wheels on grass
		const d = decel(11.0, 14.0);
		if (d) out.push('  coasting on grass, t=11..14: ' + d.g.toFixed(4) + ' g = ' + (d.g * G).toFixed(3) + ' m/s2 (speed ' + d.va.toFixed(2) + ' -> ' + d.vb.toFixed(2) + ' m/s)');
	}
	return out;
}

function compareCsv(name, A, B) {
	const out = [];
	if (A.cols.join() !== B.cols.join()) out.push('  header differs');
	let n = Math.min(A.rows.length, B.rows.length);
	while (n > 0 && A.rows[n - 1][0] > opt.until + 1e-9) n--;
	if (A.rows.length !== B.rows.length) out.push('  row count differs: ' + A.rows.length + ' vs ' + B.rows.length);
	out.push('  ' + pad('column', 9) + pad('max |diff|', 13) + pad('at t', 9) + pad('native', 14) + pad('js', 14) + 'first t with |diff| > limit');
	for (let ci = 1; ci < A.cols.length; ci++) {
		const col = A.cols[ci];
		const lim = opt.limit * (SCALE[col] || 1);
		let max = 0, maxI = 0, first = -1;
		for (let i = 0; i < n; i++) {
			let d = B.rows[i][ci] - A.rows[i][ci];
			if (col === 'yaw') {
				while (d > Math.PI) d -= 2 * Math.PI;
				while (d < -Math.PI) d += 2 * Math.PI;
			}
			d = Math.abs(d);
			if (d > max) { max = d; maxI = i; }
			if (first < 0 && d > lim) first = i;
		}
		out.push('  ' + pad(col, 9) + pad(num(max), 13) + pad(A.rows[maxI][0].toFixed(2), 9) +
			pad(num(A.rows[maxI][ci]), 14) + pad(num(B.rows[maxI][ci]), 14) +
			(first < 0 ? '-' : A.rows[first][0].toFixed(2) + ' (limit ' + num(lim) + ')'));
	}
	return out;
}

function compareParams(fa, fb) {
	const A = JSON.parse(fs.readFileSync(fa, 'utf8'));
	const B = JSON.parse(fs.readFileSync(fb, 'utf8'));
	const out = ['params.json: ' + A.length + ' native entries, ' + B.length + ' js entries'];
	let diff = 0;
	const n = Math.max(A.length, B.length);
	for (let i = 0; i < n; i++) {
		const a = A[i], b = B[i];
		if (!a || !b) { diff++; out.push('  #' + i + ' only in ' + (a ? 'native' : 'js') + ': ' + JSON.stringify(a || b)); continue; }
		const same = a.path === b.path && a.key === b.key && a.unit === b.unit && a.default === b.default && a.value === b.value;
		if (!same) {
			diff++;
			if (diff <= 40) out.push('  #' + i + ' native ' + JSON.stringify(a) + '\n       js     ' + JSON.stringify(b));
		}
	}
	out.push(diff === 0 ? '  every entry is the same (path, key, unit, default, value)' : '  ' + diff + ' entries differ');
	return out;
}

const haveNative = fs.existsSync(opt.a) && fs.readdirSync(opt.a).some((n) => n.endsWith('.csv'));

if (haveNative && fs.existsSync(path.join(opt.a, 'params.json')) && fs.existsSync(path.join(opt.b, 'params.json'))) {
	console.log(compareParams(path.join(opt.a, 'params.json'), path.join(opt.b, 'params.json')).join('\n'));
	console.log('');
}

for (const name of names) {
	const fb = path.join(opt.b, name + '.csv');
	if (!fs.existsSync(fb)) { console.log(name + ': no js output (' + fb + ')'); continue; }
	const B = readCsv(fb);
	console.log('== ' + name + ' (' + B.rows.length + ' rows)');
	console.log(sanity(name, B).join('\n'));
	const fa = path.join(opt.a, name + '.csv');
	if (fs.existsSync(fa)) {
		console.log(compareCsv(name, readCsv(fa), B).join('\n'));
	} else {
		console.log('  no native output to compare with (' + fa + ')');
	}
	console.log('');
}
