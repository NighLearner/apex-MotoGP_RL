// The warm-up before a room's race, and the four things the host sets for the race in the lobby (server/open.mjs), tried
// with scripted players (no game, no cars): the driving level, "back on the road", contact and how the wait ends; a
// start that opens a warm-up with no time for the lights; who is ready; the warm-up ending when everyone is ready, when
// the host says go, or when its time runs out; nothing counting during it; players leaving or dropping in it; a restart
// or the lobby in it.
//   node tools/mp/warm-check.mjs                               starts two room servers of its own (server/rooms.mjs): one with the real 30 s warm-up, one with a 1.5 s warm-up for the tests that wait it out. No dev server needed; about 20 s
//   BASE=http://localhost:8788/ node tools/mp/warm-check.mjs   that server's /mp instead, e.g. the Cloudflare version run locally (npx wrangler@4 dev --port 8788). Its warm-up is always 30 s, so about 1.5 minutes
import http from 'node:http';
import { DRIVES, WAITS, WARM_MS, LEAD_MS } from '../../server/open.mjs';
const BASE = process.env.BASE || '', FAR = /^https:/.test(BASE) ? 4 : 1, SHORT = 1500;
const wait = ms => new Promise(r => setTimeout(r, ms)), sleep = ms => wait(ms * FAR);
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
// W = the room server with the real warm-up; T = the one the timed tests use, and WM = how long its warm-up is
let W = BASE.replace(/^http/, 'ws') + 'mp', T = W, WM = WARM_MS;
if (!BASE) {
  const { makeRooms } = await import('../../server/rooms.mjs');
  const up = async opts => { const s = http.createServer((req, res) => res.end()); makeRooms(opts)(s); await new Promise(r => s.listen(0, '127.0.0.1', r)); return `ws://127.0.0.1:${s.address().port}/mp`; };
  W = await up(); T = await up({ warmMs: SHORT }); WM = SHORT;
}
// a scripted player: keeps every message it is sent (with the time it came), and the last hello or room message
function player(base, name, room, extra = '') {
  const ws = new WebSocket(`${base}?name=${name}&team=ferrari${room ? '&room=' + room : ''}${extra}`), p = { ws, got: [], last: null, hello: null, id: 0, room: '', key: '' };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); m.came = Date.now(); p.got.push(m); if (m.t === 'hello' || m.t === 'room') p.last = m; if (m.t === 'hello') { p.hello = m; p.id = m.id; p.room = m.room; p.key = m.key; res(p); } if (m.t === 'bye') res(p); }; });
  p.send = m => ws.send(JSON.stringify(m)); p.seen = t => p.got.filter(m => m.t === t); p.clear = () => { p.got.length = 0; };
  return p;
}
const rules = m => (m ? [m.drive, m.reset, m.contact, m.wait].join() : ''), ids = m => (m ? m.ids.slice().sort((x, y) => x - y).join() : 'none'), near = (x, to) => Math.abs(x - to) < 1500 * FAR;
const types = p => p.got.map(m => m.t), noGo = ps => ps.every(p => !p.seen('go').length);

