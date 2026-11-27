// The made-up circuits: simple shapes to go fast on, not real places. Each is a few corner points joined by straights,
// every corner rounded to its own radius. They are written to public/circuits/<id>.json in the same form as the real
// circuits and given a row in public/circuits/index.json (build.py keeps made-up rows when it rebuilds the index).
//   node tools/circuits/made.mjs            every circuit below
//   node tools/circuits/made.mjs oval       only that one
import fs from 'node:fs';
const dir = new URL('../../public/circuits/', import.meta.url), r2 = v => Math.round(v * 100) / 100, STEP = 90, ARC = 9; // a point every 9 degrees of turn, and up to 90 m apart on a straight

// corners: [x, z, radius] in metres, in the order they are driven, the lap closing from the last to the first.
// start: [the straight after which corner, how far along it the start line is (0 to 1)].
const MADE = [
  { id: 'oval', name: 'Speed Oval', fullName: 'Browser GP Speed Oval', country: 'Speedway', width: 16, turns: 4,
    what: 'two 900 m straights and two half-circle turns of 200 m radius',
    corners: [[-650, 200, 200], [650, 200, 200], [650, -200, 200], [-650, -200, 200]], start: [0, 0.56] },
  { id: 'trioval', name: 'Tri-Oval', fullName: 'Browser GP Tri-Oval', country: 'Speedway', width: 16, turns: 3,
    what: 'three straights and three turns, each turn tighter than the last',
    corners: [[-760, 240, 210], [760, 240, 150], [-130, -520, 100]], start: [0, 0.55] },
  { id: 'paperclip', name: 'Paperclip', fullName: 'Browser GP Paperclip', country: 'Sprint', width: 14, turns: 2,
    what: 'two 1,400 m straights joined by two hairpins of 60 m radius',
    corners: [[-760, 60, 60], [760, 60, 60], [760, -60, 60], [-760, -60, 60]], start: [0, 0.5] },
  { id: 'eight', name: 'Figure Eight', fullName: 'Browser GP Figure Eight', country: 'Crossover', width: 14, turns: 2,
    what: 'two loops of 137 m radius joined by two straights that cross, one over the other on a bridge',
    corners: [[-520, 200, 137.3], [520, -200, 137.3], [520, 200, 137.3], [-520, -200, 137.3]], start: [0, 0.24] }
];

function build(m) {
  const C = m.corners, n = C.length, sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = v => Math.hypot(v[0], v[1]), unit = v => { const l = len(v); return [v[0] / l, v[1] / l]; };
  // each corner: where its arc starts and ends, and the arc's points
  const arcs = C.map((V, i) => {
    const P = C[(i + n - 1) % n], N = C[(i + 1) % n], u = unit(sub(P, V)), w = unit(sub(N, V)), R = V[2];
    const th = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1]))), t = R / Math.tan(th / 2), mid = unit([u[0] + w[0], u[1] + w[1]]), d = R / Math.sin(th / 2);
    const c = [V[0] + mid[0] * d, V[1] + mid[1] * d], a = [V[0] + u[0] * t, V[1] + u[1] * t], b = [V[0] + w[0] * t, V[1] + w[1] * t];
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]); let sweep = Math.atan2(b[1] - c[1], b[0] - c[0]) - a0; while (sweep > Math.PI) sweep -= 2 * Math.PI; while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const k = Math.max(2, Math.ceil(Math.abs(sweep) * 180 / Math.PI / ARC)), pts = [];
    for (let j = 0; j < k; j++) { const g = a0 + sweep * j / k; pts.push([c[0] + R * Math.cos(g), c[1] + R * Math.sin(g)]); } // from the arc's start up to, not including, its end
    return { a, b, t, pts, arcLen: Math.abs(sweep) * R, gap: Math.abs(sweep) * R / k };
  });
  // the lap from the start of the start straight: straight, corner, straight, corner ... The start straight has a
  // point exactly on the start line; afterwards the list is turned so that point comes first.
  const pts = [], [s0, f] = m.start, straights = []; let length = 0, line = 0;
  for (let q = 0; q < n; q++) {
    const i = (s0 + q) % n, j = (i + 1) % n, A = arcs[i].b, B = arcs[j].a, L = len(sub(B, A)), d = unit(sub(B, A));
    if (arcs[i].t + arcs[j].t > len(sub(C[j], C[i])) + 0.01) throw new Error(`${m.id}: the corners at each end of straight ${i} do not fit on it`);
    straights.push(Math.round(L)); length += L + arcs[j].arcLen;
    // points along the straight: close together beside each turn (as close as the turn's own points) and widening to
    // STEP in the middle, because the game's curve through the points kinks where their spacing jumps
    let at = [0]; const near = (gap, far) => { for (let s = gap, g = gap; s < far; g = Math.min(STEP, g * 1.5), s += g) at.push(s); return at; };
    near(arcs[i].gap, L / 2); const back = []; { const keep = at; at = back; near(arcs[j].gap, L / 2); at = keep; } at.push(...back.map(s => L - s).reverse());
    if (q === 0) { at = at.filter(s => Math.abs(s - f * L) > 25); at.push(f * L); }
    at = at.filter(s => s < L - 1).sort((a, b) => a - b);
    if (q === 0) line = at.findIndex(s => Math.abs(s - f * L) < 0.01);
    for (const s of at) pts.push([A[0] + d[0] * s, A[1] + d[1] * s]);
    pts.push(...(L > 1 ? arcs[j].pts : arcs[j].pts.slice(1))); // with no straight between two corners the second arc carries on from the first
  }
  if (line < 0) throw new Error(m.id + ': no point on the start line');
  const lap = [...pts.slice(line), ...pts.slice(0, line)].map(p => [r2(p[0]), r2(p[1]), 0]);
  const area = lap.reduce((a, p, i) => { const q = lap[(i + 1) % lap.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2; // below zero = anticlockwise in the game (Interlagos is, Monza is not)
  return { lap, length, straights, area };
}

const only = process.argv.slice(2), ip = new URL('index.json', dir), index = JSON.parse(fs.readFileSync(ip, 'utf8'));
for (const m of MADE) {
  if (only.length && !only.includes(m.id)) continue;
  const b = build(m);
  const doc = {
    id: m.id, name: m.name, fullName: m.fullName, country: m.country, countryCode: 'ZZ', city: '', made: true,
    lengthKm: Math.round(b.length) / 1000, turns: m.turns, direction: m.id === 'eight' ? 'both ways' : b.area < 0 ? 'anticlockwise' : 'clockwise', firstGrandPrix: null,
    width: m.width, elevationChangeM: m.id === 'eight' ? 6 : 0, heights: m.id === 'eight' ? 'flat but for the bridge the game builds where the lap crosses itself' : 'flat',
    source: `Made for Browser GP by tools/circuits/made.mjs: ${m.what}. Not a real place.`,
    pts: b.lap
  };
  fs.writeFileSync(new URL(m.id + '.json', dir), JSON.stringify(doc));
  const row = {}; for (const f of ['id', 'name', 'fullName', 'country', 'countryCode', 'city', 'lengthKm', 'turns', 'direction', 'firstGrandPrix', 'elevationChangeM', 'heights']) row[f] = doc[f];
  row.made = true; row.file = m.id + '.json';
  index.circuits = [...index.circuits.filter(c => c.id !== m.id), row];
  console.log(`${m.id.padEnd(10)} ${doc.lengthKm} km, ${b.lap.length} points, ${doc.direction}, ${m.width} m wide, straights ${b.straights.join(' / ')} m`);
}
fs.writeFileSync(ip, JSON.stringify(index, null, 1));
