// Is a player's record kept with the handle, added to and never lowered, and only by its owner?
//   node tools/account/record-check.mjs           against the dev server (http://localhost:5391/api)
//   BASE=http://localhost:8788/api node ...       against the Cloudflare version run locally (npx wrangler@4 dev --port 8788)
// It claims two made-up handles and puts one lap each on the "harbor" test circuit's board.
const BASE = process.env.BASE || 'http://localhost:5391/api';
const post = async (path, data) => { const r = await fetch(BASE + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const handle = 't_' + Math.random().toString(36).slice(2, 10), a = await post('claim', { handle });
check('a new handle can be claimed', a.status === 200 && !!a.key, a);
let r = await post('record', { handle, key: a.key });
check('a new handle has an empty record, a date and no laps', r.status === 200 && r.record && Object.values(r.record).every(v => v === 0) && Object.keys(r.record).length === 8 && !isNaN(Date.parse(r.since)) && Array.isArray(r.laps) && r.laps.length === 0, r);
r = await post('record', { handle, key: a.key, add: { races: 2, wins: 1, podiums: 2, rooms: 1, laps: 7, clean: 5, m: 40250.4, s: 612.6 } });
check('counts can be added', r.status === 200 && r.record.races === 2 && r.record.wins === 1 && r.record.laps === 7 && r.record.m === 40250 && r.record.s === 613, r);
r = await post('record', { handle, key: a.key, add: { races: 1, laps: 3, clean: 3 } });
check('and added to again', r.record.races === 3 && r.record.wins === 1 && r.record.laps === 10 && r.record.clean === 8 && r.record.m === 40250, r);
const d2 = await post('login', { handle, code: a.code });
r = await post('record', { handle, key: d2.key });
check('a second device, signed in with the code, reads the same record', d2.status === 200 && r.status === 200 && r.record.races === 3 && r.record.laps === 10, r);
r = await post('record', { handle, key: d2.key, add: { laps: 2 } });
check('and adds to it', r.record.laps === 12, r);
r = await post('record', { handle, key: a.key, add: { races: -5, wins: 'many', laps: 1e9, m: Infinity, other: 4 } });
check('less than nothing, words and unknown counts add nothing; a huge count is held to the most one report may add', r.status === 200 && r.record.races === 3 && r.record.wins === 1 && r.record.laps === 2012 && r.record.m === 40250 && !('other' in r.record), r);
r = await post('record', { handle, key: 'not-the-key', add: { wins: 50 } });
check('someone without the key cannot add to it', r.status === 403, r);
r = await post('record', { handle, key: 'not-the-key' });
check('or read it', r.status === 403, r);
r = await post('record', { handle, key: a.key });
check('the refused try changed nothing', r.record.wins === 1, r);
// leaderboard laps come back with their places
const other = 't_' + Math.random().toString(36).slice(2, 10), b = await post('claim', { handle: other });
const before = (await (await fetch(BASE + '/board?circuit=harbor')).json()).of || 0;
await post('lap', { handle, key: a.key, circuit: 'harbor', team: 'ferrari', time: 3599.5 }); await post('lap', { handle: other, key: b.key, circuit: 'harbor', team: 'mclaren', time: 3599.9 });
r = await post('record', { handle, key: a.key }); const r2 = await post('record', { handle: other, key: b.key });
const mine = (r.laps || []).find(l => l.circuit === 'harbor'), theirs = (r2.laps || []).find(l => l.circuit === 'harbor');
check('a leaderboard lap comes back with its time, place and how many are on that board', !!mine && mine.time === 3599.5 && mine.of === before + 2 && mine.place === before + 1, [before, r.laps]);
check('the slower handle is one place behind', !!theirs && theirs.place === mine.place + 1 && theirs.of === mine.of, r2.laps);
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