// ── the host's rules for the race ──
const a = await player(W, 'Ann').ready, b = await player(W, 'Bob', a.room).ready, c = await player(W, 'Cy', a.room).ready, all = [a, b, c]; await sleep(300);
check('a new room: any driving level, back on the road allowed, contact on, the race starts by itself', all.every(p => rules(p.hello) === 'free,true,true,auto'), all.map(p => rules(p.hello)));
check('the choices are the ones in open.mjs', DRIVES.join() === 'free,beginner,standard,pro' && WAITS.join() === 'auto,host' && WARM_MS === 30000 && LEAD_MS === 12000, [DRIVES, WAITS, WARM_MS, LEAD_MS]);
for (const d of ['beginner', 'standard', 'pro', 'free']) { a.send({ t: 'setup', drive: d }); await sleep(200); check('the host sets the driving level to ' + d + ': everyone is told', all.every(p => rules(p.last) === d + ',true,true,auto'), all.map(p => rules(p.last))); }
a.send({ t: 'setup', reset: false }); await sleep(200);
check('the host takes away "back on the road"', all.every(p => rules(p.last) === 'free,false,true,auto'), all.map(p => rules(p.last)));
a.send({ t: 'setup', contact: false }); await sleep(200);
check('the host turns contact off', all.every(p => rules(p.last) === 'free,false,false,auto'), all.map(p => rules(p.last)));
a.send({ t: 'setup', wait: 'host' }); await sleep(200);
check('the host chooses to start the race himself', all.every(p => rules(p.last) === 'free,false,false,host'), all.map(p => rules(p.last)));
for (const m of [{ drive: 'expert' }, { drive: 2 }, { drive: null }, { reset: 'no' }, { reset: 0 }, { reset: null }, { contact: 'true' }, { contact: 1 }, { wait: 'now' }, { wait: true }]) a.send({ t: 'setup', ...m });
await sleep(300);
check('what is not one of the choices is ignored', all.every(p => rules(p.last) === 'free,false,false,host'), all.map(p => rules(p.last)));
b.send({ t: 'setup', drive: 'pro', reset: true, contact: true, wait: 'auto' }); await sleep(300);
check('a guest cannot change them', all.every(p => rules(p.last) === 'free,false,false,host'), all.map(p => rules(p.last)));
a.send({ t: 'setup', laps: 5 }); await sleep(250);
check('a set-up message without them (an older copy of the game) leaves them alone', all.every(p => rules(p.last) === 'free,false,false,host' && p.last.laps === 5), all.map(p => [rules(p.last), p.last.laps]));
a.send({ t: 'setup', drive: 'standard', reset: false, contact: true, wait: 'auto' }); await sleep(250);
check('all four in one message', all.every(p => rules(p.last) === 'standard,false,true,auto'), all.map(p => rules(p.last)));
for (const p of all) p.clear(); b.send({ t: 'ready' }); a.send({ t: 'go' }); await sleep(300);
check('in the lobby "ready" and "go" mean nothing', all.every(p => !p.got.length), all.map(types));

// ── race 1: the warm-up ends when everyone is ready ──
let t0 = Date.now(); a.send({ t: 'start' }); await sleep(300);
const s1 = b.seen('start')[0];
check('the host starts: everyone is sent the start of a warm-up, with no time for the lights', all.every(p => p.seen('start').length === 1) && !!s1 && s1.warm === true && !('at' in s1) && s1.grid.length === 3, [s1, all.map(types)]);
check('it says when the warm-up ends by itself: about 30 s from now', !!s1 && near(s1.by, t0 + WARM_MS), s1 && s1.by - t0);
check('and carries the host\'s rules for the race', !!s1 && rules(s1) === 'standard,false,true,auto' && s1.laps === 5 && s1.driver === a.id, s1);
b.send({ t: 'finish', time: 90 }); c.send({ t: 'retire' }); a.send({ t: 'setup', drive: 'pro' }); await sleep(300);
check('in the warm-up nobody can finish or retire', all.every(p => !p.seen('finish').length && !p.seen('retire').length && !p.seen('clock').length && !p.seen('over').length), all.map(types));
a.send({ t: 'ready' }); await sleep(250);
check('one player is ready: everyone is told who', all.every(p => p.seen('ready').length === 1 && ids(p.seen('ready')[0]) === String(a.id)), all.map(p => p.seen('ready')));
b.send({ t: 'ready' }); await sleep(250);
check('two are ready: the room still waits for the third', all.every(p => p.seen('ready').length === 2 && ids(p.seen('ready')[1]) === [a.id, b.id].join()) && noGo(all), all.map(types));
t0 = Date.now(); c.send({ t: 'ready' }); await sleep(300);
const g1 = b.seen('go')[0];
check('the last one is ready: the warm-up ends for everyone, the lights about 12 s ahead', !!g1 && all.every(p => p.seen('go').length === 1 && p.seen('go')[0].at === g1.at) && near(g1.at, t0 + LEAD_MS) && ids(a.seen('ready')[2]) === [a.id, b.id, c.id].join(), [g1 && g1.at - t0, all.map(types)]);
a.send({ t: 'go' }); c.send({ t: 'ready' }); await sleep(300);
check('once it has ended, another "go" or "ready" does not end it again', all.every(p => p.seen('go').length === 1), all.map(p => p.seen('go').length));
b.send({ t: 'finish', time: 90.5 }); c.send({ t: 'retire' }); await sleep(300);
check('after it a finish and a retirement count', all.every(p => p.seen('finish').some(m => m.id === b.id && m.time === 90.5) && p.seen('retire').some(m => m.id === c.id) && p.seen('clock').length === 1), all.map(types));

