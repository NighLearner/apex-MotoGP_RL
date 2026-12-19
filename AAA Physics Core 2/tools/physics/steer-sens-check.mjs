// Keyboard steering and Stick steering settings on the 2026 car: a held stick push and a held arrow key at 200 km/h on
// Monza's main straight, front wheel angle after 0.5 s (stick) or 0.25 s (key), at each setting. Fails if a setting
// does nothing, or if the assist-on stick at Normal moved from today's feel. node tools/physics/steer-sens-check.mjs
import fs from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
import { loadLibre } from '../../src/libreCar.js';
import { raceLine } from '../../src/raceline.js';
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8'));
const T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), 11), line = raceLine(T);
const START = T.len - 1050, V = 200 / 3.6;
const STICK = [['Very gentle', 2], ['Normal', 1.25], ['Very sharp', 0.8]], KEYS = [['Very slow', 0.5], ['Normal', 1], ['Very fast', 2]];
async function run(input, secs, keys, stick) {
  const tc = await loadLibre(T, line); tc.place(START, 0, 0, V); tc.setSens(keys, stick);
  const h0 = tc.car.h; let peak = 0;
  for (let t = 0; t < secs; t += tc.H) { tc.step(input); peak = Math.max(peak, Math.abs(tc.car.delta)); }
  return { wheel: +(peak * 57.2958).toFixed(2), turned: +(Math.abs(Math.atan2(Math.sin(tc.car.h - h0), Math.cos(tc.car.h - h0))) * 57.2958).toFixed(1) };
}
const out = {}, fails = [];
for (const assist of [false, true]) for (const s of [0.15, 0.3]) {
  const row = out[`stick ${s} assist ${assist ? 'on' : 'off'}`] = {};
  for (const [n, p] of STICK) row[n] = await run({ accel: true, steer: s, assists: { steer: assist, abs: true, tc: true } }, 0.5, 1, p);
  const w = STICK.map(([n]) => row[n].wheel);
  if (!(w[0] < w[1] && w[1] < w[2])) fails.push(`stick ${s} assist ${assist}: setting does not order the wheel angle ${w}`);
}
// before this change the assist-on stick at 0.15 / 0.30 gave 0.66 / 1.33 deg (the Discord session's probe, 16 Dec)
const keep = { 0.15: 0.66, 0.3: 1.33 };
for (const s of [0.15, 0.3]) { const w = out[`stick ${s} assist on`].Normal.wheel; if (Math.abs(w - keep[s]) > 0.05) fails.push(`assist-on Normal at ${s} moved: ${w} deg, was ${keep[s]}`); }
const krow = out['right key held'] = {};
for (const [n, k] of KEYS) krow[n] = await run({ accel: true, right: true, assists: { steer: true, abs: true, tc: true } }, 0.25, k, 1.25);
const kw = KEYS.map(([n]) => krow[n].wheel);
if (!(kw[0] < kw[1] && kw[1] < kw[2])) fails.push(`key setting does not order the wheel angle ${kw}`);
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(22), Object.entries(v).map(([n, r]) => `${n} ${r.wheel} deg (car ${r.turned} deg)`).join(' | '));
console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'all passed');
process.exit(fails.length ? 1 : 0);
