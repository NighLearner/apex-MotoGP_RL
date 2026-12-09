// Names in a room, tried with scripted players: the name given when joining, changing it in the lobby, what is
// allowed in a name, and no changes once a race is on.
//   node tools/mp/name-check.mjs                    against the dev server (ws://localhost:5391/mp)
//   BASE=ws://localhost:8788/mp node ...            against the Cloudflare version run locally
const BASE = process.env.BASE || 'ws://localhost:5391/mp', FAR = /^wss:/.test(BASE) ? 4 : 1;
const sleep = ms => new Promise(r => setTimeout(r, ms * FAR));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
function player(name, room) {
  const q = new URLSearchParams({ team: 'ferrari' }); if (name !== null) q.set('name', name); if (room) q.set('room', room);
  const ws = new WebSocket(`${BASE}?${q}`), p = { ws, last: null, id: 0, room: '' };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hello' || m.t === 'room') p.last = m; if (m.t === 'start' && m.warm) ws.send(JSON.stringify({ t: 'ready' })); if (m.t === 'hello') { p.id = m.id; p.room = m.room; res(p); } }; });
  p.send = m => ws.send(JSON.stringify(m)); p.names = () => p.last.players.map(q => q.name).join('|');
  return p;
}
const a = await player('Asha').ready, b = await player(null, a.room).ready, c = await player('<b>Zed</b> the 3rd!!', a.room).ready; await sleep(300);
check('the name given when joining is the name everyone sees', a.names() === b.names() && a.names().startsWith('Asha|'), a.names());
check('no name given: shown as Player and their number in the room', a.last.players[1].name === 'Player ' + b.id, a.names());
check('marks and symbols are taken out of a name', a.last.players[2].name === 'bZedb the 3rd', a.last.players[2].name);
b.send({ t: 'name', name: 'Vikram Singh' }); await sleep(300);
check('a name changed in the lobby reaches everyone', [a, b, c].every(p => p.last.players[1].name === 'Vikram Singh'), [a.names(), c.names()]);
b.send({ t: 'name', name: 'A name that is far too long to fit' }); await sleep(300);
check('a long name is cut to 16 letters', a.last.players[1].name === 'A name that is f', a.last.players[1].name);
b.send({ t: 'name', name: '   ' }); await sleep(300);
check('an empty name becomes Player and their number', a.last.players[1].name === 'Player ' + b.id, a.last.players[1].name);
b.send({ t: 'name', name: 42 }); b.send({ t: 'name', name: 'x'.repeat(500) }); await sleep(300);
check('something that is not a name, or a huge one, is ignored', a.last.players[1].name === 'Player ' + b.id, a.last.players[1].name);
b.send({ t: 'name', name: 'Vikram' }); await sleep(200); c.send({ t: 'name', name: 'Vikram' }); await sleep(300);
check('two players may share a name', a.last.players[1].name === 'Vikram' && a.last.players[2].name === 'Vikram' && a.last.players[1].id !== a.last.players[2].id, a.names());
a.send({ t: 'start' }); await sleep(300); b.send({ t: 'name', name: 'Changed' }); await sleep(300);
a.send({ t: 'lobby' }); await sleep(300);
check('a name cannot be changed while a race is on', a.last.players[1].name === 'Vikram', a.names());
for (const p of [a, b, c]) p.ws.close();
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
