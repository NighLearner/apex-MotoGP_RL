// A room that sleeps (worker/room.js), on the local Cloudflare version started so that the room forgets its memory
// before every event, as a room that slept does:
//   npx wrangler@4 dev --port 8788 --var FORGET:1        then        node tools/mp/sleep-check.mjs
// Scripted players only. About 100 s (it waits out the 30 s warm-up, the 45 s end clock and the 20 s seat grace).
const BASE = process.env.BASE || 'http://localhost:8788/';
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) { console.error('local addresses only'); process.exit(1); }
const WS = BASE.replace(/^http/, 'ws') + 'mp', sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' -> ' + JSON.stringify(got))); if (!ok) bad++; };
const player = (name, q = '') => new Promise(res => {
  const ws = new WebSocket(`${WS}?name=${name}&team=mclaren${q}`), p = { ws, got: [], room: '', id: 0, key: '', closed: 0 };
  ws.onmessage = e => { const m = JSON.parse(e.data); m.rx = Date.now(); p.got.push(m); if (m.t === 'hello') { p.room = m.room; p.id = m.id; p.key = m.key; res(p); } if (m.t === 'bye') res(p); };
  ws.onclose = () => { p.closed = Date.now(); };
  p.send = o => ws.send(JSON.stringify(o)); p.seen = t => p.got.filter(m => m.t === t); p.last = t => p.seen(t).at(-1) || {};
  p.wait = async (t, n = 1, ms = 6000) => { for (let i = 0; i < ms / 50 && p.seen(t).length < n; i++) await sleep(50); return p.seen(t); };
});
const names = m => (m.players || []).map(p => p.name).join(',');

// the lobby is kept: settings, names, who the host is
const a = await player('Ann'), b = await player('Bea', '&room=' + a.room), c = await player('Cy', '&room=' + a.room);
a.send({ t: 'setup', laps: 7, circuit: 'spa', drive: 'pro', reset: false }); b.send({ t: 'name', name: 'Beatrix' }); await sleep(700);
const r1 = c.last('room');
check('settings and names are kept between events', r1.laps === 7 && r1.circuit === 'spa' && r1.drive === 'pro' && r1.reset === false && names(r1) === 'Ann,Beatrix,Cy' && r1.host === a.id, r1);
a.send({ t: 'ping', c: 1, ms: 42 }); b.send({ t: 'ping', c: 1, ms: 180 }); await sleep(300); c.send({ t: 'ping', c: 5 });
const pong = (await c.wait('pong'))[0] || {}, pm = new Map(pong.pings || []);
check('pings are kept on the connections', pong.c === 5 && pm.get(a.id) === 42 && pm.get(b.id) === 180 && pm.get(c.id) === -1 && Math.abs(pong.now - Date.now()) < 2000, pong);

// a dropped connection: the seat is kept, and taken back with its key
b.ws.close(); await sleep(600);
check('a dropped player still has the seat', names(c.last('room')) === 'Ann,Beatrix,Cy', c.last('room'));
const thief = await player('Thief', `&room=${a.room}&back=${b.id}&key=nope`);
check('a seat is not given to a wrong key', /seat .* gone/i.test(thief.last('bye').why || ''), thief.got);
const b2 = await player('Bea', `&room=${a.room}&back=${b.id}&key=${b.key}`);
check('the player comes back to the same seat', b2.last('hello').back === true && b2.id === b.id && names(b2.last('hello')) === 'Ann,Beatrix,Cy', b2.last('hello'));

// the warm-up ends by itself after 30 s (an alarm, not a timer), with one player never ready
a.send({ t: 'start' }); const st = (await c.wait('start'))[0] || {};
check('start: a warm-up for all three, on the grid drawn', st.warm === true && st.grid?.length === 3 && st.laps === 7 && st.drive === 'pro', st);
a.send({ t: 'ready' }); b2.send({ t: 'ready' }); await sleep(800);
check('two of three ready: no go', !c.seen('go').length && c.last('ready').ids?.length === 2, c.seen('ready'));
const go = (await c.wait('go', 1, 33000))[0];
check('the warm-up ends by itself 30 s after the start', !!go && Math.abs(go.at - 12000 - st.by) < 1500 && Math.abs(go.rx - st.rx - 30000) < 2500, go && [go.at - st.by, go.rx - st.rx]);

// mid-race: a drop and a return get the race back; the 45 s clock ends the race by itself
c.ws.close(); await sleep(500);
const c2 = await player('Cy', `&room=${a.room}&back=${c.id}&key=${c.key}`), h = c2.last('hello');
check('back mid-race: told the race and when its lights went out', h.back === true && h.start && h.start.warm === false && h.start.at === go.at && h.start.grid.length === 3, h.start);
a.send({ t: 'pose', p: [1, 2, 3] }); const pose = (await c2.wait('pose'))[0] || {};
check('car reports are passed on', pose.id === a.id && pose.p?.length === 3 && b2.seen('pose').length === 1, pose);
a.send({ t: 'finish', time: 71.5 }); const ck = (await c2.wait('clock'))[0] || {};
check('first finish: the 45 s clock', c2.last('finish').id === a.id && Math.abs(ck.at - Date.now() - 45000) < 2500, [c2.last('finish'), ck.at - Date.now()]);
b2.send({ t: 'retire' }); await sleep(500);
check('a retirement is passed on, the race is not over yet', c2.last('retire').id === b.id && !c2.seen('over').length, c2.got.map(m => m.t));
const over = (await c2.wait('over', 1, 48000))[0];
check('the clock runs out by itself: over, and who did not finish', !!over && over.dnf.join() === String(c.id) && Math.abs(over.rx - ck.at) < 2500, over && [over.dnf, over.rx - ck.at]);

// a seat nobody comes back to is freed after 20 s (an alarm); the host's seat passes on
a.send({ t: 'lobby' }); await sleep(500); const gone = Date.now(); a.ws.close();
for (let i = 0; i < 500 && c2.last('room').players?.length !== 2; i++) await sleep(50);
const r2 = c2.last('room');
check('a dropped seat is freed after 20 s and the next player hosts', names(r2) === 'Beatrix,Cy' && r2.host === b.id && Math.abs(r2.rx - gone - 20000) < 2500 && r2.state === 'lobby', [names(r2), r2.host, r2.rx - gone]);
const late = await player('Late', `&room=${a.room}&back=${a.id}&key=${a.key}`);
check('too late: that seat is gone', /seat .* gone/i.test(late.last('bye').why || ''), late.got);

// the last players leave: the room is over, its code is free
b2.send({ t: 'leave' }); c2.send({ t: 'leave' }); await sleep(700);
const none = await player('None', '&room=' + a.room);
check('an empty room is gone', /no room/i.test(none.last('bye').why || ''), none.got);
const again = await player('Again'); again.send({ t: 'leave' });
check('and new rooms still open', !!again.room && again.id === 1, again.got[0]);
await sleep(300); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
