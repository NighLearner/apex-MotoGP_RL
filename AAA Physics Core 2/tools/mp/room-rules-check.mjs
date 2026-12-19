// The host's newer room rules (server/open.mjs: contact, line, grid, seats, password, spectators, kick, host handover,
// ready in the lobby, best laps), with scripted players only.
//   node tools/mp/room-rules-check.mjs                                 the dev server on port 5391
//   BASE=http://localhost:8788/ node tools/mp/room-rules-check.mjs     the Cloudflare version (npx wrangler@4 dev --port 8788,
//                                                                       once more with --var FORGET:1: a room that slept keeps them)
// It makes rooms, so it is for local servers: it refuses any other address. About 15 s.
const BASE = process.env.BASE || 'http://localhost:5391/';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(BASE)) { console.log('This check makes rooms: local servers only.'); process.exit(2); }
const WS = BASE.replace(/^http/, 'ws') + 'mp', sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' -> ' + JSON.stringify(got))); if (!ok) bad++; };
// a scripted player: q = the address's extras. Keeps every message; ends when told hello, bye or the connection closes
const player = (q = '') => new Promise(res => {
  const ws = new WebSocket(`${WS}?team=mclaren${q}`), p = { ws, got: [], room: '', id: 0, key: '', code: 0, reason: '' };
  ws.onmessage = e => { const m = JSON.parse(e.data); p.got.push(m); if (m.t === 'hello') { p.room = m.room; p.id = m.id; p.key = m.key; res(p); } };
  ws.onclose = e => { p.code = e.code; p.reason = e.reason; res(p); };
  p.send = o => ws.send(JSON.stringify(o)); p.seen = t => p.got.filter(m => m.t === t); p.last = t => p.seen(t).at(-1) || {};
  p.wait = async (t, n = 1, ms = 4000) => { for (let i = 0; i < ms / 50 && p.seen(t).length < n; i++) await sleep(50); return p.seen(t); };
  p.closed = async (ms = 3000) => { for (let i = 0; i < ms / 50 && !p.code; i++) await sleep(50); return p.code; };
  p.leave = async () => { try { p.send({ t: 'leave' }); } catch { /* gone already */ } await sleep(150); };
});
const room = p => { const h = p.last('hello'), r = p.last('room'); return p.got.lastIndexOf(r) > p.got.lastIndexOf(h) ? r : h; }; // the newest room state this player was told
const me = (p, id = p.id) => (room(p).players || []).find(x => x.id === id) || {};
const settle = () => sleep(400);

// ── defaults, and contact as old and new pages say it ──
const a = await player('&name=Ann&circuit=monza'); await settle();
let r = room(a);
check('defaults: contact on (true + contactMode), line free, grid random, 14 seats, not locked, spectators on, no password field',
  r.contact === true && r.contactMode === 'on' && r.line === 'free' && r.grid === 'random' && r.seats === 14 && r.locked === false && r.spectators === true && !('password' in r), r);
check('players carry best 0 and ready false', me(a).best === 0 && me(a).ready === false, me(a));
a.send({ t: 'setup', contact: 'lap1' }); await settle(); r = room(a);
check('contact lap1: contactMode lap1, contact still true for old pages', r.contactMode === 'lap1' && r.contact === true, r);
a.send({ t: 'setup', contact: false }); await settle(); r = room(a);
check('an old page\'s contact false: off', r.contactMode === 'off' && r.contact === false, r);
a.send({ t: 'setup', contact: true }); await settle(); r = room(a);
check('an old page\'s contact true: on', r.contactMode === 'on' && r.contact === true, r);
a.send({ t: 'setup', contact: 'sideways', line: 'maybe', grid: 'upside', seats: 15 }); await settle(); r = room(a);
check('values not on the lists are ignored', r.contactMode === 'on' && r.line === 'free' && r.grid === 'random' && r.seats === 14, r);
a.send({ t: 'setup', contact: 'off', line: 'off', grid: 'best', seats: 3, spectators: false }); await settle(); r = room(a);
check('line off, grid best, 3 seats, spectators off', r.contactMode === 'off' && r.line === 'off' && r.grid === 'best' && r.seats === 3 && r.spectators === false, r);

