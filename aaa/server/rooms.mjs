import { reviewContact, adjusted } from './stewards.mjs';
// Multiplayer rooms. Runs inside the game's own server (see vite.config.js) on the address /mp, over WebSocket.
// A room is up to 8 players and a four-letter code. The first player in is the host: the host picks the circuit and
// the number of laps and starts the race. The server does not run any physics: every player's own browser drives their
// own car and sends where it is 30 times a second. Players send that straight to each other where they can (a direct
// link, set up with the 'sig' messages below); the server passes it on only for pairs with no direct link.
//
// A room is private or open (server/open.mjs): an open room is on the list that /api/rooms gives (list() below) and has
// no AI cars; a private room's host may add them.
// A new room is open when it is made with ?open=1; the host may change it with 'setup'.
//
// To the server:  { t: 'team', team, paint } (paint = the player's own paint for that car, see open.mjs; also given when joining, as ?paint=) · { t: 'name', name } (in the lobby: the name the others see; no name, or plain "Player", is shown as "Player N", N = the player's number) · host only: { t: 'setup', circuit, laps, bots, level, open, drive, reset, contact, wait, line, grid, seats, password, spectators } (open.mjs) { t: 'kick', id } { t: 'host', id } (hands the room to another player) { t: 'start' } { t: 'restart' } (the race again, from the grid, for everyone) { t: 'go' } (ends the warm-up) { t: 'lobby' }
//                 { t: 'ready' } (in a race: this player's game has loaded the circuit)
//                 { t: 'ready', on } (in the lobby: ready or not; starts nothing) · { t: 'best', circuit, ms } (in the lobby: this player's best lap on the room's circuit)
//                 { t: 'leave' } (going for good: without it a closed connection keeps its seat for 20 s, and the player may come
//                 back to it by connecting with ?room=CODE&back=<id>&key=<the key from hello>)
//                 host only, for the AI cars its browser drives: { t: 'bots', l: [[number, report]], to? } { t: 'finish', b, time }
//                 { t: 'sig', to, d } (passed to that player as { t: 'sig', from, d }: how two players set up a direct link)
//                 { t: 'pose', p: [numbers], to?: [ids] } · { t: 'finish', time } · { t: 'retire' } · { t: 'ping', c, ms } (answered with the server's clock)
//                 { t: 'chat', q } (a ready-made message, by its number) · { t: 'chat', text } (typed; rude words go out as asterisks) -> everyone gets { t: 'chat', id, q | text }
// A locked room (a password) needs ?pw= to join; refused with close code 4006. A player the host removed gets { t: 'kicked' } and close code 4003, and cannot come back to the seat.
// Spectators connect with ?room=CODE&watch=1 (open rooms only, and only while the host allows spectators): 'hello' has watch: true and id 0, and start (the race as it stands) when one is on;
//                 they get every message the players get and every car's reports; players are told { t: 'watchers', n } and, while n > 0,
//                 send their reports through the room as well (to: [] when nobody else needs them that way)
// From the server: { t: 'hello', id, now, ...room } · { t: 'room', ...room } · { t: 'start', warm: true, by, grid, circuit, laps, level, driver, drive, reset, contact, contactMode, line, wait }
//                 { t: 'ready', ids: [the players who are ready] } · { t: 'go', at }
//                 { t: 'bots', id, l }
//                 { t: 'pose', id, p } · { t: 'finish', id, time } · { t: 'pong', c, now, pings: [[id, ms]] } · { t: 'bye', why }
//                 { t: 'retire', id } · { t: 'clock', at } · { t: 'over', dnf: [ids] }
// How a race starts (open.mjs). 'start' opens a warm-up and carries no time for the lights: every game loads the circuit
// and says 'ready'. With wait 'auto' the warm-up ends when every player still connected is ready, or at "by" (the
// server's time, WARM_MS after the start) at the latest; with wait 'host' "by" is 0 and it ends only when the host says
// 'go' (the host may say it in 'auto' too). 'go' then gives everyone the lights time: at = LEAD_MS from then. Nobody can
// finish or retire during the warm-up. A player who comes back after a dropped connection is given the start as it now
// stands in 'hello' (warm: false and "at" once the warm-up has ended).
// How a race ends. When the first player crosses the line, the rest have CLOCK ms to finish ('clock', at = the server's
// time when it runs out). A player may retire. The race is over when no player is still racing, or when the clock runs
// out: 'over' names the players who did not finish. Nobody has to wait for a slow or idle player.
// room = { room, host, state: 'lobby' | 'race', circuit, laps, contactMode, line, grid, seats, locked, spectators (open.mjs moreInfo), bots (how many AI cars: always 0 in an open room), level (how hard they drive: open.mjs), open, drive, reset, contact, wait (the host's rules for the race: open.mjs), players: [{ id, name, team, paint, best, ready }] }
import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { QUICK, CHAT_GAP, AI_LEVELS, AI_LEVEL, DRIVES, WAITS, WARM_MS, LEAD_MS, IDLE_WARN, IDLE_BYE, QUIET, idleFor, cleanChat, listRow, listOrder, cleanPaint, cleanPose, fillRoom, setupMore, moreInfo, playerRow, cleanBest, makeGrid, KICK_CODE, KICK_WHY, PW_CODE, PW_NEED, PW_WRONG, NO_WATCH, QM_WAIT, QM_SIZE, matchTrack, prepareMatch, FULL_CODE, LATE_CODE, SCHED_GONE, SCHED_FULL } from './open.mjs';

