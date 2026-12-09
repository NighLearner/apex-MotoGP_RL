// A race nobody is driving is closed (server/open.mjs): the rule, with scripted players and the waits scaled down.
//   node tools/mp/idle-check.mjs        (starts its own room server; about 25 s)
import http from 'node:http';
import { makeRooms } from '../../server/rooms.mjs';
import { IDLE, IDLE_WARN, IDLE_BYE } from '../../server/open.mjs';

const K = 0.005, race = IDLE.race * K, after = IDLE.after * K, warn = IDLE_WARN * K;
const srv = http.createServer((q, s) => s.end()); makeRooms({ idleScale: K, warmMs: 400 })(srv);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const WS = `ws://127.0.0.1:${srv.address().port}/mp`, sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' -> ' + JSON.stringify(got))); if (!ok) bad++; };
function player(name, room, here) { // here: answers the room's "still there?" as a present player's browser does
  const t0 = Date.now(), ws = new WebSocket(`${WS}?name=${name}&team=mclaren` + (room ? `&room=${room}` : '')), p = { ws, got: [], room: '', closed: 0 };
  ws.onmessage = e => { const m = JSON.parse(e.data); m.at = Date.now() - t0; p.got.push(m); if (m.t === 'hello') p.room = m.room; if (m.t === 'idle' && here) ws.send(JSON.stringify({ t: 'here' })); if (m.t === 'start' && m.warm) ws.send(JSON.stringify({ t: 'ready' })); };
  ws.onclose = () => { p.closed = Date.now() - t0; };
  p.send = o => ws.send(JSON.stringify(o)); p.seen = t => p.got.filter(m => m.t === t);
  return new Promise(r => { ws.onopen = () => setTimeout(() => r(p), 150); });
}
const near = (v, want) => Math.abs(v - want) < 450;

// a lobby is left alone, however long nothing happens in it
const a = await player('Ann'); await sleep(race + warn + 900);
check('a lone player in a lobby is never asked and never closed', !a.seen('idle').length && !a.closed, [a.seen('idle').length, a.closed]);

// a race nobody answers for: asked after the wait (counted from the start), then closed
a.send({ t: 'start' }); await sleep(600); const t0 = a.seen('start')[0].at;
check('a race is on (after the warm-up)', a.seen('go').length === 1, a.got.map(m => m.t));
await sleep(race + warn + 800);
check('a race in progress is asked "still there?" after the wait', a.seen('idle').length === 1 && near(a.seen('idle')[0].at - t0, race + 150), a.seen('idle').map(m => m.at - t0));
check('no answer: told why and the connection is closed', a.seen('bye').some(m => m.why === IDLE_BYE) && a.closed > 0, [a.seen('bye'), a.closed]);
const late = await player('Late', a.room); await sleep(200);
check('the room is gone: its code no longer works', late.seen('bye').some(m => /no room/i.test(m.why)), late.got);

// a race whose player is there: the browser answers and the race goes on
const b = await player('Bea', '', true); b.send({ t: 'start' }); await sleep(2 * (race + warn) + 1200);
check('a player who is there is asked again and again and never closed', b.seen('idle').length >= 2 && !b.closed && !b.seen('bye').length, [b.seen('idle').length, b.closed]);

// a race that is over: asked sooner, and a lobby the host went back to is left alone again
const c = await player('Cy', '', true); c.send({ t: 'start' }); await sleep(600); c.send({ t: 'finish', time: 61.5 }); await sleep(300);
const over = c.seen('over')[0] || {}; await sleep(after + warn / 2);
check('a race that is over is asked sooner', c.seen('idle').length === 1 && near(c.seen('idle')[0].at - over.at, after), [c.seen('idle').map(m => m.at), over.at]);
c.send({ t: 'lobby' }); await sleep(race + warn + 900);
check('back in the lobby: not asked again, never closed', c.seen('idle').length === 1 && !c.closed, [c.seen('idle').length, c.closed]);
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