// ── race 2: a restart is a new warm-up; the host says go ──
for (const p of all) p.clear(); t0 = Date.now(); a.send({ t: 'restart' }); await sleep(300);
const s2 = c.seen('start')[0];
check('the host restarts: a new warm-up for everyone, about 30 s again', all.every(p => p.seen('start').length === 1) && !!s2 && s2.warm === true && !('at' in s2) && near(s2.by, t0 + WARM_MS) && noGo(all), [s2, all.map(types)]);
check('the rules are as they were: they cannot be changed during a race', !!s2 && rules(s2) === 'standard,false,true,auto', s2);
c.send({ t: 'ready' }); await sleep(250);
check('who was ready for the last race is forgotten', all.every(p => p.seen('ready').length === 1 && ids(p.seen('ready')[0]) === String(c.id)) && noGo(all), all.map(p => p.seen('ready')));
b.send({ t: 'go' }); await sleep(250);
check('a guest cannot say go', noGo(all), all.map(types));
t0 = Date.now(); a.send({ t: 'go' }); await sleep(300);
check('the host says go before everyone is ready: the warm-up ends, the lights about 12 s ahead', all.every(p => p.seen('go').length === 1) && near(a.seen('go')[0].at, t0 + LEAD_MS), all.map(types));
c.send({ t: 'finish', time: 80.25 }); await sleep(250);
check('the player who had retired is racing again: his finish counts', all.every(p => p.seen('finish').some(m => m.id === c.id && m.time === 80.25) && !p.seen('over').length), all.map(types));

// ── race 3: a restart in the warm-up; a player leaves in it ──
for (const p of all) p.clear(); a.send({ t: 'restart' }); await sleep(250); a.send({ t: 'ready' }); await sleep(200); a.send({ t: 'restart' }); await sleep(300);
check('a restart during the warm-up starts the warm-up again', all.every(p => p.seen('start').length === 2 && p.seen('start').every(m => m.warm === true && !('at' in m))) && noGo(all), all.map(types));
for (const p of all) p.clear(); b.send({ t: 'ready' }); await sleep(200); a.send({ t: 'ready' }); await sleep(250);
check('and the host, ready before that restart, has to say so again', ids(c.seen('ready')[0]) === String(b.id) && ids(c.seen('ready')[1]) === [a.id, b.id].join() && noGo(all), c.seen('ready'));
t0 = Date.now(); c.send({ t: 'leave' }); await sleep(400);
check('the one player who was not ready leaves: the rest are ready, so the warm-up ends', [a, b].every(p => p.seen('go').length === 1 && near(p.seen('go')[0].at, t0 + LEAD_MS) && !p.seen('over').length), [types(a), types(b)]);

