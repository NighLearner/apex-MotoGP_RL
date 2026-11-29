// Made-up drivers for the circuit leaderboards, so a new player lands on a board with a field to climb instead of an
// empty one. Asked for by the owner. They are not real players: every one is marked on the server (seed = 1), the admin
// page counts them apart from players, and one call takes them all out again.
//
//   node tools/board/seed.mjs                      a dry run against the live site: prints what it would add, sends nothing
//   SEND=1 node tools/board/seed.mjs               adds them to the live boards (needs ADMIN_KEY.txt beside package.json)
//   UNSEED=1 node tools/board/seed.mjs             takes every made-up lap out again
//   BASE=http://localhost:8788 ...                 the same against the Cloudflare version run locally (npx wrangler@4 dev --port 8788)
//
// The rules it keeps:
//   - 50 to 100 drivers a circuit, drawn from one pool of about 240, each with a steady level of skill, so the same
//     names stand in roughly the same order from circuit to circuit, as real players do.
//   - No made-up lap beats the fastest real lap on a circuit: the real leader stays first.
//   - Times are spread as the real Monza board is: the quickest a few per cent off the pace, most 10 to 30 per cent off.
//   - A made-up driver never takes a name a real player has on any board (the server also refuses names that are claimed).
//   - Today's track and the weekly points are left alone: those are for real laps only.
// It is the same every time it runs (the random numbers come from a fixed seed), so the dry run shows what SEND adds.
import fs from 'node:fs';

