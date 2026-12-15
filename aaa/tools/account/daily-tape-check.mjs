// The recorded laps of today's track on the Cloudflare version: the server keeps the fastest TAPE_TOP drivers' laps (players
// see only the fastest REPLAY_TOP), keeps yesterday's set, and the owner reads them a page at a time at /admin/api/daily-laps.
// Run against a FRESH local copy (it expects an empty daily board):
//   npx wrangler@4 dev --port 8788 --persist-to <empty folder>
//   STATE=<file> node tools/account/daily-tape-check.mjs                 today: 12 drivers, uploads, flags, admin read, paging
// then restart the same copy with --var TEST_DAY_SHIFT:1 and run again with PHASE=turned (yesterday still readable),
// and with --var TEST_DAY_SHIFT:2 and PHASE=gone (two days back is no longer read).
// ADMIN = the local key (default: ADMIN_KEY from .dev.vars). It refuses any address but localhost.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeTape } from '../../src/replay.js';
import { REPLAY_TOP } from '../../server/daily.mjs';
const BASE = process.env.BASE || 'http://localhost:8788', PHASE = process.env.PHASE || 'day', STATE = process.env.STATE;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(BASE)) { console.log('daily-tape-check runs only against a local copy, not ' + BASE); process.exit(2); }
if (!STATE) { console.log('set STATE=<file> (where the handles are kept between the phases)'); process.exit(2); }
const ADMIN = process.env.ADMIN || (readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8').match(/^ADMIN_KEY=(.*)$/m) || [])[1];
let ip = Math.floor(Math.random() * 200);
const call = async (path, body, auth) => {
  const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.9.' + (ip++ % 250) + '.1', ...(auth ? { authorization: 'Bearer ' + auth } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got).slice(0, 300))); if (!ok) bad++; };
const tape = makeTape({ cars: [{}] });
for (let i = 0; i <= 3000; i++) tape.add([{ x: i / 2, z: Math.sin(i / 50) * 30, v: 40, gear: 5, rpm: 9000, thr: 1 }]);
const tapeOf = (day, time) => ({ day, time, shape: 'abc.42', cols: tape.cols[0].map(c => Array.from(c.subarray(0, Math.round(time * 20) + 1))) });
const admin = q => call('/admin/api/daily-laps' + q, null, ADMIN);
const all = async (day, limit) => { const out = []; let after = 0, pages = 0; while (after !== null && pages < 50) { const r = await admin(`?day=${day}&limit=${limit}&after=${after}`); if (r.status !== 200) return { r }; out.push(...r.laps); after = r.next; pages++; } return { laps: out, pages }; };

if (PHASE === 'day') {
  const d0 = await call('/api/daily?fresh=1'), day = d0.day, circuit = d0.circuit;
  check('a fresh daily board', d0.status === 200 && d0.of === 0, d0);
  const users = [];
  for (let i = 0; i < 12; i++) {
    const handle = 'tape' + i + Math.random().toString(36).slice(2, 6), c = await call('/api/claim', { handle }), time = 40 + i;
    const l = await call('/api/daily/lap', { handle, key: c.key, circuit, team: 'ferrari', time });
    users.push({ handle, key: c.key, time, place: l.place });
  }
  check('12 drivers on the board, places 1 to 12', users.every((u, i) => u.place === i + 1), users.map(u => u.place));
  const sent = [];
  for (const u of users.slice().reverse()) sent.push((await call('/api/daily/recording', { handle: u.handle, key: u.key, ...tapeOf(day, u.time) })).status);
  check('every one of the 12 recordings is accepted (places 11 and 12 too)', sent.every(s => s === 200), sent);
  const slower = await call('/api/daily/recording', { handle: users[0].handle, key: users[0].key, ...tapeOf(day, 45) });
  check('a recording that is not the player\'s best is refused', slower.status === 409, slower);
  const wrongKey = await call('/api/daily/recording', { handle: users[0].handle, key: 'nope', ...tapeOf(day, 40) });
  check('a wrong key is refused', wrongKey.status === 403, wrongKey);
  const board = await call('/api/daily?fresh=1');
  check('players see Watch/Ghost only for the fastest ' + REPLAY_TOP, board.laps.length === 12 && board.laps.every((l, i) => l.replay === (i < REPLAY_TOP)), board.laps.map(l => l.replay));
  const pub = async u => (await call(`/api/daily/recording?day=${day}&handle=${u.handle}&time=${u.time}`)).status;
  check('the public read serves place 10', await pub(users[9]) === 200);
  check('the public read refuses places 11 and 12', await pub(users[10]) === 404 && await pub(users[11]) === 404);
  check('the admin read needs the key', (await call('/admin/api/daily-laps')).status === 401 && (await call('/admin/api/daily-laps', null, 'wrong')).status === 401);
  const full = await admin('?limit=100');
  check('the admin read gives all 12, fastest first, with their recordings', full.status === 200 && full.day === day && full.circuit === circuit && full.of === 12 && full.kept === 12 && full.next === null
    && full.laps.length === 12 && full.laps.every((l, i) => l.handle === users[i].handle && l.time === users[i].time && l.place === i + 1 && l.team === 'ferrari' && l.shape === 'abc.42' && l.cols.length === 13 && l.cols[0].length === Math.round(l.time * 20) + 1), { ...full, laps: full.laps?.map(l => [l.place, l.handle, l.time, l.cols?.[0]?.length]) });
  check('a recording comes back exactly as it was sent', JSON.stringify(full.laps?.[3].cols) === JSON.stringify(tapeOf(day, users[3].time).cols));
  const paged = await all(day, 5);
  check('pages of 5: three pages, the same 12 in the same order', paged.pages === 3 && paged.laps.map(l => l.handle).join() === users.map(u => u.handle).join(), paged.r || paged.pages);
  check('only today and yesterday can be read', (await admin('?day=' + (day - 2))).status === 404 && (await admin('?day=' + (day + 1))).status === 404);
  check('yesterday reads empty on a fresh copy', (await admin('?day=' + (day - 1))).kept === 0);
  writeFileSync(STATE, JSON.stringify({ day, users }));
} else if (PHASE === 'turned') {
  const s = JSON.parse(readFileSync(STATE, 'utf8')), d = await call('/api/daily?fresh=1');
  check('the day has turned (TEST_DAY_SHIFT:1)', d.day === s.day + 1 && d.of === 0, d);
  const y = await all(s.day, 50);
  check('yesterday\'s 12 recordings are still read, in order', y.laps && y.laps.length === 12 && y.laps.map(l => l.handle).join() === s.users.map(u => u.handle).join(), y.r || y.laps?.length);
  const u = s.users[0], c = d.circuit, l = await call('/api/daily/lap', { handle: u.handle, key: u.key, circuit: c, team: 'mclaren', time: 50 });
  const up = await call('/api/daily/recording', { handle: u.handle, key: u.key, ...tapeOf(d.day, 50) });
  check('a lap on the new day is kept beside yesterday\'s', l.status === 200 && up.status === 200 && (await admin('')).kept === 1 && (await admin('?day=' + s.day)).kept === 12);
  const stale = await call('/api/daily/recording', { handle: s.users[1].handle, key: s.users[1].key, ...tapeOf(s.day, s.users[1].time) });
  check('a recording for yesterday is no longer accepted', stale.status === 409, stale);
} else if (PHASE === 'gone') {
  const s = JSON.parse(readFileSync(STATE, 'utf8')), d = await call('/api/daily?fresh=1');
  check('two days on (TEST_DAY_SHIFT:2)', d.day === s.day + 2, d);
  check('two days back is no longer read', (await admin('?day=' + s.day)).status === 404);
  check('yesterday (the day after the first) is read', (await admin('?day=' + (s.day + 1))).kept === 1);
}
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
