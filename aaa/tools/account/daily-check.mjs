// Today's track: does the server name the day's circuit, keep each driver's best lap of the day, refuse a lap on another
// circuit, and add up the week's points?
//   node tools/account/daily-check.mjs           against the dev server (http://localhost:5391/api)
//   BASE=http://localhost:8788/api node ...       against the Cloudflare version run locally (npx wrangler@4 dev --port 8788)
// It claims three made-up handles and puts their laps on today's board of that LOCAL copy. It refuses to run against
// any other address: laps on the live daily board would score points against real players.
import { dayNow, trackOf, endsAt, weekFrom, POINTS, standings } from '../../server/daily.mjs';
const BASE = process.env.BASE || 'http://localhost:5391/api';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/api$/.test(BASE)) { console.log('daily-check runs only against a local copy, not ' + BASE); process.exit(2); }
const post = async (path, data) => { const r = await fetch(BASE + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const get = async path => { const r = await fetch(BASE + '/' + path); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got).slice(0, 400))); if (!ok) bad++; };

// the rules by themselves
check('the rotation gives every circuit once before any comes round again', new Set(Array.from({ length: 27 }, (_, i) => trackOf(20786 + i))).size === 27 && trackOf(20786) === trackOf(20786 + 27));
check('a week starts on a Monday', new Date(weekFrom(dayNow()) * 864e5).getUTCDay() === 1 && weekFrom(dayNow()) <= dayNow() && dayNow() - weekFrom(dayNow()) < 7);
const st = standings([{ day: 1, id: 'a', handle: 'A', time: 50 }, { day: 1, id: 'b', handle: 'B', time: 51 }, { day: 2, id: 'b', handle: 'B', time: 40 }, ...Array.from({ length: 12 }, (_, i) => ({ day: 3, id: 'x' + i, handle: 'X' + i, time: 60 + i }))]);
check('points: 25 for a day\'s fastest, 18 for the next, and only ten drivers a day score', st[0].handle === 'B' && st[0].points === 43 && st[0].wins === 1 && st.find(r => r.handle === 'A').points === 25 && st.find(r => r.handle === 'X9').points === POINTS[9] && !st.find(r => r.handle === 'X10'), st.slice(0, 4));

// the server
const day = dayNow(), circuit = trackOf(day), d0 = await get('daily');
check('the server names today\'s circuit and when it ends', d0.status === 200 && d0.day === day && d0.circuit === circuit && d0.ends === endsAt(day) && Math.abs(d0.now - Date.now()) < 5000 && Array.isArray(d0.laps), d0);
const mk = async () => { const handle = 't_' + Math.random().toString(36).slice(2, 10); return { handle, ...(await post('claim', { handle })) }; };
const a = await mk(), b = await mk(), c = await mk(), before = d0.of;
// times below anything a person sets, so the three stand first whatever the board already holds
const t0 = Math.min(30, ...(d0.laps.length ? [d0.laps[0].time - 5] : [30]));
let r = await post('daily/lap', { handle: a.handle, key: a.key, circuit, team: 'ferrari', time: t0 + 2 });
check('a first lap of the day is kept', r.status === 200 && r.best === +(t0 + 2).toFixed(3) && r.of === before + 1 && r.day === day && r.circuit === circuit, r);
r = await post('daily/lap', { handle: a.handle, key: a.key, circuit, team: 'ferrari', time: t0 + 4 });
check('a slower lap later does not replace it', r.status === 200 && r.best === +(t0 + 2).toFixed(3) && r.of === before + 1, r);
r = await post('daily/lap', { handle: a.handle, key: a.key, circuit, team: 'ferrari', time: t0 + 1 });
check('a faster one does', r.status === 200 && r.best === +(t0 + 1).toFixed(3) && r.place === 1, r);
r = await post('daily/lap', { handle: b.handle, key: b.key, circuit, team: 'mercedes', time: t0 });
check('another driver goes ahead with a faster lap', r.status === 200 && r.place === 1 && r.of === before + 2, r);
r = await post('daily/lap', { handle: c.handle, key: c.key, circuit, team: 'mclaren', time: t0 + 3 });
check('and a third stands behind both', r.status === 200 && r.place === 3, r);
const other = trackOf(day + 1);
r = await post('daily/lap', { handle: a.handle, key: a.key, circuit: other, team: 'ferrari', time: 21 });
check('a lap on a circuit that is not today\'s is refused, and the answer says which circuit is', r.status === 409 && r.circuit === circuit && r.day === day, r);
r = await post('daily/lap', { handle: a.handle, key: 'not-the-key', circuit, team: 'ferrari', time: 21 });
check('a lap without the handle\'s key is refused', r.status === 403, r);
r = await post('daily/lap', { handle: a.handle, key: a.key, circuit, team: 'ferrari', time: 12 });
check('a lap of 20 s or less is refused', r.status === 400, r);
const d1 = await get('daily?handle=' + a.handle);
check('the day\'s board lists them fastest first, with my own place and the lap ahead of mine', d1.laps[0].handle === b.handle && d1.laps[1].handle === a.handle && d1.laps[2].handle === c.handle && d1.me && d1.me.place === 2 && d1.ahead && d1.ahead.handle === b.handle && d1.of === before + 3, d1);
const lb = await get('board?circuit=' + circuit);
check('a daily lap does not go on the circuit\'s all-time board by itself', !lb.laps.some(l => [a.handle, b.handle, c.handle].includes(l.handle)), lb.laps.slice(0, 3));
const s1 = await get('standings?handle=' + c.handle), pts = h => (s1.rows.find(x => x.handle === h) || {}).points;
check('this week\'s standings give today\'s three their points as the day stands', s1.status === 200 && s1.from === weekFrom(day) && s1.day === day && pts(b.handle) >= 25 && pts(a.handle) >= 18 && pts(c.handle) >= 15 && s1.me && s1.me.handle === c.handle, s1);
console.log(bad ? bad + ' FAILED' : 'all passed');
process.exit(bad ? 1 : 0);
