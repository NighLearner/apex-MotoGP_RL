// The Speed Oval: a made-up circuit of two long straights and two wide half-circle turns, flat, run anticlockwise like
// the real ovals. It is written to public/circuits/oval.json in the same form as the real circuits and added to
// public/circuits/index.json (build.py keeps made-up circuits in the index when it rebuilds it).
//   node tools/circuits/oval.mjs            the circuit as shipped
//   S=900 R=200 W=16 node tools/circuits/oval.mjs      another size: straight length, turn radius, road width, in metres
import fs from 'node:fs';
const S = +(process.env.S || 900), R = +(process.env.R || 200), W = +(process.env.W || 16), LINE = +(process.env.LINE || 0.56); // LINE: how far along the main straight the start line is
const dir = new URL('../../public/circuits/', import.meta.url), r2 = v => Math.round(v * 100) / 100;

// one lap from the start of the main straight: along it (+x, at z = R), round turns 1 and 2, back along the far straight, round turns 3 and 4
const lap = [], STEP = 90, ARC = 9; // a point every 90 m of straight and every 9 degrees of turn
for (let x = -S / 2; x < S / 2 - 1; x += STEP) lap.push([x, R]);
for (let a = 0; a < 180; a += ARC) lap.push([S / 2 + R * Math.sin(a * Math.PI / 180), R * Math.cos(a * Math.PI / 180)]);
for (let x = S / 2; x > -S / 2 + 1; x -= STEP) lap.push([x, -R]);
for (let a = 180; a < 360; a += ARC) lap.push([-S / 2 + R * Math.sin(a * Math.PI / 180), R * Math.cos(a * Math.PI / 180)]);
// the lap starts at the start line: the point of the main straight nearest to it comes first
const k = Math.round(LINE * S / STEP), pts = [...lap.slice(k), ...lap.slice(0, k)].map(p => [r2(p[0]), r2(p[1]), 0]);
const area = pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2; // below zero = anticlockwise in the game (Interlagos is, Monza is not)
const length = 2 * S + 2 * Math.PI * R;

const doc = {
  id: 'oval', name: 'Speed Oval', fullName: 'Browser GP Speed Oval', country: 'Speedway', countryCode: 'ZZ', city: '', made: true,
  lengthKm: Math.round(length) / 1000, turns: 4, direction: area < 0 ? 'anticlockwise' : 'clockwise', firstGrandPrix: null,
  width: W, elevationChangeM: 0, heights: 'flat',
  source: `Made for Browser GP by tools/circuits/oval.mjs: two ${S} m straights and two half-circle turns of ${R} m radius. Not a real place.`,
  pts
};
fs.writeFileSync(new URL('oval.json', dir), JSON.stringify(doc));
const ip = new URL('index.json', dir), index = JSON.parse(fs.readFileSync(ip, 'utf8')), row = {};
for (const f of ['id', 'name', 'fullName', 'country', 'countryCode', 'city', 'lengthKm', 'turns', 'direction', 'firstGrandPrix', 'elevationChangeM', 'heights']) row[f] = doc[f];
row.made = true; row.file = 'oval.json';
index.circuits = [...index.circuits.filter(c => c.id !== 'oval'), row];
fs.writeFileSync(ip, JSON.stringify(index, null, 1));
console.log(`oval: ${doc.lengthKm} km, ${pts.length} points, ${doc.direction}, ${W} m wide, start line ${Math.round(k * STEP)} m along the main straight`);
