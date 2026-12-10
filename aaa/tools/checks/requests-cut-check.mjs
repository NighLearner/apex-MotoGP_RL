// Fewer calls into the server's two stores (each is billed): play-count events sent together (src/stats.js, worker/stats.js)
// and reads of the boards answered from a copy kept for a few seconds (worker/index.js, boards). No browser: plain requests.
//   node tools/checks/requests-cut-check.mjs      against the Cloudflare version run locally (npx wrangler@4 dev --port 8788)
// It runs the page's own code (src/stats.js, src/account.js) with stand-ins for the browser to see what it would send and
// when, and sends that to the server. Then it proves that a batch of events is stored as separate events with their own times, that one event by itself still
// works, that bad events in a batch are dropped and the good ones kept, that a read is answered from the kept copy (the
// answer is the old one although a lap was written since), that `fresh` and a handle go past the copy, that the copy
// runs out, and that every answer still carries x-bgp and the server's version.
// It claims one made-up handle, puts laps on two made-up circuits and on today's board of that LOCAL copy, and uses up
// the minute's allowance of events at the end. Local servers only. About 80 s.
import { readFileSync } from 'node:fs';
const BASE = (process.env.BASE || 'http://localhost:8788').replace(/\/$/, ''), KEY = process.env.ADMIN_KEY || 'local-test-key';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(BASE)) { console.log('requests-cut-check runs only against a local copy, not ' + BASE); process.exit(2); }
const BUILD = /BUILD = '([^']+)'/.exec(readFileSync(new URL('../../worker/build.js', import.meta.url), 'utf8'))[1];
const http = globalThis.fetch, later = setTimeout, sleep = ms => new Promise(r => later(r, ms)), rnd = n => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got).slice(0, 600))); if (!ok) bad++; };
const get = async path => { const r = await http(BASE + '/api/' + path); return { status: r.status, hit: r.headers.get('x-bgp-c') === 'hit', bgp: r.headers.get('x-bgp'), v: r.headers.get('x-bgp-v'), cc: r.headers.get('cache-control'), ...(await r.json().catch(() => ({}))) }; };
const post = async (path, data) => { const r = await http(BASE + '/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); return { status: r.status, hit: r.headers.get('x-bgp-c') === 'hit', ...(await r.json().catch(() => ({}))) }; };
const t = async body => (await http(BASE + '/t', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })).status;
const admin = async path => (await http(BASE + '/admin/api/' + path, { headers: { Authorization: 'Bearer ' + KEY } })).json();
// the events one visitor's id has in the admin page's feed (who = the id's first four characters), oldest first
const feed = async vid => (await admin('live')).feed.filter(e => e.who === vid.slice(0, 4)).reverse();
const wait = async (vid, n) => { let f = []; for (let i = 0; i < 40 && f.length < n; i++) { await sleep(150); f = await feed(vid); } return f; };
const who = () => ({ vid: rnd(12), sid: rnd(12), device: 'desktop' });

// a minute's allowance of events may be used up by a run just before this one
{ const p = who(); if (await t({ ...p, type: 'perf', fps: 60 }) === 429) { const ms = 60500 - Date.now() % 60000; console.log(`(the minute's events are used up: waiting ${Math.round(ms / 1000)} s)`); await sleep(ms); } }

// The page's side, with stand-ins for the browser: sent = every request it makes ([how, address, body]), timers = what it has
// set to run later (run here by hand), on = its listeners.
const clock = Date.now, sent = [], timers = [], on = {}, kept = new Map([['apex.account', JSON.stringify({ handle: 't_page', key: 'k' })]]), doc = { hidden: false, referrer: '', body: null };
const stand = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
stand('window', globalThis); stand('location', { search: '', hostname: 'localhost' }); stand('document', doc); stand('addEventListener', (type, fn) => (on[type] ||= []).push(fn));
stand('navigator', { userAgent: 'check', maxTouchPoints: 0, webdriver: false, sendBeacon: (u, body) => { sent.push(['beacon', u, JSON.parse(body)]); return true; } });
stand('localStorage', { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: k => kept.delete(k) });
stand('fetch', async (u, o) => { sent.push(['fetch', u, o && o.body ? JSON.parse(o.body) : null]); return new Response(u === '/api/lap' ? '{"place":1,"of":1,"best":50}' : '{}', { headers: { 'x-bgp': '1' } }); });
// the page's timers are caught only while its own code runs: the requests this check makes need the real ones
const page = f => { const every = setInterval; stand('setTimeout', (fn, ms) => timers.push([fn, ms])); stand('setInterval', () => 0); try { return f(); } finally { stand('setTimeout', later); stand('setInterval', every); } };
const fire = type => { for (const fn of on[type] || []) fn(); }, types = x => x[2].events.map(e => e.type).join();
{
  const { stat, presence } = await import('../../src/stats.js'); await sleep(20);
  check('the page reports its visit by itself, at once', sent.length === 1 && sent[0][0] === 'fetch' && sent[0][1] === '/t' && sent[0][2].type === 'visit' && sent[0][2].n === 1 && !sent[0][2].events, sent);
  page(() => { stat('loaded', { time: 3.2 }); stat('drive', { circuit: 'monza', mode: 'solo', team: 'ferrari', ctl: 'keys', cam: 'chase' }); }); await sleep(400); page(() => stat('lap', { circuit: 'monza', time: 95.5, n: 1 }));
  check('three events later nothing more has been sent, and one send is set for 20 s on', sent.length === 1 && timers.length === 1 && timers[0][1] === 20000, { sent: sent.length, timers: timers.map(x => x[1]) });
  timers[0][0](); const one = sent[1], ev = one ? one[2].events : [];
  check('then they go in one request, each with how long ago it happened', sent.length === 2 && one[0] === 'beacon' && one[1] === '/t' && types(one) === 'loaded,drive,lap' && ev[0].ago >= 380 && ev[1].ago >= 380 && ev[2].ago < 200 && one[2].vid === sent[0][2].vid && one[2].sid === sent[0][2].sid && one[2].device === 'desktop', one);
  const st = (await http(BASE + '/t', { method: 'POST', body: JSON.stringify(one[2]) })).status, f = await wait(one[2].vid, 3);
  check('and the server stores that very request as three events', st === 204 && f.length === 3 && f.map(e => e.type).join() === 'loaded,drive,lap' && f[2].time === 95.5 && f[1].circuit === 'monza' && f[2].ts - f[0].ts >= 380, { st, f });
  page(() => presence(() => ({ screen: 'drive', circuit: 'monza' }))); await sleep(20); const n0 = sent.length;
  page(() => stat('finish', { circuit: 'monza', mode: 'solo', time: 290, n: 1 })); doc.hidden = true; fire('visibilitychange');
  check('when the page is hidden what is waiting goes at once, before the check-in says goodbye', sent.length === n0 + 2 && sent[n0][1] === '/t' && types(sent[n0]) === 'finish' && sent[n0 + 1][1] === '/hb' && sent[n0 + 1][2].bye === true, sent.slice(n0));
  doc.hidden = false; fire('visibilitychange'); page(() => stat('lap', { circuit: 'monza', time: 96, n: 0 })); const n1 = sent.length; page(() => fire('pagehide'));
  check('when the page is left, the leave report goes with what was waiting, in one request', sent.length === n1 + 2 && sent[n1][0] === 'beacon' && sent[n1][1] === '/t' && types(sent[n1]) === 'lap,leave' && sent[n1][2].events[1].why === 'drive' && sent[n1 + 1][1] === '/hb', sent.slice(n1));
  const n2 = sent.length; page(() => { for (let i = 0; i < 45; i++) stat('lap', { time: 60 + i, n: 1 }); });
  check('40 events waiting are not held any longer', sent.length === n2 + 1 && sent[n2][2].events.length === 40, sent.length - n2);
  const { account, fresh } = await import('../../src/account.js'), asked = async f => { await f(); return sent[sent.length - 1][1]; };
  const plain = [await asked(() => account.boards()), await asked(() => account.daily()), fresh('/api/boards')]; await account.lap('monza', 'ferrari', 50);
  const after = [await asked(() => account.boards()), await asked(() => account.board('monza')), await asked(() => account.daily()), await asked(() => account.standings()), fresh('/api/boards'), await asked(() => account.rooms()), await asked(() => account.rooms(true))];
  check('reads of the boards are plain until this player sends a lap', plain.join() === '/api/boards,/api/daily?handle=t_page,/api/boards', plain);
  check('and carry fresh after it; the rooms list only when asked to', after.join() === '/api/boards?fresh=1,/api/board?circuit=monza&handle=t_page&fresh=1,/api/daily?handle=t_page&fresh=1,/api/standings?handle=t_page&fresh=1,/api/boards?fresh=1,/api/rooms,/api/rooms?fresh=1', after);
  Date.now = () => clock() + 91000; const old = fresh('/api/boards'); Date.now = clock;
  check('91 s after the lap they are plain again, and the time of the lap is kept for the leaderboard page', old === '/api/boards' && Math.abs(+kept.get('apex.wrote') - clock()) < 5000, { old, wrote: kept.get('apex.wrote') });
}
stand('fetch', http); // from here on, plain requests to the server

// the copy that runs out: started now, looked at again after its 20 s
const handle = 't_' + rnd(8), me = await post('claim', { handle }), c1 = 'zz-' + rnd(8), c2 = 'zy-' + rnd(8);
check('a made-up handle can be claimed', me.status === 200 && !!me.key, me);
const e0 = await get('board?circuit=' + c2), eLap = await post('lap', { handle, key: me.key, circuit: c2, team: 'ferrari', time: 66.666 }), eAt = Date.now(), e1 = await get('board?circuit=' + c2);
check('a board read again within 20 s is the kept copy: it does not show a lap written since', e0.of === 0 && !e0.hit && eLap.status === 200 && eLap.of === 1 && e1.hit && e1.of === 0, { e0, eLap, e1 });

// play counts
const s0 = await admin('summary?since=today'), a = who(), at = Date.now();
let st = await t({ ...a, events: [{ type: 'drive', circuit: 'monza', mode: 'solo', team: 'ferrari', ctl: 'keys', cam: 'chase', ago: 15000 }, { type: 'lap', circuit: 'monza', time: 91.234, n: 1, ago: 4000 }, { type: 'nonsense', ago: 10 }, 'not an event', null, { type: 'finish', circuit: 'monza', mode: 'solo', time: 300.5, n: 2 }, { type: 'lap', circuit: 'monza', time: 88.001, n: 0, ago: 3600000 }] });
let f = await wait(a.vid, 4); const near = (e, ago) => Math.abs(e.ts - (at - ago)) < 2500;
check('a batch is taken', st === 204, st);
check('its events are stored one by one, in order, and the two that cannot be read are left out', f.length === 4 && f.map(e => e.type).join() === 'drive,lap,finish,lap', f);
check('each keeps its own fields', f.length === 4 && f[0].circuit === 'monza' && f[0].team === 'ferrari' && f[0].mode === 'solo' && f[0].device === 'desktop' && f[1].time === 91.234 && f[1].n === 1 && f[2].time === 300.5 && f[2].n === 2 && f[3].n === 0, f);
check('each keeps its own time: 15 s ago, 4 s ago, now', f.length === 4 && near(f[0], 15000) && near(f[1], 4000) && near(f[2], 0), f.map(e => e.ts - at));
check('an event said to be an hour old is taken as 5 minutes old', f.length === 4 && near(f[3], 300000), f[3] && f[3].ts - at);
const s1 = await admin('summary?since=today');
check('the admin page counts them as before: one drive, two laps (one clean), one finish, one more visitor', s1.drives - (s0.drives || 0) === 1 && s1.laps - (s0.laps || 0) === 2 && s1.clean_laps - (s0.clean_laps || 0) === 1 && s1.finishes - (s0.finishes || 0) === 1 && s1.visitors - (s0.visitors || 0) === 1, { before: [s0.drives, s0.laps, s0.clean_laps, s0.finishes, s0.visitors], after: [s1.drives, s1.laps, s1.clean_laps, s1.finishes, s1.visitors] });

const b = who(); st = await t({ ...b, type: 'perf', fps: 61, q: 2, circuit: 'monza' }); f = await wait(b.vid, 1);
check('one event by itself, as pages loaded before this change send it, still works', st === 204 && f.length === 1 && f[0].type === 'perf' && f[0].fps === 61 && f[0].q === 2 && Math.abs(f[0].ts - Date.now()) < 5000, { st, f });
st = await t({ ...b, type: 'visit', n: 1, ref: 'Example.com' }); f = await feed(b.vid);
check('a visit by itself is stored before its answer comes', st === 204 && f.length === 2 && f[1].type === 'visit' && f[1].n === 1, { st, f });
check('a batch with nothing readable in it is refused', await t({ ...who(), events: [{ type: 'nope' }, 7] }) === 400 && await t({ ...who(), events: [] }) === 400);
check('an event of an unknown kind by itself is refused, and so is a sender with no id', await t({ ...who(), type: 'nope' }) === 400 && await t({ events: [{ type: 'lap' }] }) === 400);
check('a single event longer than 1,024 characters is refused, and a batch longer than 8,192', await t({ ...who(), type: 'lap', pad: 'x'.repeat(1100) }) === 400 && await t({ ...who(), events: Array.from({ length: 40 }, () => ({ type: 'lap', pad: 'x'.repeat(250) })) }) === 400);
const c = who(); st = await t({ ...c, events: Array.from({ length: 45 }, (_, i) => ({ type: 'lap', circuit: 'monza', time: 60 + i, n: 1, ago: (45 - i) * 1000 })) }); f = await wait(c.vid, 40); await sleep(400); f = await feed(c.vid);
check('of 45 events in one batch the first 40 are kept', st === 204 && f.length === 40 && f[0].time === 60 && f[39].time === 99, { st, n: f.length });
const hb = await http(BASE + '/hb', { method: 'POST', body: JSON.stringify({ ...c, screen: 'menu' }) });
check('the check-in is as it was', hb.status === 204 && hb.headers.get('x-bgp') === '1', hb.status);

// reads of the boards
const g1 = await get('board?circuit=' + c1), g2 = await get('board?circuit=' + c1);
check('the first read of a board comes from the Board, the next from the kept copy', g1.status === 200 && !g1.hit && g1.of === 0 && g2.status === 200 && g2.hit && g2.of === 0, { g1, g2 });
check('both carry x-bgp and this server\'s version, and tell the browser to keep nothing', [g1, g2].every(g => g.bgp === '1' && g.v === BUILD && g.cc === 'no-store'), { g1, g2, BUILD });
const lap = await post('lap', { handle, key: me.key, circuit: c1, team: 'mclaren', time: 77.777 }), g3 = await get('board?circuit=' + c1);
check('a lap is written (a POST is never answered from a copy)', lap.status === 200 && lap.place === 1 && lap.of === 1 && !lap.hit, lap);
check('a plain read just after it is still the kept copy, without the lap: the Board was not asked', g3.hit && g3.of === 0 && g3.laps.length === 0, g3);
const g4 = await get('board?circuit=' + c1 + '&handle=' + handle), g4b = await get('board?circuit=' + c1 + '&handle=' + handle);
check('a read that names a handle is never from a copy, and shows the lap and the player\'s place', !g4.hit && !g4b.hit && g4.of === 1 && g4.me && g4.me.place === 1 && g4b.me && g4b.me.time === 77.777, { g4, g4b });
const g3b = await get('board?circuit=' + c1), g5 = await get('board?circuit=' + c1 + '&fresh=1'), g6 = await get('board?circuit=' + c1);
check('a read with fresh goes past the copy and shows the lap written a moment before', g3b.hit && g3b.of === 0 && !g5.hit && g5.of === 1 && g5.laps[0].handle === handle && g5.laps[0].time === 77.777 && g5.bgp === '1' && g5.v === BUILD && g5.cc === 'no-store', { g3b, g5 });
check('and its answer replaces the copy: the next plain read has the lap', g6.hit && g6.of === 1 && g6.laps[0].handle === handle, g6);
await get('boards'); const bs = await get('boards'), bf = await get('boards?fresh=1');
check('the list of all boards is kept too, and fresh shows the new circuit', bs.hit && !bf.hit && bf.boards[c1] && bf.boards[c1].of === 1 && bf.boards[c1].by === handle, { hit: bs.hit, fresh: bf.boards[c1] });

const d0 = await get('daily?fresh=1'); await sleep(3000); const d1 = await get('daily'), dAt = Date.now();
check('today\'s track from the kept copy still tells the page the time as it is now, not as it was', !d0.hit && d1.hit && d1.day === d0.day && d1.circuit === d0.circuit && d1.of === d0.of && Math.abs(d1.now - dAt) < 1500 && d1.now - d0.now > 2500 && d1.bgp === '1' && d1.v === BUILD, { d0: d0.now, d1: d1.now, dAt, hit: d1.hit });
const dl = await post('daily/lap', { handle, key: me.key, circuit: d0.circuit, team: 'mclaren', time: 3000 + Math.round(Math.random() * 500000) / 1000 }), d2 = await get('daily'), d3 = await get('daily?fresh=1'), d4 = await get('daily?handle=' + handle);
check('a lap on today\'s track: the kept copy does not have it, fresh has it, and so does a read that names the handle', dl.status === 200 && d2.hit && d2.of === d0.of && !d3.hit && d3.of === d0.of + 1 && !d4.hit && d4.me && d4.me.handle === handle, { dl, d2: d2.of, d3: d3.of, d4: d4.me });
const w0 = await get('standings?fresh=1'), w1 = await get('standings'), w2 = await get('standings?handle=' + handle);
check('the week\'s standings are kept, and a read that names a handle is not', !w0.hit && w0.status === 200 && w1.hit && w1.day === w0.day && w1.from === w0.from && w1.rows.length === w0.rows.length && !w2.hit && w2.status === 200 && w2.day === w0.day, { w0: w0.status, w1: w1.hit, w2: w2.hit });
const r0 = await get('rooms?fresh=1'), r1 = await get('rooms'), r2 = await get('rooms?fresh=1'), k0 = await get('config'), k1 = await get('config');
check('the open rooms list and the config are kept; the rooms list with fresh is not', !r0.hit && Array.isArray(r0.rooms) && r1.hit && Array.isArray(r1.rooms) && !r2.hit && k1.hit && k1.google === k0.google && k1.bgp === '1' && k1.v === BUILD, { r0: r0.hit, r1: r1.hit, r2: r2.hit, k1: k1.hit });
await sleep(5600); const r3 = await get('rooms');
check('after its 5 s the rooms list is asked of the Board again', !r3.hit && Array.isArray(r3.rooms), r3.hit);
const x1 = await get('board?circuit=NOT%20ONE'), x2 = await get('board?circuit=NOT%20ONE'), y1 = await get('nothing'), y2 = await get('nothing');
check('an answer that is not a plain 200 is never kept', x1.status === 400 && x2.status === 400 && !x2.hit && x2.bgp === '1' && y1.status === 404 && y2.status === 404 && !y2.hit, { x2, y2 });

await sleep(Math.max(0, 21500 - (Date.now() - eAt))); const e2 = await get('board?circuit=' + c2), e3 = await get('board?circuit=' + c2);
check('after its 20 s a board is asked of the Board again and shows the lap, and that answer is kept in turn', !e2.hit && e2.of === 1 && e2.laps[0].handle === handle && e3.hit && e3.of === 1, { e2, e3 });

// the allowance: a batch is one request, and its events are counted too (240 a minute from one address)
if (Date.now() % 60000 > 45000) await sleep(60500 - Date.now() % 60000);
const d = who(), got = []; for (let i = 0; i < 8; i++) got.push(await t({ ...d, events: Array.from({ length: 40 }, (_, k) => ({ type: 'lap', time: 30 + i + k / 100, n: 0 })) }));
const first = got.indexOf(429), taken = got.filter(x => x === 204).length; await sleep(1500); f = await feed(d.vid);
check('more than 240 events a minute from one address are refused, whole batches at a time', first > 0 && first <= 6 && got.slice(first).every(x => x === 429) && got.slice(0, first).every(x => x === 204), got);
check('and only the batches that were taken are stored', (await admin('summary?since=today')).laps - s1.laps === 40 + taken * 40 && f.length > 0 && f.every(e => e.type === 'lap'), { taken, stored: (await admin('summary?since=today')).laps - s1.laps });

console.log(bad ? bad + ' FAILED' : 'all passed');
process.exit(bad ? 1 : 0);