const BASE = (process.env.BASE || 'https://f1.honkpop.com').replace(/\/$/, ''), local = /^http:\/\/(localhost|127\.0\.0\.1):/.test(BASE);
const key = () => process.env.KEY || (local ? 'local-test-key' : fs.readFileSync(new URL('../../ADMIN_KEY.txt', import.meta.url), 'utf8').trim());
const admin = async (path, body) => { const r = await fetch(BASE + '/admin/api/' + path, { method: 'POST', headers: { Authorization: 'Bearer ' + key(), 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
if (process.env.UNSEED) { console.log(await admin('unseed')); process.exit(0); }
// One field of made-up drivers at a time. With some already on the boards this would read their laps as real ones and
// add a second, different field on top: take the first out (UNSEED=1) before adding again.
{ const r = await fetch(BASE + '/admin/api/summary?since=all', { headers: { Authorization: 'Bearer ' + key() } }), b = r.ok ? (await r.json()).board : null;
  if (!b) { console.log('the admin page did not answer (' + r.status + '): is the key right?'); process.exit(1); }
  if (b.made_up) { console.log(`${b.made_up} made-up laps are on the boards already. UNSEED=1 takes them out; nothing was added.`); process.exit(1); } }

// The test driver's flying lap on every circuit, in seconds (node tools/circuits/drive-check.mjs <ids>, second lap, 29 Nov 2026).
// Real players' best laps run from about 0.87 of it (the ovals) to about 1.0 (Monaco, Silverstone).
const REF = { monza: 93.22, spa: 118.63, silverstone: 103.70, monaco: 83.91, suzuka: 103.04, interlagos: 81.10, cota: 111.23, zandvoort: 84.96, imola: 90.34, redbullring: 75.98, bahrain: 101.96, yasmarina: 100.22,
  hungaroring: 90.72, catalunya: 86.35, montreal: 83.44, mexico: 88.94, shanghai: 107.17, baku: 115.90, jeddah: 104.27, miami: 99.51, lusail: 97.63, madrid: 112.19, sepang: 105.76,
  oval: 37.22, trioval: 35.48, paperclip: 46.32, eight: 33.92, harbor: 50.0 };
const MENU = ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos', 'oval', 'trioval', 'paperclip', 'eight'], OVALS = ['oval', 'trioval', 'paperclip', 'eight', 'harbor'];

// random numbers from a fixed seed
let seed = 20261129; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = a => a[Math.floor(rnd() * a.length)], gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// names in the styles the real boards show: ZACKY, Zlatan44, Marcus_Ice, firstlap, horace2109, rockingMan, Prxn, pacers_nation
const FIRST = 'liam noah mateo lucas leo arjun rohan aditya kabir vivaan ishaan aarav dev yuto haruto ren sota kaito riku harry thiago santi benja joaquin tomas rafael pedro joao miguel pablo alvaro hugo dani emre kerem mert arda louis jules theo nathan ethan mason caleb owen wyatt luca marco felix jonas lars erik sven tariq omar zaid amir kenji taro min jun wei chen ivan dima sam ben tom josh ryan kyle cole jake zane eli finn noel ravi sid yash neil ankit varun karan nikhil sahil manu enzo bruno caio luan diego ivo milan filip jan piotr kuba olek andre marc pol iker unai sergi ale gio teo vito sara mia zoe ava ana lena nora iris maya kira aiko priya anya ines lola'.split(' ');
const WORD = 'apex turbo drift brake late kerb slip pole grid lap sector purple chicane tyre boxbox undercut stint flatout redline downforce oversteer slick pitlane racer driver pilot gp speed fast quick rapid night storm ghost shadow wolf fox tiger falcon cobra viper rocket comet nova pixel byte glitch noob sim rig wheel pedal throttle clutch gear rev vroom zoom dash blitz flash bolt ace king boss chief duke'.split(' ');
const LAND = 'us in jp uk ar br es tr fr ca de it mx nl pl au'.split(' ');
const cap = s => s[0].toUpperCase() + s.slice(1), digits = () => { const k = rnd(); return k < 0.4 ? String(int(1, 99)).padStart(2, '0') : k < 0.75 ? String(int(1994, 2011)) : k < 0.9 ? String(int(1, 9)) : String(int(100, 999)); };
const STYLES = [
  [10, () => pick(FIRST)], [14, () => cap(pick(FIRST)) + digits()], [8, () => pick(FIRST) + digits()], [9, () => cap(pick(FIRST)) + '_' + cap(pick(WORD))], [6, () => pick(WORD) + '_' + pick(FIRST)],
  [8, () => pick(FIRST).toUpperCase() + (rnd() < 0.4 ? pick(['Y', 'X', 'Z', 'O']) : '')], [9, () => pick(WORD) + cap(pick(WORD))], [9, () => pick(WORD) + digits()],
  [5, () => cap(pick(FIRST).replace(/[aeiou]/g, '') + pick(['x', 'n', 'z', 'r']))], [10, () => pick(WORD) + pick(WORD)], [5, () => pick(FIRST) + '_' + pick(LAND)], [4, () => pick(WORD).toUpperCase() + digits()], [3, () => cap(pick(WORD)) + cap(pick(FIRST))],
];
const total = STYLES.reduce((a, s) => a + s[0], 0), name = () => { let k = rnd() * total; for (const [w, f] of STYLES) { if ((k -= w) < 0) return f(); } return pick(FIRST); };
const TEAMS = [['ferrari', 46], ['mclaren', 11], ['mercedes', 11], ['red-bull-racing', 11], ['aston-martin', 5], ['williams', 4], ['alpine', 3], ['audi', 3], ['cadillac', 3], ['haas', 2], ['racing-bulls', 1]];
const team = () => { let k = rnd() * 100; for (const [id, w] of TEAMS) { if ((k -= w) < 0) return id; } return 'ferrari'; };

// what is on the boards now: the real leaders, and the names real players hold
const get = async path => { const r = await fetch(BASE + path); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); };
const ids = Object.keys(REF), real = {}, taken = new Set();
for (const c of ids) { const b = await get('/api/board?circuit=' + c); real[c] = b.of ? b.laps[0].time : 0; for (const l of b.laps) taken.add(l.handle.toLowerCase()); }

// the pool of drivers: a name, a level (how far off the pace, as a share), a team they mostly drive, how often they play
const pool = [], used = new Set(taken);
while (pool.length < 240) {
  const h = name(); if (!/^[A-Za-z0-9_]{3,16}$/.test(h) || /^t_/.test(h) || used.has(h.toLowerCase())) continue;
  used.add(h.toLowerCase()); pool.push({ handle: h, level: clamp(0.19 + 0.075 * gauss(), 0.012, 0.42), team: team(), keen: 0.25 + rnd() * rnd() * 2 });
}
// when the laps were set: since the game went public (23 Nov 2026), most of them in the last day and a half
const now = Date.now(), START = Date.UTC(2026, 10, 23, 12), when = () => new Date(rnd() < 0.7 ? now - rnd() * 36 * 3600e3 : START + rnd() * (now - START - 36 * 3600e3)).toISOString();

const rows = [], report = [];
for (const c of ids) {
  const n = c === 'monza' ? 100 : c === 'harbor' ? int(50, 58) : MENU.includes(c) ? int(72, 98) : int(50, 74);
  // the pace a made-up field starts from: a little off what the best real players do, and never ahead of the real leader
  const base = Math.max(REF[c] * (OVALS.includes(c) ? 0.92 : 0.95), real[c] ? real[c] + 0.2 : 0);
  const bag = pool.map(d => ({ d, k: Math.pow(rnd(), 1 / d.keen) })).sort((a, b) => b.k - a.k).slice(0, n).map(x => x.d), times = [];
  for (const d of bag) {
    const t = Math.round(base * (1 + clamp(d.level + 0.015 * gauss(), 0.01, 0.48)) * 1000 + int(0, 9)) / 1000;
    rows.push({ circuit: c, handle: d.handle, team: rnd() < 0.8 ? d.team : team(), time: t, at: when() }); times.push(t);
  }
  times.sort((a, b) => a - b); report.push([c, n, real[c], times[0], times[Math.floor(n / 2)], times[n - 1]]);
}
const fmt = t => t ? Math.floor(t / 60) + ':' + (t % 60 < 10 ? '0' : '') + (t % 60).toFixed(3) : 'none';
console.log(`${rows.length} laps by ${new Set(rows.map(r => r.handle)).size} made-up drivers on ${ids.length} circuits, for ${BASE}`);
console.log('circuit       drivers  real best   quickest    middle     slowest');
for (const [c, n, r, a, m, z] of report) console.log(c.padEnd(13), String(n).padStart(5), ' ', fmt(r).padStart(9), ' ', fmt(a).padStart(9), ' ', fmt(m).padStart(9), ' ', fmt(z).padStart(9));
console.log('some of the names: ' + pool.slice(0, 40).map(d => d.handle).join(', '));
if (!process.env.SEND) { console.log('dry run: nothing sent (SEND=1 to add them)'); process.exit(0); }
for (let i = 0; i < rows.length; i += 500) { const r = await admin('seed', { rows: rows.slice(i, i + 500) }); console.log(`sent ${Math.min(i + 500, rows.length)} of ${rows.length}:`, JSON.stringify(r)); if (r.status !== 200) process.exit(1); }