// ── seats ──
const b = await player(`&name=Bea&room=${a.room}`), c = await player(`&name=Cy&room=${a.room}`), d = await player(`&name=Dee&room=${a.room}`);
check('3 seats: the fourth player is refused as full', /full/i.test(d.last('bye').why || '') && !d.id, d.got);
a.send({ t: 'setup', seats: 2 }); await settle(); r = room(a);
check('seats lowered below the players in: nobody removed', r.seats === 2 && r.players.length === 3, r);
const e = await player(`&name=Eve&room=${a.room}`);
check('and nobody new gets in', /full/i.test(e.last('bye').why || ''), e.got);
a.send({ t: 'setup', seats: 14 }); await settle();

// ── best laps and the grid ──
b.send({ t: 'best', circuit: 'monza', ms: 85000 }); c.send({ t: 'best', circuit: 'monza', ms: 82000 }); await settle();
a.send({ t: 'best', circuit: 'spa', ms: 80000 }); a.send({ t: 'best', circuit: 'monza', ms: 19999 }); a.send({ t: 'best', circuit: 'monza', ms: 81000.5 }); await settle();
check('best laps are shown; another circuit, too short or not whole ms are ignored', me(a, b.id).best === 85000 && me(a, c.id).best === 82000 && me(a, a.id).best === 0, room(a).players);
a.send({ t: 'setup', bots: 3 }); await settle(); a.send({ t: 'start' }); let st = (await c.wait('start'))[0] || {};
check('grid best: fastest first, no lap after, AI cars last', st.grid && st.grid.join() === [c.id, b.id, a.id, 101, 102, 103].join(), st.grid);
a.send({ t: 'host', id: b.id }); await settle();
check('no handover during a race with AI cars', room(c).host === a.id, room(c).host);
check('start carries contactMode and line, and contact as true/false', st.contactMode === 'off' && st.contact === false && st.line === 'off', st);
b.send({ t: 'best', circuit: 'monza', ms: 60000 }); await settle();
check('a best during a race is ignored', me(a, b.id).best === 85000, me(a, b.id));
a.send({ t: 'lobby' }); await settle();
a.send({ t: 'setup', grid: 'reverse', contact: 'lap1' }); await settle(); a.send({ t: 'start' }); st = (await c.wait('start', 2))[1] || {};
check('grid reverse: the best grid turned round (AI cars first, then no lap, then slowest to fastest)', st.grid && st.grid.join() === [103, 102, 101, a.id, b.id, c.id].join(), st.grid);
check('start: contact lap1 as contact true + contactMode lap1', st.contact === true && st.contactMode === 'lap1' && st.line === 'off', st);
a.send({ t: 'lobby' }); await settle();
a.send({ t: 'setup', circuit: 'spa', bots: 0 }); await settle();
check('a new circuit clears everyone\'s best lap', room(a).players.every(p => p.best === 0), room(a).players);
a.send({ t: 'setup', circuit: 'monza', grid: 'random', contact: 'on', line: 'free' }); await settle();

// ── ready in the lobby ──
b.send({ t: 'ready', on: true }); c.send({ t: 'ready', on: true }); a.send({ t: 'ready' }); await settle();
check('ready in the lobby is shown and starts nothing; a ready without on is ignored', me(a, b.id).ready && me(a, c.id).ready && !me(a).ready && room(a).state === 'lobby' && !a.seen('go').length, room(a));
c.send({ t: 'ready', on: false }); await settle();
check('and can be taken back', me(a, c.id).ready === false && me(a, b.id).ready === true, room(a).players);
a.send({ t: 'setup', laps: 5 }); await settle();
check('a new race length clears ready', room(a).players.every(p => !p.ready), room(a).players);
b.send({ t: 'ready', on: true }); await settle(); a.send({ t: 'start' }); await c.wait('start', 3); await settle();
for (const p of [a, b, c]) p.send({ t: 'ready' }); const go = (await c.wait('go', 1, 6000))[0];
check('the race warm-up ready still works', !!go, c.seen('ready'));
a.send({ t: 'lobby' }); await settle();
check('a start cleared lobby ready', room(a).state === 'lobby' && room(a).players.every(p => !p.ready), room(a));

// ── host handover ──
a.send({ t: 'host', id: 99 }); b.send({ t: 'host', id: c.id }); await settle();
check('no handover to nobody, or by a player who is not host', room(c).host === a.id, room(c).host);
a.send({ t: 'host', id: b.id }); await settle();
check('the host hands the room to Bea: everyone is told', room(c).host === b.id && room(a).host === b.id, [room(c).host, room(a).host]);
a.send({ t: 'setup', laps: 9 }); await settle();
check('the old host can no longer change the setup', room(c).laps !== 9, room(c).laps);

