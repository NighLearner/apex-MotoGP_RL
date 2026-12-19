// Reads a race recorded on this computer's own copy of the game (src/rec.js, tools/perf/races/<id>.ndjson) and says how
// the player drove against the AI cars: the settings, the laps, the wheels off the road, every change of place with
// what was going on at that moment, and where on the lap the player was quicker or slower than the quickest AI car.
//   node tools/circuits/drive-read.mjs [file]        (default: the newest recording)
import fs from 'node:fs';
const dir = new URL('../perf/races/', import.meta.url), newest = () => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.ndjson')).sort().pop() : null;
const file = process.argv[2] || (newest() ? new URL(newest(), dir).pathname : null);
if (!file) { console.log('no recording yet: drive a race at localhost and one is written to tools/perf/races/'); process.exit(1); }
let head = null; const rows = [], ai = [], marks = [];
for (const l of fs.readFileSync(file, 'utf8').split('\n')) { if (!l) continue; let j; try { j = JSON.parse(l); } catch { continue; } if (Array.isArray(j)) (j[0] === 'ai' ? ai : rows).push(j); else if (j.k === 'head') head = j; else marks.push(j); }
if (!head || !rows.length) { console.log('nothing to read in ' + file); process.exit(1); }
const C = Object.fromEntries(head.cols.map((c, i) => [c, i])), L = head.len, fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0'), kmh = v => Math.round(v * 3.6);
const race = rows.filter(r => r[C.phase] === 1), dt = head.row, dist = (c, s) => c > 0 ? (c - 1) * L + s : s > L / 2 ? s - L : s;
console.log(`${file.split('/').pop()}`);
console.log(`${head.circuit}, ${head.laps} laps, car ${head.car}. Driving level: ${head.drive}. Opponents: ${head.ai.length} at ${head.level || 'none'}${head.pro ? ' (practised plan' + (head.help ? ', help ' + JSON.stringify(head.help) : ', the plain car') + ')' : head.level === 'pro' ? ' (NO practised plan on this circuit: they drive as Hard)' : ''}. Contact ${head.contact ? 'on' : 'off'}.`);
if (!race.length) { console.log('the race never left the grid'); process.exit(0); }
const secs = f => race.filter(f).length * dt, pad = race.some(r => !(r[C.keys] & 16) && (r[C.stick] !== null || r[C.padThrottle] !== null || r[C.padBrake] !== null)), autoS = secs(r => r[C.keys] & 16);
console.log(`Raced ${fmt(race[race.length - 1][C.raceT])} on ${pad ? 'a controller' : 'the keyboard'}${autoS > 1 ? ' (Auto drive for ' + autoS.toFixed(0) + ' s)' : ''}. Top speed ${kmh(Math.max(...race.map(r => r[C.vx])))} km/h.`);
console.log(`Wheels off the road: one ${secs(r => r[C.offWheels] === 1).toFixed(1)} s, two ${secs(r => r[C.offWheels] === 2).toFixed(1)} s, three ${secs(r => r[C.offWheels] === 3).toFixed(1)} s, all four ${secs(r => r[C.offWheels] === 4).toFixed(1)} s. Touching a barrier or a car hard: ${race.filter((r, i) => r[C.hit] > 0.3 && !(race[i - 1] && race[i - 1][C.hit] > 0.3)).length} times. Full throttle ${(100 * secs(r => r[C.throttle] > 0.95) / (race.length * dt)).toFixed(0)}% of the race, braking ${(100 * secs(r => r[C.brake] > 0.05) / (race.length * dt)).toFixed(0)}%.`);
for (const m of marks) {
  if (m.k === 'lap') console.log(`  lap ${fmt(m.time)}${m.clean ? '' : '  (not counted: all four wheels were off the road at some point, or Auto drive was on)'}`);
  if (m.k === 'back') console.log(`  put back on the road at ${fmt(m.t)} (${m.why})`);
  if (m.k === 'finish') console.log(`  FINISHED ${m.place} of ${m.of} in ${fmt(m.t)}: ${m.order.join(', ')}`);
}
if (!head.ai.length || !ai.length) process.exit(0);
// where all four wheels were off: the stretches, by distance round the lap
const cuts = []; let cur = null;
for (const r of race) { if (r[C.offWheels] === 4) { if (!cur) cuts.push(cur = { t: r[C.raceT], s0: r[C.s], n: 0, v: r[C.vx] }); cur.n++; cur.s1 = r[C.s]; } else cur = null; }
const long = cuts.filter(c => c.n * dt > 0.4);
if (long.length) console.log(`All four wheels off for more than 0.4 s, ${long.length} times: ` + long.slice(0, 14).map(c => `${fmt(c.t)} at ${Math.round(c.s0)} m for ${(c.n * dt).toFixed(1)} s (${kmh(c.v)} km/h)`).join('; '));
// changes of place: the player's row nearest in time to every row of AI cars
const names = head.ai.map(a => a.name || a.id), at = new Map(rows.map(r => [r[C.clock], r])), sign = new Array(names.length).fill(0), events = [];
const near = (t, back, fwd) => race.filter(r => r[C.clock] >= t - back && r[C.clock] <= t + fwd);
for (const a of ai) {
  const me = at.get(a[1]); if (!me || me[C.phase] !== 1) continue; const mine = dist(me[C.crossings], me[C.s]);
  a.slice(2).forEach((c, k) => { const gap = mine - dist(c[3], c[0]), sg = Math.sign(gap);
    if (sign[k] && sg && sg !== sign[k] && Math.abs(gap) < 40) { const w = near(a[1], 2, 2);
      events.push({ t: me[C.raceT], k, got: sg > 0, s: me[C.s], v: me[C.vx], theirs: c[2], off: Math.max(...w.map(r => r[C.offWheels])), hit: Math.max(...w.map(r => r[C.hit])), air: Math.min(...near(a[1], 4, 0).map(r => r[C.air])), brake: w.some(r => r[C.brake] > 0.3), side: me[C.d] - c[1] }); }
    if (sg) sign[k] = sg; });
}
console.log(`Changes of place with the AI cars: you passed one ${events.filter(e => e.got).length} times, one passed you ${events.filter(e => !e.got).length} times.`);
for (const e of events) console.log(`  ${fmt(e.t)} at ${String(Math.round(e.s)).padStart(4)} m: ${e.got ? 'YOU passed ' + names[e.k] : names[e.k] + ' passed you'} (pace ${head.ai[e.k].pace}). You ${kmh(e.v)} km/h, it ${kmh(e.theirs)} km/h${e.brake ? ', in a braking zone' : ''}${e.air < 0.9 ? ', after a slipstream (air ' + e.air.toFixed(2) + ')' : ''}${e.off >= 2 ? ', with ' + e.off + ' of your wheels off the road' : ''}${e.hit > 0.3 ? ', with a hard touch' : ''}, ${Math.abs(e.side).toFixed(1)} m to its ${e.side > 0 ? 'left' : 'right'}.`);
// the player's best lap against the quickest AI car's best lap, in parts of the lap
const lapsOf = (pts) => { const out = []; let cur = null; for (let i = 1; i < pts.length; i++) { const [t0, s0] = pts[i - 1], [t1, s1] = pts[i]; if (s0 > L * 0.75 && s1 < L * 0.25) { const tx = t0 + (t1 - t0) * (L - s0) / (L - s0 + s1); if (cur) { cur.end = tx; out.push(cur); } cur = { start: tx, pts: [] }; } if (cur) cur.pts.push(pts[i]); } return out; };
const timeAt = (lap, s) => { const p = lap.pts; for (let i = 1; i < p.length; i++) if (p[i][1] >= s && p[i - 1][1] <= s) return p[i - 1][0] + (p[i][0] - p[i - 1][0]) * (s - p[i - 1][1]) / (p[i][1] - p[i - 1][1] || 1); return s < p[0][1] ? lap.start : lap.end; };
const bestOf = laps => laps.filter(l => l.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
const mine = bestOf(lapsOf(race.map(r => [r[C.clock], r[C.s]])));
let rival = null, who = -1; names.forEach((_, k) => { const b = bestOf(lapsOf(ai.map(a => [a[1], a[2 + k][0]]))); if (b && (!rival || b.end - b.start < rival.end - rival.start)) { rival = b; who = k; } });
if (mine && rival) {
  const STEP = 250, parts = [];
  for (let s = 0; s < L - 1; s += STEP) { const e = Math.min(L - 0.5, s + STEP), a = (e > s ? timeAt(mine, e) : mine.end) - timeAt(mine, s || 0.5), b = timeAt(rival, e) - timeAt(rival, s || 0.5); parts.push({ s, d: a - b }); }
  console.log(`Your best lap ${fmt(mine.end - mine.start)} against the quickest AI lap ${fmt(rival.end - rival.start)} (${names[who]}), by 250 m of the lap (below zero: you were quicker there):`);
  console.log('  ' + parts.map(p => `${p.s}: ${p.d > 0 ? '+' : ''}${p.d.toFixed(2)}`).join('  '));
  const g = [...parts].sort((a, b) => a.d - b.d); console.log(`  you gain most at ${g.slice(0, 3).map(p => p.s + ' m (' + p.d.toFixed(2) + ' s)').join(', ')}; you lose most at ${g.slice(-3).reverse().map(p => p.s + ' m (+' + p.d.toFixed(2) + ' s)').join(', ')}.`);
}
