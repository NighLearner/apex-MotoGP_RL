// Multiplayer rooms. Runs inside the game's own server (see vite.config.js) on the address /mp, over WebSocket.
// A room is up to 8 players and a four-letter code. The first player in is the host: the host picks the circuit and
// the number of laps and starts the race. The server does not run any physics: every player's own browser drives their
// own car and sends where it is 30 times a second. Players send that straight to each other where they can (a direct
// link, set up with the 'sig' messages below); the server passes it on only for pairs with no direct link.
//
// To the server:  { t: 'team', team } · { t: 'name', name } (in the lobby: the name the others see) · host only: { t: 'setup', circuit, laps, bots } { t: 'start' } { t: 'restart' } (the race again, from the grid, for everyone) { t: 'lobby' }
//                 host only, for the AI cars its browser drives: { t: 'bots', l: [[number, report]], to? } { t: 'finish', b, time }
//                 { t: 'sig', to, d } (passed to that player as { t: 'sig', from, d }: how two players set up a direct link)
//                 { t: 'pose', p: [numbers], to?: [ids] } · { t: 'finish', time } · { t: 'retire' } · { t: 'ping', c, ms } (answered with the server's clock)
// From the server: { t: 'hello', id, now, ...room } · { t: 'room', ...room } · { t: 'start', at, grid, circuit, laps, driver }
//                 { t: 'bots', id, l }
//                 { t: 'pose', id, p } · { t: 'finish', id, time } · { t: 'pong', c, now, pings: [[id, ms]] } · { t: 'bye', why }
//                 { t: 'retire', id } · { t: 'clock', at } · { t: 'over', dnf: [ids] }
// How a race ends. When the first player crosses the line, the rest have CLOCK ms to finish ('clock', at = the server's
// time when it runs out). A player may retire. The race is over when no player is still racing, or when the clock runs
// out: 'over' names the players who did not finish. Nobody has to wait for a slow or idle player.
// room = { room, host, state: 'lobby' | 'race', circuit, laps, bots (how many AI cars), players: [{ id, name, team }] }
import { WebSocketServer } from 'ws';

const MAX = 8, SLUG = /^[a-z0-9-]{2,24}$/, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', LAP_MAX = 60, BOTS = [0, 3, 5, 10], LEAD = 9000, CLOCK = 45000; // LEAD = ms from "start" to the lights going out; CLOCK = ms the others have once the first player has finished
const clean = s => String(s || '').replace(/[^A-Za-z0-9_ ]/g, '').trim().slice(0, 16) || 'Player';

