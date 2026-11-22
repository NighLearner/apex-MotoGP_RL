// Multiplayer rooms. Runs inside the game's own server (see vite.config.js) on the address /mp, over WebSocket.
// A room is up to 8 players and a four-letter code. The first player in is the host: the host picks the circuit and
// the number of laps and starts the race. The server does not run any physics: every player's own browser drives their
// own car and sends where it is 30 times a second. Players send that straight to each other where they can (a direct
// link, set up with the 'sig' messages below); the server passes it on only for pairs with no direct link.
//
// To the server:  { t: 'team', team } · host only: { t: 'setup', circuit, laps } { t: 'start' } { t: 'lobby' }
//                 { t: 'sig', to, d } (passed to that player as { t: 'sig', from, d }: how two players set up a direct link)
//                 { t: 'pose', p: [numbers], to?: [ids] } · { t: 'finish', time } · { t: 'ping', c, ms } (answered with the server's clock)
// From the server: { t: 'hello', id, now, ...room } · { t: 'room', ...room } · { t: 'start', at, grid, circuit, laps }
//                 { t: 'pose', id, p } · { t: 'finish', id, time } · { t: 'pong', c, now, pings: [[id, ms]] } · { t: 'bye', why }
// room = { room, host, state: 'lobby' | 'race', circuit, laps, players: [{ id, name, team }] }
import { WebSocketServer } from 'ws';

const MAX = 8, SLUG = /^[a-z0-9-]{2,24}$/, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', LAPS = [1, 3, 5, 10], LEAD = 9000; // LEAD = ms from "start" to the lights going out
const clean = s => String(s || '').replace(/[^A-Za-z0-9_ ]/g, '').trim().slice(0, 16) || 'Player';

export function makeRooms() {
  const rooms = new Map(), wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  const info = R => ({ room: R.code, host: R.host, state: R.state, circuit: R.circuit, laps: R.laps, players: [...R.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team })) });
  const all = (R, m, but) => { const s = JSON.stringify(m); for (const p of R.players.values()) if (p.id !== but && p.ws.readyState === 1) p.ws.send(s); };
  const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)]; if (!rooms.has(c)) return c; } };

  function join(ws, q) {
    let code = String(q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const team = SLUG.test(q.get('team') || '') ? q.get('team') : 'ferrari';
    if (!code) { code = newCode(); rooms.set(code, { code, players: new Map(), host: 0, next: 1, state: 'lobby', circuit: 'monza', laps: 3 }); }
    const R = rooms.get(code), bye = why => { send(ws, { t: 'bye', why }); ws.close(); };
    if (!R) return bye('There is no room with that code.');
    if (R.players.size >= MAX) return bye('That room is full.');
    if (R.state !== 'lobby') return bye('That room is in the middle of a race. Try again when it ends.');
    const id = R.next++, me = { id, ws, name: clean(q.get('name')), team, done: 0, ping: -1 };
    R.players.set(id, me); if (!R.host) R.host = id;
    send(ws, { t: 'hello', id, now: Date.now(), ...info(R) }); all(R, { t: 'room', ...info(R) }, id);

    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      const host = R.host === id;
      if (m.t === 'ping') { // answered with the server's clock and everyone's ping (each player reports their own)
        if (!Number.isFinite(m.c)) return; if (Number.isFinite(m.ms)) me.ping = Math.max(-1, Math.min(9999, Math.round(m.ms)));
        send(ws, { t: 'pong', c: m.c, now: Date.now(), pings: [...R.players.values()].map(p => [p.id, p.ping]) });
      }
      else if (m.t === 'pose') { // to everyone else, or only to the players named in "to" (the ones this player has no direct link with)
        if (R.state !== 'race' || !Array.isArray(m.p) || m.p.length > 16 || !m.p.every(Number.isFinite)) return;
        if (!Array.isArray(m.to)) return all(R, { t: 'pose', id, p: m.p }, id);
        const s = JSON.stringify({ t: 'pose', id, p: m.p }); for (const to of m.to.slice(0, MAX)) { const p = R.players.get(to); if (p && p.id !== id && p.ws.readyState === 1) p.ws.send(s); }
      }
      else if (m.t === 'sig') { const p = R.players.get(m.to); if (p && p.id !== id && m.d && typeof m.d === 'object') send(p.ws, { t: 'sig', from: id, d: m.d }); } // two players setting up their direct link
      else if (m.t === 'team' && R.state === 'lobby' && SLUG.test(m.team || '')) { me.team = m.team; all(R, { t: 'room', ...info(R) }); }
      else if (m.t === 'setup' && host && R.state === 'lobby') { if (SLUG.test(m.circuit || '')) R.circuit = m.circuit; if (LAPS.includes(m.laps)) R.laps = m.laps; all(R, { t: 'room', ...info(R) }); }
      else if (m.t === 'start' && host && R.state === 'lobby') {
        R.state = 'race'; for (const p of R.players.values()) p.done = 0;
        const grid = [...R.players.keys()]; for (let i = grid.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [grid[i], grid[j]] = [grid[j], grid[i]]; } // a drawn grid
        all(R, { t: 'start', at: Date.now() + LEAD, grid, circuit: R.circuit, laps: R.laps });
      }
      else if (m.t === 'finish' && R.state === 'race' && !me.done && m.time > 0 && m.time < 36000) { me.done = +m.time; all(R, { t: 'finish', id, time: me.done }); }
      else if (m.t === 'lobby' && host && R.state === 'race') { R.state = 'lobby'; all(R, { t: 'room', ...info(R) }); }
    });
    ws.on('close', () => {
      R.players.delete(id);
      if (!R.players.size) return void rooms.delete(code);
      if (R.host === id) R.host = R.players.keys().next().value;
      all(R, { t: 'room', ...info(R) });
    });
  }

  // attach to the game's http server: only /mp is taken, everything else (the dev server's own live-reload socket) is left alone
  return function attach(http) {
    if (!http) return;
    http.on('upgrade', (req, socket, head) => { const url = new URL(req.url, 'http://local'); if (url.pathname === '/mp') wss.handleUpgrade(req, socket, head, ws => join(ws, url.searchParams)); });
  };
}
