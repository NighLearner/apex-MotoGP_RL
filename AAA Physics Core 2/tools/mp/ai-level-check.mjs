// How hard a room's AI cars drive, tried with scripted players: a new room's level, the host changing it, who may not,
// what is not a level, and the level going out with the start of a race. An open room sends none (it has no AI cars).
//   node tools/mp/ai-level-check.mjs                against the dev server (ws://localhost:5391/mp)
//   BASE=ws://localhost:8788/mp node ...            against the Cloudflare version run locally
const BASE = process.env.BASE || 'ws://localhost:5391/mp', FAR = /^wss:/.test(BASE) ? 4 : 1;
const sleep = ms => new Promise(r => setTimeout(r, ms * FAR));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
function player(name, room, more = {}) {
  const q = new URLSearchParams({ team: 'ferrari', name, ...more }); if (room) q.set('room', room);
  const ws = new WebSocket(`${BASE}?${q}`), p = { ws, last: null, start: null, id: 0, room: '' };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hello' || m.t === 'room') p.last = m; if (m.t === 'start') p.start = m; if (m.t === 'start' && m.warm) ws.send(JSON.stringify({ t: 'ready' })); if (m.t === 'hello') { p.id = m.id; p.room = m.room; res(p); } }; });
  p.send = m => ws.send(JSON.stringify(m));
  return p;
}
const a = await player('Host').ready, b = await player('Guest', a.room).ready; await sleep(300);
check('a new room\'s AI level is Normal, and both players are told', a.last.level === 'normal' && b.last.level === 'normal', [a.last.level, b.last.level]);
a.send({ t: 'setup', bots: 3, level: 'pro' }); await sleep(300);
check('the host sets Pro: everyone sees it', a.last.level === 'pro' && b.last.level === 'pro' && b.last.bots === 3, [a.last.level, b.last.level, b.last.bots]);
b.send({ t: 'setup', level: 'easy' }); await sleep(300);
check('a guest cannot change it', a.last.level === 'pro', a.last.level);
a.send({ t: 'setup', level: 'impossible' }); a.send({ t: 'setup', level: 3 }); a.send({ t: 'setup', level: null }); await sleep(300);
check('what is not a level is ignored', a.last.level === 'pro' && a.last.bots === 3, [a.last.level, a.last.bots]);
a.send({ t: 'setup', laps: 5 }); await sleep(300);
check('a set-up message with no level in it (an older copy of the game) leaves the level alone', a.last.level === 'pro' && a.last.laps === 5, [a.last.level, a.last.laps]);
for (const lv of ['easy', 'normal', 'hard']) { a.send({ t: 'setup', level: lv }); await sleep(250); check('the host sets ' + lv, b.last.level === lv, b.last.level); }
a.send({ t: 'setup', level: 'pro' }); await sleep(250); a.send({ t: 'start' }); await sleep(400);
check('the start of the race carries the level to everyone', a.start && b.start && a.start.level === 'pro' && b.start.level === 'pro' && b.start.grid.filter(id => id > 100).length === 3, [a.start, b.start]);
a.send({ t: 'setup', level: 'easy' }); await sleep(300); a.send({ t: 'lobby' }); await sleep(300);
check('it cannot be changed while a race is on', a.last.level === 'pro', a.last.level);
a.send({ t: 'start' }); await sleep(300); b.start = null; a.send({ t: 'restart' }); await sleep(400);
check('a restart keeps the level', b.start && b.start.level === 'pro', b.start);
for (const p of [a, b]) { p.send({ t: 'leave' }); }
const o = await player('Open', '', { open: '1' }).ready; await sleep(300); o.send({ t: 'setup', level: 'pro' }); await sleep(250); o.send({ t: 'start' }); await sleep(400);
check('an open room starts its race with no level and no AI cars', o.start && o.start.level === undefined && !('ai' in o.start) && o.start.grid.length === 1 && o.start.grid[0] === o.id, o.start);
o.send({ t: 'leave' }); await sleep(200);
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