// ── race 4: a dropped connection in the warm-up ──
a.send({ t: 'lobby' }); await sleep(250);
check('back in the lobby the rules are still the host\'s', a.last.state === 'lobby' && rules(a.last) === 'standard,false,true,auto', a.last);
for (const p of all) p.clear(); a.send({ t: 'start' }); await sleep(250); a.send({ t: 'ready' }); await sleep(250);
check('one of two is ready: waiting', noGo([a, b]), types(a));
b.ws.close(); await sleep(500);
check('the other one\'s connection drops: he is not waited for, and keeps his seat', a.seen('go').length === 1 && !a.seen('room').some(m => m.players.length === 1), types(a));
const b2 = await player(W, 'Bob', a.room, `&back=${b.id}&key=${b.key}`).ready; await sleep(300);
check('he comes back after the warm-up: told the start as it now stands, with the time for the lights', b2.id === b.id && !!b2.hello.start && b2.hello.start.warm === false && b2.hello.start.at === a.seen('go')[0].at && !b2.seen('ready').length, [b2.hello.start, types(b2)]);

// ── race 5: the host starts the race himself ──
a.send({ t: 'lobby' }); await sleep(250); a.send({ t: 'setup', wait: 'host' }); await sleep(250); a.clear(); b2.clear(); a.send({ t: 'start' }); await sleep(300);
const s5 = b2.seen('start')[0];
check('wait for the host: the warm-up has no end of its own', !!s5 && s5.warm === true && s5.by === 0 && s5.wait === 'host' && !('at' in s5), s5);
a.send({ t: 'ready' }); await sleep(250); b2.ws.close(); await sleep(500);
check('a dropped connection does not end it', noGo([a]), types(a));
const b3 = await player(W, 'Bob', a.room, `&back=${b.id}&key=${b.key}`).ready; await sleep(300);
check('he comes back during the warm-up: told it is on, and who is ready', !!b3.hello.start && b3.hello.start.warm === true && !('at' in b3.hello.start) && b3.seen('ready').length === 1 && ids(b3.seen('ready')[0]) === String(a.id), [b3.hello.start, b3.seen('ready')]);
b3.send({ t: 'ready' }); await sleep(300);
check('everyone is ready: it still waits for the host', ids(a.seen('ready')[1]) === [a.id, b.id].join() && noGo([a, b3]), types(a));
t0 = Date.now(); a.send({ t: 'go' }); await sleep(300);
check('the host says go', [a, b3].every(p => p.seen('go').length === 1 && near(p.seen('go')[0].at, t0 + LEAD_MS)), [types(a), types(b3)]);
a.send({ t: 'leave' }); b3.send({ t: 'leave' }); await sleep(200);

// ── the AI cars' finishes, a room alone, and a room everyone dropped out of ──
{
  const d = await player(W, 'Dee').ready, e = await player(W, 'Eve', d.room).ready; await sleep(200);
  d.send({ t: 'setup', bots: 3 }); await sleep(200); d.send({ t: 'start' }); await sleep(300);
  d.send({ t: 'finish', b: 101, time: 70 }); await sleep(300);
  check('in the warm-up an AI car\'s finish is not counted either', e.seen('start').length === 1 && e.seen('start')[0].grid.length === 5 && !e.seen('finish').length, types(e));
  d.send({ t: 'ready' }); e.send({ t: 'ready' }); await sleep(300); d.send({ t: 'finish', b: 101, time: 70 }); await sleep(300);
  check('after it, it is', e.seen('go').length === 1 && e.seen('finish').some(m => m.id === 101 && m.time === 70), types(e));
  d.send({ t: 'leave' }); e.send({ t: 'leave' });
  const o = await player(W, 'Solo', '', '&open=1').ready; o.send({ t: 'start' }); await sleep(250); t0 = Date.now(); o.send({ t: 'ready' }); await sleep(300);
  check('a player alone in an open room: ready, and the warm-up ends', o.seen('start')[0].warm === true && o.seen('go').length === 1 && near(o.seen('go')[0].at, t0 + LEAD_MS), types(o));
  o.send({ t: 'leave' });
  const f = await player(W, 'Fay').ready, g = await player(W, 'Gil', f.room).ready; await sleep(200);
  f.send({ t: 'start' }); await sleep(250); f.send({ t: 'ready' }); await sleep(250); f.ws.close(); await sleep(400);
  check('the ready player drops, the other is not ready: waiting', noGo([g]), types(g));
  g.ws.close(); await sleep(400);
  const f2 = await player(W, 'Fay', f.room, `&back=${f.id}&key=${f.key}`).ready; await sleep(400);
  check('everyone dropped: the warm-up did not end into an empty room', !!f2.hello.start && f2.hello.start.warm === true, f2.hello.start);
  check('the ready player is back and the other is still away: the warm-up ends', f2.seen('go').length === 1 && ids(f2.seen('ready')[0]) === String(f.id), types(f2));
  const g2 = await player(W, 'Gil', f.room, `&back=${g.id}&key=${g.key}`).ready; await sleep(300);
  check('the other one, back later, is given the time for the lights', !!g2.hello.start && g2.hello.start.warm === false && g2.hello.start.at === f2.seen('go')[0].at, g2.hello.start);
  f2.send({ t: 'leave' }); g2.send({ t: 'leave' }); await sleep(200);
}