// ── kick ──
b.send({ t: 'kick', id: b.id }); a.send({ t: 'kick', id: c.id }); await settle();
check('the host cannot kick itself, nor a player who is not host', room(c).players.length === 3, room(c).players);
b.send({ t: 'kick', id: c.id }); const code = await c.closed();
check('a kicked player is told kicked, then closed with 4003 and the reason', c.seen('kicked').length === 1 && code === 4003 && /removed you/i.test(c.reason), [c.seen('kicked'), code, c.reason]);
await settle();
check('the seat is free at once', room(a).players.length === 2 && !room(a).players.some(p => p.id === c.id), room(a).players);
const c2 = await player(`&name=Cy&room=${a.room}&back=${c.id}&key=${c.key}`);
check('coming back to that seat with its key: refused, 4003', c2.code === 4003 && !c2.id, [c2.code, c2.reason, c2.got]);

// a kick in a race: the seat goes, and the race settles if the kicked player was the last still racing
const k = await player(`&name=Kay&room=${a.room}`); await settle();
b.send({ t: 'start' }); await a.wait('start', 5); for (const p of [a, b, k]) p.send({ t: 'ready' }); b.send({ t: 'go' }); await a.wait('go', 3);
await sleep(300); a.send({ t: 'retire' }); b.send({ t: 'retire' }); await settle();
check('two of three retired: not over yet', !a.seen('over').length, a.got.map(m => m.t).slice(-4));
b.send({ t: 'kick', id: k.id }); const kc = await k.closed(); const ov = (await a.wait('over'))[0];
check('kicked mid-race: 4003, seat gone, and the race is over', kc === 4003 && !room(a).players.some(p => p.id === k.id) && !!ov, [kc, room(a).players, ov]);
b.send({ t: 'lobby' }); await settle();

// ── password ──
b.send({ t: 'setup', password: '  secret  ' }); await settle(); r = room(a);
check('a private room is locked; the password is never sent', r.locked === true && !JSON.stringify(a.got).includes('secret'), r);
const n1 = await player(`&name=Nopw&room=${a.room}`), n2 = await player(`&name=Wrong&room=${a.room}&pw=nope`), n3 = await player(`&name=Right&room=${a.room}&pw=secret`); await settle();
check('no password: refused 4006, says it needs one', n1.code === 4006 && /needs a password/i.test(n1.reason) && !n1.id, [n1.code, n1.reason]);
check('a wrong password: refused 4006, says it is wrong', n2.code === 4006 && /wrong/i.test(n2.reason) && /wrong/i.test(n2.last('bye').why || ''), [n2.code, n2.reason]);
check('the right one: in', !!n3.id && room(a).players.length === 3, n3.got);
a.ws.close(); await sleep(500);
const a2 = await player(`&name=Ann&room=${b.room}&back=${a.id}&key=${a.key}`);
check('a player coming back to a seat needs no password', a2.id === a.id && a2.last('hello').back === true, a2.got);
b.send({ t: 'setup', password: 'x'.repeat(21) }); await settle();
const n4 = await player(`&name=Right2&room=${a.room}&pw=secret`);
check('a password over 20 letters is ignored (the old one stands)', !!n4.id, n4.got);
await n4.leave();
b.send({ t: 'setup', open: true, password: 'again' }); await settle(); r = room(a2);
check('making the room open clears the password, and none can be set while open', r.open === true && r.locked === false, r);
const n5 = await player(`&name=Open&room=${a.room}`);
check('so anyone gets in', !!n5.id, n5.got);
await n5.leave();
check('the open-rooms list reports seats as "of"', await (async () => { b.send({ t: 'setup', seats: 5 }); await sleep(600); const rows = (await (await fetch(BASE + 'api/rooms?fresh=1')).json()).rooms; const row = rows.find(x => x.code === a.room); return row && row.of === 5; })(), null);

// ── spectators ──
b.send({ t: 'setup', spectators: true }); await settle();
const w1 = await player(`&room=${a.room}&watch=1`); await settle();
check('spectators on: watching works', w1.last('hello').watch === true, w1.got);
b.send({ t: 'setup', spectators: false }); await settle();
const w2 = await player(`&room=${a.room}&watch=1`);
check('spectators off: a new watcher is refused', /spectators/i.test(w2.last('bye').why || '') && !w2.last('hello').watch, w2.got);
check('the one watching already stays', !w1.code && w1.last('room').spectators === false, [w1.code, w1.last('room').spectators]);
w1.send({ t: 'leave' });

for (const p of [a2, b, n3]) await p.leave();
await sleep(300); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