export function makeRooms() {
  const rooms = new Map(), wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  const info = R => ({ room: R.code, host: R.host, state: R.state, circuit: R.circuit, laps: R.laps, bots: R.bots, players: [...R.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team })) });
  const all = (R, m, but) => { const s = JSON.stringify(m); for (const p of R.players.values()) if (p.id !== but && p.ws.readyState === 1) p.ws.send(s); };
  const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)]; if (!rooms.has(c)) return c; } };

  function join(ws, q) {
    let code = String(q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const team = SLUG.test(q.get('team') || '') ? q.get('team') : 'ferrari';
    if (!code) { code = newCode(); rooms.set(code, { code, players: new Map(), host: 0, next: 1, state: 'lobby', circuit: 'monza', laps: 3, bots: 0, botDone: new Set(), endAt: 0, over: false, timer: null }); }
    const R = rooms.get(code), bye = why => { send(ws, { t: 'bye', why }); ws.close(); };
    if (!R) return bye('There is no room with that code.');
    if (R.players.size >= MAX) return bye('That room is full.');
    if (R.state !== 'lobby') return bye('That room is in the middle of a race. Try again when it ends.');
    const id = R.next++, me = { id, ws, name: clean(q.get('name')), team, done: 0, out: false, ping: -1 };
    // is the race decided? Over when nobody is still racing, or when the clock has run out.
    const settle = () => {
      if (R.state !== 'race' || R.over) return;
      const open = [...R.players.values()].filter(p => !p.done && !p.out);
      if (open.length && !(R.endAt && Date.now() >= R.endAt)) return;
      R.over = true; clearTimeout(R.timer); all(R, { t: 'over', dnf: open.map(p => p.id) });
    };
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
      else if (m.t === 'name' && R.state === 'lobby' && typeof m.name === 'string' && m.name.length <= 64) { me.name = clean(m.name); all(R, { t: 'room', ...info(R) }); }
      else if (m.t === 'setup' && host && R.state === 'lobby') { if (SLUG.test(m.circuit || '')) R.circuit = m.circuit; if (Number.isInteger(m.laps) && m.laps >= 1 && m.laps <= LAP_MAX) R.laps = m.laps; if (BOTS.includes(m.bots)) R.bots = m.bots; all(R, { t: 'room', ...info(R) }); }
      else if ((m.t === 'start' && host && R.state === 'lobby') || (m.t === 'restart' && host && R.state === 'race')) { // restart: the same race again from the grid, for everyone, at any moment of it
        R.state = 'race'; for (const p of R.players.values()) { p.done = 0; p.out = false; } R.botDone.clear(); R.endAt = 0; R.over = false; clearTimeout(R.timer);
        const grid = [...R.players.keys()]; for (let k = 1; k <= R.bots; k++) grid.push(100 + k); // AI cars are numbers above 100
        for (let i = grid.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [grid[i], grid[j]] = [grid[j], grid[i]]; } // a drawn grid
        all(R, { t: 'start', at: Date.now() + LEAD, grid, circuit: R.circuit, laps: R.laps, driver: R.host }); // driver: whose browser runs the AI cars
      }
      else if (m.t === 'finish' && Number.isInteger(m.b)) { if (host && R.state === 'race' && !R.over && m.b > 100 && m.b <= 100 + R.bots && !R.botDone.has(m.b) && m.time > 0 && m.time < 36000) { R.botDone.add(m.b); all(R, { t: 'finish', id: m.b, time: +m.time }, id); } } // an AI car has finished
      else if (m.t === 'bots') { // the AI cars, from the host whose browser drives them: passed on like its own car's reports
        if (!host || R.state !== 'race' || !Array.isArray(m.l) || m.l.length > 10 || !m.l.every(e => Array.isArray(e) && Number.isInteger(e[0]) && e[0] > 100 && e[0] <= 100 + R.bots && Array.isArray(e[1]) && e[1].length <= 16 && e[1].every(Number.isFinite))) return;
        if (!Array.isArray(m.to)) return all(R, { t: 'bots', id, l: m.l }, id);
        const s = JSON.stringify({ t: 'bots', id, l: m.l }); for (const to of m.to.slice(0, MAX)) { const p = R.players.get(to); if (p && p.id !== id && p.ws.readyState === 1) p.ws.send(s); }
      }
      else if (m.t === 'finish' && R.state === 'race' && !R.over && !me.done && !me.out && m.time > 0 && m.time < 36000) {
        me.done = +m.time; all(R, { t: 'finish', id, time: me.done });
        if (!R.endAt && [...R.players.values()].some(p => !p.done && !p.out)) { R.endAt = Date.now() + CLOCK; all(R, { t: 'clock', at: R.endAt }); R.timer = setTimeout(settle, CLOCK + 30); }
        settle();
      }
      else if (m.t === 'retire' && R.state === 'race' && !R.over && !me.done && !me.out) { me.out = true; all(R, { t: 'retire', id }); settle(); }
      else if (m.t === 'lobby' && host && R.state === 'race') { R.state = 'lobby'; clearTimeout(R.timer); all(R, { t: 'room', ...info(R) }); }
    });
    ws.on('close', () => {
      R.players.delete(id);
      if (!R.players.size) { clearTimeout(R.timer); return void rooms.delete(code); }
      if (R.host === id) R.host = R.players.keys().next().value;
      all(R, { t: 'room', ...info(R) }); settle(); // the one who left may have been the last still racing
    });
  }

  // attach to the game's http server: only /mp is taken, everything else (the dev server's own live-reload socket) is left alone
  return function attach(http) {
    if (!http) return;
    http.on('upgrade', (req, socket, head) => { const url = new URL(req.url, 'http://local'); if (url.pathname === '/mp') wss.handleUpgrade(req, socket, head, ws => join(ws, url.searchParams)); });
  };
}
