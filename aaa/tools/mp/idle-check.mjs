// A room nobody is using is closed (server/open.mjs): the rule, with scripted players and the waits scaled down.
//   node tools/mp/idle-check.mjs        (starts its own room server; about 25 s)
import http from 'node:http';
import { makeRooms } from '../../server/rooms.mjs';
import { IDLE, IDLE_WARN, IDLE_BYE } from '../../server/open.mjs';

const K = 0.005, alone = IDLE.alone * K, lobby = IDLE.lobby * K, race = IDLE.race * K, after = IDLE.after * K, warn = IDLE_WARN * K;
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

// alone in the lobby and not there: asked, then closed
const a = await player('Ann'); await sleep(alone + warn + 700);
check('alone in a lobby: asked "still there?" after the wait', a.seen('idle').length === 1 && near(a.seen('idle')[0].at, alone), a.seen('idle').map(m => m.at));
check('no answer: told why and the connection is closed', a.seen('bye').some(m => m.why === IDLE_BYE) && a.closed > 0 && near(a.closed, alone + warn), [a.seen('bye'), a.closed]);
const late = await player('Late', a.room); await sleep(200);
check('the room is gone: its code no longer works', late.seen('bye').some(m => /no room/i.test(m.why)), late.got);

// alone but there: the browser answers and the room stays
const b = await player('Bea', '', true); await sleep(2 * (alone + warn) + 600);
check('a player who is there is asked again and again and never closed', b.seen('idle').length >= 2 && !b.closed && !b.seen('bye').length, [b.seen('idle').length, b.closed]);

// two in a lobby: the longer wait; something done starts it again
const c = await player('Cy'), d = await player('Di', c.room); await sleep(alone + warn + 300);
check('two in a lobby are not asked after the lone player\'s wait', !c.seen('idle').length && !c.closed, c.seen('idle'));
c.send({ t: 'chat', q: 0 }); const t1 = Date.now(); await sleep(lobby - 700);
check('a chat message starts the wait again', !c.seen('idle').length, c.seen('idle').map(m => m.at));
await sleep(700 + warn + 800);
check('then both are asked, and with no answer both are closed', c.seen('idle').length === 1 && d.seen('idle').length === 1 && c.closed > 0 && d.closed > 0, [c.seen('idle').length, d.seen('idle').length, c.closed, d.closed, Date.now() - t1]);

// a race nobody is driving, and a race that is over
const e = await player('Eve'); e.send({ t: 'start' }); await sleep(600);
check('a race is on (after the warm-up)', e.seen('go').length === 1, e.got.map(m => m.t));
await sleep(race + warn + 800);
check('a race in progress is asked after the race\'s wait, counted from the start', e.seen('idle').length === 1 && near(e.seen('idle')[0].at, race + 150), e.seen('idle').map(m => m.at));
check('a race nobody answers for is closed', e.closed > 0 && e.seen('bye').some(m => m.why === IDLE_BYE), [e.closed, e.seen('bye')]);
const f = await player('Fay', '', false); f.send({ t: 'start' }); await sleep(600); f.send({ t: 'finish', time: 61.5 }); await sleep(200);
check('a finished race is over', f.seen('over').length === 1, f.got.map(m => m.t));
const t2 = Date.now(); await sleep(after + warn + 600);
check('a race that is over closes after its shorter wait', f.closed > 0 && near(f.closed, 950 + after + warn), [f.closed, 950 + after + warn]);
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