const WATCH_MAX = 8, MAX = 14, SLUG = /^[a-z0-9-]{2,24}$/, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', LAP_MAX = 60, BOTS = [0, 3, 5, 10], CLOCK = 45000, GRACE = 20000; // CLOCK = ms the others have once the first player has finished; GRACE = ms a player whose connection dropped keeps the seat
const clean = s => String(s || '').replace(/[^A-Za-z0-9_ ]/g, '').trim().slice(0, 16) || 'Player';
const named = (s, id) => { const n = clean(s); return n === 'Player' ? 'Player ' + id : n; }; // no name of their own: told apart by their number in the room

// opts.warmMs: a warm-up shorter than WARM_MS, for tools/mp/warm-check.mjs
export function makeRooms(opts = {}) {
  const pending = () => [...rooms.values()].find(r => r.sched > Date.now() && r.state === 'lobby');
  const warmMs = opts.warmMs ?? WARM_MS, idleScale = opts.idleScale ?? 1; // idleScale: only for the checks, which cannot wait minutes
  const rooms = new Map(), wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  const hostOf = R => R.players.get(R.host) || {};
  const info = R => ({ room: R.code, sched: R.sched || 0, host: R.sched ? 0 : R.host, state: R.state, circuit: R.circuit, laps: R.laps, bots: R.bots, level: R.level, open: R.open, drive: R.drive, reset: R.reset, wait: R.wait, ...moreInfo(R), watchers: R.watchers.size, players: [...R.players.values()].map(p => playerRow(R, p)) });
  const all = (R, m, but) => { const s = JSON.stringify(m); for (const p of R.players.values()) if (p.id !== but && p.ws.readyState === 1) p.ws.send(s); toWatchers(R, s); };
  // Spectators (an open room only, WATCH_MAX at most): connections that hear everything the players hear and every car's
  // reports, but take no seat, are not players (not listed, not on the grid, not waited for) and say nothing but 'ping' and 'leave'
  const toWatchers = (R, s) => { for (const w of R.watchers) if (w.readyState === 1) w.send(s); };
  const tellWatchers = R => { const s = JSON.stringify({ t: 'watchers', n: R.watchers.size }); for (const p of R.players.values()) if (p.ws.readyState === 1) p.ws.send(s); }; // players send their reports through the room while anyone watches
  const closeWatchers = (R, why) => { for (const w of R.watchers) { send(w, { t: 'bye', why }); try { w.close(); } catch { /* closed already */ } } R.watchers.clear(); };
  function watch(ws, q) {
    const R = rooms.get(String(q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)), bye = why => { send(ws, { t: 'bye', why }); ws.close(); };
    if (!R) return bye('There is no room with that code.');
    if (!R.open) return bye('Only public rooms can be watched.');
    if (!R.spectators) return bye(NO_WATCH);
    if (R.watchers.size >= WATCH_MAX) return bye('That room has as many people watching as it can take.');
    R.watchers.add(ws);
    send(ws, { t: 'hello', id: 0, watch: true, now: Date.now(), start: R.state === 'race' && !R.over ? R.last : undefined, ...info(R) }); tellWatchers(R);
    ws.on('message', raw => { let m; try { m = JSON.parse(raw); } catch { return; } if (m.t === 'ping' && Number.isFinite(m.c)) send(ws, { t: 'pong', c: m.c, now: Date.now(), pings: [...R.players.values()].map(p => [p.id, p.ping]) }); else if (m.t === 'leave') ws.close(); });
    ws.on('close', () => { if (R.watchers.delete(ws)) tellWatchers(R); });
  }
  // The warm-up before a race (open.mjs). go: it ends, and the lights go out LEAD_MS from now.
  const readyIds = R => [...R.players.values()].filter(p => p.ready).map(p => p.id);
  // after a setup: a new circuit forgets everyone's best lap; a new circuit or race length asks everyone to say ready again
  const setupDone = (R, was) => { for (const p of R.players.values()) { if (R.circuit !== was.circuit) p.best = 0; if (R.circuit !== was.circuit || R.laps !== was.laps) p.lobbyReady = false; } };
  const go = R => { if (!R.warm) return; R.warm = false; clearTimeout(R.warmer); R.last = { ...R.last, warm: false, at: Date.now() + LEAD_MS }; all(R, { t: 'go', at: R.last.at }); };
  // with wait 'auto' it ends as soon as every player still connected is ready: a dropped connection is not waited for
  const goIfReady = R => { if (!R.warm || R.wait !== 'auto') return; const here = [...R.players.values()].filter(p => !p.away); if (here.length && here.every(p => p.ready)) go(R); };
  const start = R => {
    R.review = null; R.state = 'race'; for (const p of R.players.values()) { p.done = 0; p.out = false; p.ready = false; p.lobbyReady = false; } R.botDone.clear(); R.endAt = 0; R.over = false; clearTimeout(R.timer); clearTimeout(R.warmer);
    const grid = makeGrid(R.grid, [...R.players.values()], R.bots); // AI cars are numbers above 100
    // the warm-up begins: no time for the lights yet ('go' brings it). by = when it ends by itself; 0 = only when the host says go
    R.warm = true; R.last = { t: 'start', warm: true, by: R.wait === 'auto' ? Date.now() + warmMs : 0, grid, circuit: R.circuit, laps: R.laps, level: R.open ? undefined : R.level, driver: R.host, drive: R.drive, reset: R.reset, contact: R.contact !== 'off', contactMode: R.contact, line: R.line, wait: R.wait }; all(R, R.last); // driver: whose browser runs the AI cars; kept for a player who comes back after a dropped connection
    if (R.wait === 'auto') R.warmer = setTimeout(() => go(R), warmMs);
  };
  const schedStart = R => {
    if (!R.sched || rooms.get(R.code) !== R || R.state !== 'lobby' || !R.players.size) return;
    clearTimeout(R.schedTimer);
    prepareMatch(R, [...R.players.values()].map(p => [p.id, p.ping]));
    all(R, { t: 'room', ...info(R) });
    start(R);
  };
  const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)]; if (!rooms.has(c)) return c; } };

  function join(ws, q) {
    if (q.get('watch') === '1') return watch(ws, q);
    let code = String(q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const team = SLUG.test(q.get('team') || '') ? q.get('team') : 'ferrari';
    let sched = 0;
    if (!code && q.get('quick') === '1') {
      const current = pending();
      sched = current?.sched || Date.now() + QM_WAIT;
      if (current) code = current.code;
      else do { code = 'O' + newCode().slice(1); } while (rooms.has(code));
    }
    if (!code || (sched && !rooms.has(code))) { code = code || newCode(); rooms.set(code, { code, players: new Map(), host: 0, next: 1, state: 'lobby', circuit: SLUG.test(q.get('circuit') || '') ? q.get('circuit') : 'monza', laps: 3, bots: 0, level: AI_LEVEL, open: q.get('open') === '1', drive: 'free', reset: true, contact: 'on', wait: 'auto', warm: false, warmer: null, botDone: new Set(), endAt: 0, over: false, timer: null, watchers: new Set() }); fillRoom(rooms.get(code));
      if (sched) { const N = rooms.get(code); Object.assign(N, { sched, open: false, circuit: matchTrack(), laps: 3, seats: QM_SIZE, spectators: false }); N.schedTimer = setTimeout(() => schedStart(N), sched - Date.now()); } // nobody may change these: there is no host
    }
    const R = rooms.get(code), bye = (why, c) => { send(ws, { t: 'bye', why }); if (c) ws.close(c, why); else ws.close(); }; // c: a close code the game can tell apart (open.mjs)
    if (!R) return bye('There is no room with that code.');
    // A player whose connection dropped comes back with the seat's number and the key it was given: the seat was kept
    // (GRACE), with everything about it, and the race, if there is one, goes on for them where it was.
    const back = +q.get('back') || 0, old = back ? R.players.get(back) : null;
    if (back && R.kicked.includes(back)) return bye(KICK_WHY, KICK_CODE);
    if (back && !(old && old.key === q.get('key'))) return bye('Your seat in that room is gone.');
    if (!old && R.sched && (sched !== R.sched || sched <= Date.now())) return bye(SCHED_GONE, LATE_CODE);
    if (!old && R.password && q.get('pw') !== R.password) return bye(q.get('pw') ? PW_WRONG : PW_NEED, PW_CODE);
    if (!old && R.players.size >= Math.min(MAX, R.seats)) return R.sched ? bye(SCHED_FULL, FULL_CODE) : bye('That room is full.');
    if (!old && R.state !== 'lobby') return R.sched ? bye(SCHED_GONE, LATE_CODE) : bye('That room is in the middle of a race. Try again when it ends.');
    const id = old ? old.id : R.next++, me = old || { id, ws, name: named(q.get('name'), id), team, paint: cleanPaint(q.get('paint')), done: 0, out: false, ready: false, lobbyReady: false, best: 0, ping: -1, key: crypto.randomBytes(12).toString('hex'), away: null, left: false };
    if (old) { clearTimeout(me.away); me.away = null; const was = me.ws; me.ws = ws; try { was.close(); } catch { /* closed already */ } }
    // is the race decided? Over when nobody is still racing, or when the clock has run out.
    const settle = () => {
      if (R.state !== 'race' || R.over || R.warm) return;
      const open = [...R.players.values()].filter(p => !p.done && !p.out);
      if (open.length && !(R.endAt && Date.now() >= R.endAt)) return;
      R.over = true; clearTimeout(R.timer); all(R, { t: 'over', dnf: open.map(p => p.id) }); queueMicrotask(rest);
    };
    R.players.set(id, me); if (!R.host) R.host = id;
    send(ws, { t: 'hello', id, now: Date.now(), key: me.key, back: !!old, start: old && R.state === 'race' ? R.last : undefined, ...info(R) }); all(R, { t: 'room', ...info(R) }, id);
    if (R.sched && R.players.size === QM_SIZE) schedStart(R);
    if (old && R.warm) { send(ws, { t: 'ready', ids: readyIds(R) }); goIfReady(R); }

    // The idle clock (server/open.mjs): started again by anything a player does, and by the room changing state.
    const rest = () => {
      clearTimeout(R.idle); clearTimeout(R.idleEnd); R.idle = R.idleEnd = null; if (rooms.get(code) !== R) return;
      if (!idleFor(R)) return;
      R.idle = setTimeout(() => {
        all(R, { t: 'idle', secs: Math.round(IDLE_WARN * idleScale / 1000) });
        R.idleEnd = setTimeout(() => {
          for (const p of [...R.players.values()]) { p.left = true; clearTimeout(p.away); send(p.ws, { t: 'bye', why: IDLE_BYE }); try { p.ws.close(); } catch { /* closed already */ } }
          R.players.clear(); clearTimeout(R.timer); clearTimeout(R.warmer); closeWatchers(R, IDLE_BYE); rooms.delete(code);
        }, IDLE_WARN * idleScale);
      }, idleFor(R) * idleScale);
    };
    rest();
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!QUIET.has(m.t)) queueMicrotask(rest);
      const driver = R.host === id, host = driver && !R.sched;
      if (m.t === 'contact') {
        const verdict = reviewContact(R, id, m);
        if (verdict) all(R, verdict);
        return;
      }
      if (m.t === 'raceNow' && R.players.size === 1) schedStart(R);
      if (m.t === 'ping') { // answered with the server's clock and everyone's ping (each player reports their own)
        if (!Number.isFinite(m.c)) return; if (Number.isFinite(m.ms)) me.ping = Math.max(-1, Math.min(9999, Math.round(m.ms)));
        send(ws, { t: 'pong', c: m.c, now: Date.now(), pings: [...R.players.values()].map(p => [p.id, p.ping]) });
      }
      else if (m.t === 'pose') { // to everyone else, or only to the players named in "to" (the ones this player has no direct link with)
        const o = R.state === 'race' && cleanPose(m, id, driver, R.bots); if (!o) return;
        if (!Array.isArray(m.to)) return all(R, o, id);
        const s = JSON.stringify(o); for (const to of m.to.slice(0, MAX)) { const p = R.players.get(to); if (p && p.id !== id && p.ws.readyState === 1) p.ws.send(s); } toWatchers(R, s);
      }
      else if (m.t === 'sig') { const p = R.players.get(m.to); if (p && p.id !== id && m.d && typeof m.d === 'object') send(p.ws, { t: 'sig', from: id, d: m.d }); } // two players setting up their direct link
      else if (m.t === 'team' && R.state === 'lobby' && SLUG.test(m.team || '')) { me.team = m.team; me.paint = cleanPaint(m.paint); all(R, { t: 'room', ...info(R) }); }
      else if (m.t === 'name' && R.state === 'lobby' && typeof m.name === 'string' && m.name.length <= 64) { me.name = named(m.name, id); all(R, { t: 'room', ...info(R) }); }
      else if (m.t === 'setup' && host && R.state === 'lobby') { const was = { circuit: R.circuit, laps: R.laps }; if (SLUG.test(m.circuit || '')) R.circuit = m.circuit; if (Number.isInteger(m.laps) && m.laps >= 1 && m.laps <= LAP_MAX) R.laps = m.laps; if (typeof m.open === 'boolean' && m.open !== R.open) { R.open = m.open; R.bots = 0; } if (!R.open && BOTS.includes(m.bots)) R.bots = m.bots; if (AI_LEVELS.includes(m.level)) R.level = m.level; if (DRIVES.includes(m.drive)) R.drive = m.drive; if (typeof m.reset === 'boolean') R.reset = m.reset; if (WAITS.includes(m.wait)) R.wait = m.wait; setupMore(R, m); setupDone(R, was); all(R, { t: 'room', ...info(R) }); }
      else if ((m.t === 'start' && host && R.state === 'lobby') || (m.t === 'restart' && host && R.state === 'race')) start(R); // restart: the same race again from the grid, for everyone, at any moment of it
      else if (m.t === 'ready' && R.state === 'race') { me.ready = true; all(R, { t: 'ready', ids: readyIds(R) }); goIfReady(R); }
      else if (m.t === 'ready' && R.state === 'lobby' && typeof m.on === 'boolean') { queueMicrotask(rest); if (me.lobbyReady !== m.on) { me.lobbyReady = m.on; all(R, { t: 'room', ...info(R) }); } } // ready in the lobby: starts nothing
      else if (m.t === 'best' && R.state === 'lobby') { const ms = cleanBest(R, m); if (ms && me.best !== ms) { me.best = ms; all(R, { t: 'room', ...info(R) }); } }
      else if (m.t === 'kick' && host && Number.isInteger(m.id) && m.id !== id && R.players.has(m.id)) { // the host removes a player: the seat is free at once and cannot be taken back
        const t = R.players.get(m.id); R.kicked.push(t.id); t.left = true; send(t.ws, { t: 'kicked' }); send(t.ws, { t: 'bye', why: KICK_WHY }); try { t.ws.close(KICK_CODE, KICK_WHY); } catch { /* closed already */ } t.gone();
      }
      else if (m.t === 'host' && host && (R.state === 'lobby' || !R.bots) && Number.isInteger(m.id) && m.id !== id && R.players.has(m.id) && !R.players.get(m.id).away) { R.host = m.id; all(R, { t: 'room', ...info(R) }); } // the host hands the room to another player (not during a race with AI cars: the host's browser drives them)
      else if (m.t === 'go' && host && R.warm) go(R);
      else if (m.t === 'finish' && Number.isInteger(m.b)) { if (driver && R.state === 'race' && !R.warm && !R.over && m.b > 100 && m.b <= 100 + R.bots && !R.botDone.has(m.b) && m.time > 0 && m.time < 36000) { R.botDone.add(m.b); all(R, { t: 'finish', id: m.b, time: adjusted(R, m.b, m.time) }, id); } } // an AI car has finished
      else if (m.t === 'bots') { // the AI cars, from the host whose browser drives them: passed on like its own car's reports
        if (!driver || R.state !== 'race' || !Array.isArray(m.l) || m.l.length > 10 || !m.l.every(e => Array.isArray(e) && Number.isInteger(e[0]) && e[0] > 100 && e[0] <= 100 + R.bots && Array.isArray(e[1]) && e[1].length <= 16 && e[1].every(Number.isFinite))) return;
        if (!Array.isArray(m.to)) return all(R, { t: 'bots', id, l: m.l }, id);
        const s = JSON.stringify({ t: 'bots', id, l: m.l }); for (const to of m.to.slice(0, MAX)) { const p = R.players.get(to); if (p && p.id !== id && p.ws.readyState === 1) p.ws.send(s); } toWatchers(R, s);
      }
      else if (m.t === 'finish' && R.state === 'race' && !R.warm && !R.over && !me.done && !me.out && m.time > 0 && m.time < 36000) {
        me.done = adjusted(R, id, m.time); all(R, { t: 'finish', id, time: me.done });
        if (!R.endAt && [...R.players.values()].some(p => !p.done && !p.out)) { R.endAt = Date.now() + CLOCK; all(R, { t: 'clock', at: R.endAt }); R.timer = setTimeout(settle, CLOCK + 30); }
        settle();
      }
      else if (m.t === 'retire' && R.state === 'race' && !R.warm && !R.over && !me.done && !me.out) { me.out = true; all(R, { t: 'retire', id }); settle(); }
      else if (m.t === 'chat') { // a ready-made message or a typed one, in any room. One every CHAT_GAP ms at most
        const now = Date.now(); if (now - (me.said || 0) < CHAT_GAP) return; let out = null;
        if (Number.isInteger(m.q) && m.q >= 0 && m.q < QUICK.length) out = { t: 'chat', id, q: m.q };
        else if (typeof m.text === 'string' && m.text.length <= 600) { const text = cleanChat(m.text); if (text) out = { t: 'chat', id, text }; }
        if (out) { me.said = now; all(R, out); }
      }
      else if (m.t === 'leave') { me.left = true; ws.close(); }
      else if (m.t === 'lobby' && host && R.state === 'race') { R.state = 'lobby'; R.warm = false; clearTimeout(R.timer); clearTimeout(R.warmer); all(R, { t: 'room', ...info(R) }); }
    });
    const gone = me.gone = () => { // out of the room for good
      if (R.players.get(id) !== me) return; clearTimeout(me.away); R.players.delete(id);
      if (!R.players.size) { clearTimeout(R.timer); clearTimeout(R.warmer); clearTimeout(R.schedTimer); clearTimeout(R.idle); clearTimeout(R.idleEnd); closeWatchers(R, 'Everyone has left that room.'); return void rooms.delete(code); }
      if (R.host === id) R.host = R.players.keys().next().value;
      all(R, { t: 'room', ...info(R) }); goIfReady(R); settle(); // the one who left may have been the last not ready, or the last still racing
    };
    ws.on('close', () => {
      if (me.ws !== ws) return;                  // this player is already back on a new connection
      if (me.left || (R.sched && R.state === 'lobby')) return gone();                // said goodbye first: the seat is free at once
      me.away = setTimeout(gone, GRACE);         // a dropped connection: the seat is kept for a while
      goIfReady(R);                              // and a warm-up does not wait for it
    });
  }

  // attach to the game's http server: only /mp is taken, everything else (the dev server's own live-reload socket) is left alone
  // the open rooms, for the Multiplayer screen's list (/api/rooms)
  const list = () => listOrder([...rooms.values()].filter(R => R.open && R.players.size).map(R => listRow(R.code, R, [...R.players.values()], hostOf(R).name || 'Player')));
  attach.quick = () => {
    const r = pending();
    return { circuit: r?.circuit || matchTrack(), players: r?.players.size || 0, deadline: r?.sched };
  };
  attach.list = list; return attach;
  function attach(http) {
    if (!http) return;
    http.on('upgrade', (req, socket, head) => { const url = new URL(req.url, 'http://local'); if (url.pathname === '/mp') wss.handleUpgrade(req, socket, head, ws => join(ws, url.searchParams)); });
  }
}
