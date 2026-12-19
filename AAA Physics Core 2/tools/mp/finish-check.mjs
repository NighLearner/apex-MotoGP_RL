// The rules for how a room's race ends, tried with scripted players (no game, no cars):
// the clock that starts when the first player finishes, retiring, "did not finish", and a player leaving mid-race.
//   node tools/mp/finish-check.mjs                       against the dev server (ws://localhost:5391/mp)
//   BASE=ws://localhost:8788/mp node ...                 against the Cloudflare version run locally
//   BASE=wss://f1.honkpop.com/mp node ...                against the live game (it makes one real room)
// Takes about 50 s: one test waits for the real 45 s clock.
// A race begins with a warm-up (warm-check.mjs): each scripted player says it is ready as soon as it is told of the start,
// so the room says go at once, and only then do finishes and retirements count.
const BASE = process.env.BASE || 'ws://localhost:5391/mp';
const FAR = /^wss:/.test(BASE) ? 4 : 1; // over the internet a message takes about 0.2 s there and back: wait four times as long
const sleep = ms => new Promise(r => setTimeout(r, ms * (ms < 1000 ? FAR : 1)));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
function player(name, room) {
  const ws = new WebSocket(`${BASE}?name=${name}&team=ferrari${room ? '&room=' + room : ''}`), p = { ws, got: [], id: 0, room: '', name };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); p.got.push(m); if (m.t === 'start' && m.warm) ws.send(JSON.stringify({ t: 'ready' })); if (m.t === 'hello') { p.id = m.id; p.room = m.room; res(p); } }; });
  p.send = m => ws.send(JSON.stringify(m)); p.seen = t => p.got.filter(m => m.t === t); p.clear = () => { p.got.length = 0; };
  return p;
}
const a = await player('Ann').ready, b = await player('Bob', a.room).ready, c = await player('Cy', a.room).ready, all = [a, b, c];
const start = async () => {
  for (const p of all) p.clear(); a.send({ t: 'start' }); for (let i = 0; i < 100 && !all.every(p => p.seen('go').length); i++) await sleep(50);
  check('the race is on: everyone was ready, so the warm-up ended', all.every(p => p.seen('start').length === 1 && p.seen('go').length === 1), all.map(p => p.got.map(m => m.t)));
};
check('three players are in one room', a.room.length === 4 && b.room === a.room && c.room === a.room && a.id !== b.id, [a.room, b.room, c.room]);

// race 1: one finishes, one retires, the last finishes
await start();
a.send({ t: 'finish', time: 200.5 }); await sleep(300);
const ck = b.seen('clock')[0];
check('the first finish starts a clock for everyone', all.every(p => p.seen('clock').length === 1), all.map(p => p.seen('clock').length));
check('the clock runs out about 45 s from now', !!ck && Math.abs(ck.at - Date.now() - 45000) < 1500, ck && ck.at - Date.now());
check('nobody is told the race is over yet', all.every(p => !p.seen('over').length), 0);
b.send({ t: 'retire' }); await sleep(300);
check('a retirement is told to everyone', all.every(p => p.seen('retire').length === 1 && p.seen('retire')[0].id === b.id), all.map(p => p.seen('retire')));
check('still not over: one player is racing', all.every(p => !p.seen('over').length), 0);
b.send({ t: 'finish', time: 210 }); await sleep(200);
check('a retired player cannot then finish', a.seen('finish').length === 1, a.seen('finish'));
c.send({ t: 'finish', time: 215.25 }); await sleep(300);
check('the last finisher ends the race at once, nobody marked as not finished', all.every(p => p.seen('over').length === 1 && p.seen('over')[0].dnf.length === 0), all.map(p => p.seen('over')));
check('only one clock was started', a.seen('clock').length === 1, a.seen('clock'));

// race 2: one finishes, one sits idle, one leaves: the clock ends it and the idle one did not finish
a.send({ t: 'lobby' }); await sleep(200); await start();
const t0 = Date.now(); a.send({ t: 'finish', time: 180 }); await sleep(300); c.send({ t: 'leave' }); await sleep(300); // 'leave' is what the game says on its way out: a connection that just closes keeps its seat for 20 s (blip-check.mjs)
check('one player leaving does not end the race while another is still racing', !a.seen('over').length, a.seen('over'));
console.log('     (waiting for the 45 s clock)');
while (!a.seen('over').length && Date.now() - t0 < 50000) await new Promise(r => setTimeout(r, 250));
const ov = a.seen('over')[0], took = (Date.now() - t0) / 1000;
check('the clock ends the race', !!ov && took > 44 && took < 47, took);
check('the idle player is the one who did not finish', !!ov && ov.dnf.length === 1 && ov.dnf[0] === b.id, ov);
b.send({ t: 'finish', time: 300 }); await sleep(200);
check('a finish after the race is over is not counted', a.seen('finish').length === 1, a.seen('finish'));

// race 3: everyone retires
a.send({ t: 'lobby' }); await sleep(200); all.pop(); await start();
a.send({ t: 'retire' }); await sleep(200);
check('one of two retiring does not end the race', !a.seen('over').length, a.seen('over'));
b.send({ t: 'retire' }); await sleep(300);
check('when everyone has retired the race is over at once, with no clock', a.seen('over').length === 1 && !a.seen('clock').length && a.seen('over')[0].dnf.length === 0, [a.seen('over'), a.seen('clock')]);

// race 4: the last player still racing leaves
a.send({ t: 'lobby' }); await sleep(200); await start();
a.send({ t: 'finish', time: 190 }); await sleep(300); b.send({ t: 'leave' }); await sleep(400);
check('when the only player still racing leaves, the race is over', a.seen('over').length === 1, a.seen('over'));
a.ws.close();
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
