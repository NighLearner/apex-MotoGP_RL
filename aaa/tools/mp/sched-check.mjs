// Quick Match protocol test. Run against an empty local preview or wrangler dev.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
const base = process.env.BASE || 'http://localhost:5397/';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(base)) throw Error('local servers only');
const sockets = [];
async function player() {
  const ws = new WebSocket(base.replace('http', 'ws') + 'mp?quick=1');
  sockets.push(ws);
  const messages = [];
  ws.onmessage = e => messages.push(JSON.parse(e.data));
  const wait = async (t, timeout = 5000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const msg = messages.find(m => m.t === t);
      if (msg) return msg;
      await sleep(25);
    }
    throw Error('Missing ' + t + ' after ' + messages.map(m => m.t).join(', '));
  };
  return { hello: await wait('hello'), wait, messages, send: m => ws.send(JSON.stringify(m)), ws };
}
try {
  const solo = await player();
  assert.equal(solo.hello.host, 0);
  assert.equal(solo.hello.seats, 10);
  solo.send({t: 'raceNow'});
  const first = await solo.wait('start');
  assert.equal(first.grid.filter(i => i > 100).length, 9);
  assert.equal(first.laps, 3);
  console.log('PASS solo instant start and nine AI');
  const a = await player(), b = await player();
  assert.notEqual(a.hello.room, solo.hello.room);
  assert.equal(a.hello.room, b.hello.room);
  assert.equal(a.hello.sched, b.hello.sched);
  assert.ok(Math.abs(a.hello.sched - a.hello.now - 20000) < 2000);
  a.send({t: 'setup', laps: 8});
  a.send({t: 'raceNow'});
  a.send({t: 'ping', ms: 180, c: 1});
  b.send({t: 'ping', ms: 30, c: 1});
  const c = await player();
  c.ws.close();
  await sleep(600);
  const list = await (await fetch(base + 'api/rooms?fresh=1')).json();
  assert.equal(list.quick.players, 2);
  assert.ok(!list.rooms.some(r => r.code === a.hello.room));
  assert.ok(!a.messages.some(m => m.t === 'start'));
  const race = await a.wait('start', 23000);
  assert.ok(Date.now() >= a.hello.sched - 100);
  assert.equal(race.driver, b.hello.id);
  assert.equal(race.grid.filter(i => i > 100).length, 8);
  assert.deepEqual(race.grid, (await b.wait('start')).grid);
  assert.equal(race.laps, 3);
  console.log('PASS shared deadline, cancellation, locked rules, low ping AI driver and eight AI');
  const full = await Promise.all(Array.from({ length: 10 }, player));
  const starts = await Promise.all(full.map(p => p.wait('start')));
  assert.equal(new Set(full.map(p => p.hello.room)).size, 1);
  assert.ok(starts.every(r => r.grid.length === 10 && r.grid.every(i => i < 100)));
  console.log('PASS full human grid starts immediately');
} finally { for (const ws of sockets) ws.close(); }