// ── the warm-up's own time: four rooms at once ──
{
  const secs = Math.round(WM * 1.6 / 1000 + 2);
  console.log(`     (a warm-up of ${WM / 1000} s on this server: waiting about ${secs} s)`);
  const x1 = await player(T, 'Xa').ready, x2 = await player(T, 'Xb', x1.room).ready, y = await player(T, 'Yo').ready, z = await player(T, 'Zed').ready, v = await player(T, 'Vic').ready; await sleep(200);
  z.send({ t: 'setup', wait: 'host' }); await sleep(200); for (const p of [x1, x2, y, z, v]) p.clear();
  const tx = Date.now(); x1.send({ t: 'start' }); y.send({ t: 'start' }); z.send({ t: 'start' }); v.send({ t: 'start' }); await sleep(250);
  y.send({ t: 'lobby' }); z.send({ t: 'ready' });
  const sx = x2.seen('start')[0];
  await wait(Math.max(0, tx + WM * 0.6 - Date.now())); const tv = Date.now(); v.send({ t: 'restart' });
  await wait(Math.max(0, tv + WM + 1500 * FAR - Date.now()));
  const gx = x2.seen('go')[0], gv = v.seen('go');
  check('nobody says ready: the warm-up ends by itself when its time is up', !!sx && near(sx.by, tx + WM) && [x1, x2].every(p => p.seen('go').length === 1) && !!gx && gx.came - tx > WM - 300 && gx.came - tx < WM + 1500 * FAR && near(gx.at, gx.came + LEAD_MS), [sx && sx.by - tx, gx && gx.came - tx, types(x1)]);
  check('back to the lobby in the warm-up: its time running out does nothing', noGo([y]) && y.last.state === 'lobby', types(y));
  check('wait for the host: ready, and well past the time, the race has not started by itself', noGo([z]) && z.seen('start')[0].by === 0 && Date.now() - tx > Math.max(WM, 3000), [types(z), Date.now() - tx]);
  check('a restart in the warm-up: the first warm-up\'s time running out does nothing, the new one\'s ends it', gv.length === 1 && gv[0].came - tv > WM - 300 && gv[0].came - tv < WM + 1500 * FAR && v.seen('start').length === 2, [gv.map(m => m.came - tv), types(v)]);
  x1.send({ t: 'finish', time: 60 }); await sleep(250);
  check('after a warm-up that ended by itself a finish counts', x2.seen('finish').some(m => m.id === x1.id && m.time === 60), types(x2));
  t0 = Date.now(); z.send({ t: 'go' }); await sleep(300);
  check('and the host who was waited for can still say go', z.seen('go').length === 1 && near(z.seen('go')[0].at, t0 + LEAD_MS), types(z));
  for (const p of [x1, x2, y, z, v]) p.send({ t: 'leave' }); await sleep(200);
}
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
