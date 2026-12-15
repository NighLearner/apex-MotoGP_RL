import { reviewContact, adjusted } from '../server/stewards.mjs';
// A multiplayer room on Cloudflare: one Durable Object per room code. The rules are those of server/rooms.mjs (the
// room server the game uses on a computer); what differs is how the room is kept, because Cloudflare bills a room for
// every second it is running.
//
// A room that sleeps. The players' connections are handed to Cloudflare (acceptWebSocket), which keeps them open while
// this object is unloaded; it is loaded again, and billed, only while a message is being handled. For that to work the
// object may hold nothing that lives only in memory:
//   - the room (R) is one row of the object's own database, written after every change to it (never for car reports);
//   - a connection knows whose it is from its attachment: { id: seat, conn: which connection of that seat, ping };
//   - nothing waits on a timer: every "later" is a time in R.due, or a seat's awayUntil, and one alarm is set for the
//     soonest of them (alarm()).
// When the object is loaded again the constructor has run and this.R is unread: wake() reads it back. A seat that has
// no connection then (a new version of this server drops every connection without a word) is given the usual grace
// to come back, so a room lives through an update.
import { DurableObject } from 'cloudflare:workers';
import { statsOf } from './stats.js';
import { QUICK, CHAT_GAP, AI_LEVELS, AI_LEVEL, DRIVES, WAITS, WARM_MS, LEAD_MS, LIST_BEAT, IDLE_WARN, IDLE_BYE, QUIET, idleFor, cleanChat, listRow, cleanPaint, cleanPose, fillRoom, setupMore, moreInfo, playerRow, cleanBest, makeGrid, KICK_CODE, KICK_WHY, PW_CODE, PW_NEED, PW_WRONG, NO_WATCH, QM_SIZE, prepareMatch, FULL_CODE, LATE_CODE, SCHED_GONE, SCHED_FULL } from '../server/open.mjs';

export const WATCH_MAX = 8, MAX = 14, LAP_MAX = 60, BOTS = [0, 3, 5, 10], CLOCK = 45000, GRACE = 20000; // CLOCK = ms the others have once the first player has finished; GRACE = ms a player whose connection dropped keeps the seat
export const SLUG = /^[a-z0-9-]{2,24}$/;
const clean = s => String(s || '').replace(/[^A-Za-z0-9_ ]/g, '').trim().slice(0, 16) || 'Player';
const named = (s, id) => { const n = clean(s); return n === 'Player' ? 'Player ' + id : n; }; // no name of their own: told apart by their number in the room
const send = (ws, m) => { try { ws.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch { /* that player has gone */ } };
const newKey = () => [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
const att = ws => { try { return ws.deserializeAttachment() || null; } catch { return null; } };

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.R = undefined; // undefined = not read yet; null = there is no room here
    this.sql.exec('CREATE TABLE IF NOT EXISTS room (k INTEGER PRIMARY KEY, v TEXT NOT NULL)');
  }

  // ── keeping the room ──
  // FORGET=1 (only ever set for the checks): the room is read back before every event, as if the object had slept
  wake() {
    if (this.R !== undefined && this.env.FORGET !== '1') return this.R;
    const row = [...this.sql.exec('SELECT v FROM room WHERE k = 1')][0]; this.R = row ? fillRoom(JSON.parse(row.v)) : null; // fillRoom: a room kept by an older version lacks the newer rules
    const R = this.R; if (!R) return null;
    const socks = this.socks(), now = Date.now(); let changed = false;
    for (const p of this.seats()) if (!socks.has(p.id) && !p.awayUntil) { p.awayUntil = now + GRACE; changed = true; }
    if (changed) { this.save(); this.arm(); }
    return R;
  }
  save() { if (this.R) this.sql.exec('INSERT INTO room (k, v) VALUES (1, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', JSON.stringify(this.R)); }
  seats() { return Object.values(this.R.players); } // in the order they joined (seat numbers only go up)
  // each seat's own connection: the newest one made for it
  socks() {
    const out = new Map(); if (!this.R) return out;
    for (const ws of this.ctx.getWebSockets()) { const a = att(ws), p = a && this.R.players[a.id]; if (p && p.conn === a.conn) out.set(p.id, ws); }
    return out;
  }
  all(m, but) { const s = JSON.stringify(m); for (const [id, ws] of this.socks()) if (id !== but) send(ws, s); this.toWatchers(s); }
  // Spectators (an open room only, WATCH_MAX at most): connections with { watch: 1 } as their attachment. They hear what the
  // players hear and every car's reports, take no seat, are not players, and say nothing but 'ping' and 'leave' (server/rooms.mjs)
  watchers(but) { return this.ctx.getWebSockets().filter(w => w !== but && (att(w) || {}).watch); }
  toWatchers(s) { for (const w of this.watchers()) send(w, s); }
  tellWatchers(but) { const n = this.watchers(but).length; for (const ws of this.socks().values()) send(ws, { t: 'watchers', n }); }
  watch(ws, q) {
    const R = this.wake(), bye = why => { send(ws, { t: 'bye', why }); try { ws.close(1000, 'bye'); } catch { /* closed already */ } };
    if (!R) return bye('There is no room with that code.');
    if (!R.open) return bye('Only public rooms can be watched.');
    if (!R.spectators) return bye(NO_WATCH);
    if (this.watchers(ws).length >= WATCH_MAX) return bye('That room has as many people watching as it can take.');
    ws.serializeAttachment({ watch: 1 });
    send(ws, { t: 'hello', id: 0, watch: true, now: Date.now(), start: R.state === 'race' && !R.over ? R.last : undefined, ...this.info() }); this.tellWatchers();
  }
  pings() { const out = []; const socks = this.socks(); for (const p of this.seats()) { const ws = socks.get(p.id), a = ws && att(ws); out.push([p.id, a && Number.isFinite(a.ping) ? a.ping : -1]); } return out; }
  info() { const R = this.R; return { room: R.code, sched: R.sched || 0, host: R.sched ? 0 : R.host, state: R.state, circuit: R.circuit, laps: R.laps, bots: R.bots, level: R.level, open: R.open, drive: R.drive, reset: R.reset, wait: R.wait, ...moreInfo(R), watchers: this.watchers().length, players: this.seats().map(p => playerRow(R, p)) }; }
  // the admin page's list of rooms (worker/stats.js): only counts, never names
  note(kind) { const R = this.R; this.ctx.waitUntil(statsOf(this.env).room(kind, { rid: R.rid, code: R.code, country: R.country, state: R.state, circuit: R.circuit, laps: R.laps, bots: R.bots, open: !!R.open, players: this.seats().length }).catch(() => {})); }
  // the list of open rooms (kept by the Board object): told of every change, and every LIST_BEAT for as long as the room is open
  pub(gone) {
    const R = this.R, on = !gone && R.open && this.seats().length > 0, board = this.env.BOARD.get(this.env.BOARD.idFromName('board')), host = R.players[R.host] || {};
    if (R.sched) {
      const count = !gone && R.state === 'lobby' ? this.seats().length : 0;
      this.ctx.waitUntil(board.matchCount(R.code, R.sched, count).catch(() => {}));
      return;
    }
    this.ctx.waitUntil(board.openRoom(R.code, on ? listRow(R.code, R, this.seats(), host.name || 'Player') : null).catch(() => {}));
    R.due.list = on ? Date.now() + LIST_BEAT : 0;
  }
  // one alarm, for the soonest thing that is due
  arm() {
    const R = this.R; if (!R) return;
    let t = 0; for (const v of [R.due.sched, R.due.warm, R.due.clock, R.due.idle, R.due.idleEnd, R.due.list, ...this.seats().map(p => p.awayUntil)]) if (v && (!t || v < t)) t = v;
    if (t === R.alarm) return; R.alarm = t; this.save();
    if (t) this.ctx.storage.setAlarm(t); else this.ctx.storage.deleteAlarm();
  }
  // The idle clock (server/open.mjs): started again by anything a player does, and by the room changing state.
  rest() { const R = this.R, ms = idleFor(R); R.due.idle = ms ? Date.now() + ms : 0; R.due.idleEnd = 0; }
  end(kind = 'close', why = 'Everyone has left that room.') { // the room is over: its code is free again
    for (const w of this.watchers()) { send(w, { t: 'bye', why }); try { w.close(1000, 'bye'); } catch { /* closed already */ } }
    this.note(kind); this.pub(true); this.sql.exec('DELETE FROM room'); this.ctx.storage.deleteAlarm(); this.R = null;
  }

  // ── the rules (the same as server/rooms.mjs) ──
  readyIds() { return this.seats().filter(p => p.ready).map(p => p.id); }
  go() { const R = this.R; if (!R.warm) return; R.warm = false; R.due.warm = 0; R.last = { ...R.last, warm: false, at: Date.now() + LEAD_MS }; this.all({ t: 'go', at: R.last.at }); }
  goIfReady() { const R = this.R; if (!R.warm || R.wait !== 'auto') return; const here = this.seats().filter(p => !p.awayUntil); if (here.length && here.every(p => p.ready)) this.go(); }
  start() {
    const R = this.R;
    R.review = null; R.state = 'race'; for (const p of this.seats()) { p.done = 0; p.out = false; p.ready = false; p.lobbyReady = false; } R.botDone = []; R.endAt = 0; R.over = false; R.due.clock = 0;
    const grid = makeGrid(R.grid, this.seats(), R.bots);
    // the warm-up begins: no time for the lights yet ('go' brings it). by = when it ends by itself; 0 = only when the host says go
    R.warm = true; R.last = { t: 'start', warm: true, by: R.wait === 'auto' ? Date.now() + WARM_MS : 0, grid, circuit: R.circuit, laps: R.laps, level: R.open ? undefined : R.level, driver: R.host, drive: R.drive, reset: R.reset, contact: R.contact !== 'off', contactMode: R.contact, line: R.line, wait: R.wait };
    R.due.warm = R.last.by; this.all(R.last); this.note('start'); this.pub(); this.rest();
  }
  schedStart() {
    const R = this.R;
    if (!R.sched || R.state !== 'lobby' || !this.seats().length) return;
    R.due.sched = 0;
    prepareMatch(R, this.pings());
    this.all({ t: 'room', ...this.info() });
    this.start();
  }
  settle() {
    const R = this.R; if (R.state !== 'race' || R.over || R.warm) return;
    const open = this.seats().filter(p => !p.done && !p.out);
    if (open.length && !(R.endAt && Date.now() >= R.endAt)) return;
    R.over = true; R.due.clock = 0; this.all({ t: 'over', dnf: open.map(p => p.id) }); this.note('over'); this.rest();
  }
  leave(p) { // out of the room for good
    const R = this.R; if (R.players[p.id] !== p) return;
    const ws = this.socks().get(p.id); delete R.players[p.id]; if (ws) { try { ws.close(1000, 'left'); } catch { /* closed already */ } }
    if (!this.seats().length) return this.end();
    if (R.host === p.id) R.host = this.seats()[0].id;
    this.all({ t: 'room', ...this.info() }); this.note('leave'); this.pub(); this.goIfReady(); this.settle(); // the one who left may have been the last not ready, or the last still racing
  }

  async fetch(req) {
    const q = new URL(req.url).searchParams, fresh = req.headers.get('x-new') === '1';
    if (fresh && this.wake()) return new Response('in use', { status: 409 }); // the code drawn for a new room is taken: the Worker draws another
    const deadline = +req.headers.get('x-sched');
    if (deadline && (deadline <= Date.now() || (this.wake() && (this.R.sched !== deadline || this.R.state !== 'lobby' || this.seats().length >= QM_SIZE)))) return new Response('closed', { status: 409 });
    const pair = new WebSocketPair(), ws = pair[1]; this.ctx.acceptWebSocket(ws);
    if (q.get('watch') === '1' && !fresh) { this.watch(ws, q); return new Response(null, { status: 101, webSocket: pair[0] }); }
    this.join(ws, q, fresh, req.headers.get('x-country'), +req.headers.get('x-sched') || 0);
    if (this.R) { this.save(); this.arm(); }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  join(ws, q, fresh, country, sched = 0) { // sched: the start (ms) of the scheduled race this room is for (open.mjs), when the Worker was asked for one
    if (sched && !this.wake()) fresh = true;
    const bye = (why, c) => { send(ws, { t: 'bye', why }); try { ws.close(c || 1000, c ? why : 'bye'); } catch { /* closed already */ } }; // c: a close code the game can tell apart (open.mjs)
    if (fresh) this.R = { code: q.get('room'), rid: q.get('room') + '-' + Date.now(), country, players: {}, host: 0, next: 1, conns: 0, state: 'lobby', circuit: SLUG.test(q.get('circuit') || '') ? q.get('circuit') : 'monza', laps: 3, bots: 0, level: AI_LEVEL, open: q.get('open') === '1', drive: 'free', reset: true, contact: 'on', wait: 'auto', warm: false, last: null, botDone: [], endAt: 0, over: false, alarm: 0, due: { warm: 0, clock: 0, idle: 0, idleEnd: 0, list: 0 } }; if (fresh) fillRoom(this.R);
    if (fresh && sched) Object.assign(this.R, { sched, open: false, laps: 3, seats: QM_SIZE, spectators: false, due: { ...this.R.due, sched } });
    const R = fresh ? this.R : this.wake();
    if (!R) { // no such room: if the list of open rooms still shows it (a room that ended without saying so), it comes off now
      this.ctx.waitUntil(this.env.BOARD.get(this.env.BOARD.idFromName('board')).openRoom(q.get('room'), null).catch(() => {}));
      return bye(q.get('back') ? 'That room has closed. If Browser GP was just updated, reload the page to get the new version.' : 'There is no room with that code.');
    }
    const team = SLUG.test(q.get('team') || '') ? q.get('team') : 'ferrari';
    // a player whose connection dropped comes back with the seat's number and its key
    const back = +q.get('back') || 0, old = back ? R.players[back] : null;
    if (back && R.kicked.includes(back)) return bye(KICK_WHY, KICK_CODE);
    if (back && !(old && old.key === q.get('key'))) return bye('Your seat in that room is gone.');
    if (!old && R.sched && (sched !== R.sched || sched <= Date.now())) return bye(SCHED_GONE, LATE_CODE);
    if (!old && R.password && q.get('pw') !== R.password) return bye(q.get('pw') ? PW_WRONG : PW_NEED, PW_CODE);
    if (!old && this.seats().length >= Math.min(MAX, R.seats)) return R.sched ? bye(SCHED_FULL, FULL_CODE) : bye('That room is full.');
    if (!old && R.state !== 'lobby') return R.sched ? bye(SCHED_GONE, LATE_CODE) : bye('That room is in the middle of a race. Try again when it ends.');
    const id = old ? old.id : R.next++, me = old || { id, name: named(q.get('name'), id), team, paint: cleanPaint(q.get('paint')), done: 0, out: false, ready: false, lobbyReady: false, best: 0, key: newKey(), conn: 0, awayUntil: 0, left: false, said: 0 };
    const was = old ? this.socks().get(id) : null;
    me.conn = ++R.conns; me.awayUntil = 0; ws.serializeAttachment({ id, conn: me.conn, ping: -1 });
    if (was) { try { was.close(1000, 'replaced'); } catch { /* closed already */ } }
    R.players[id] = me; if (!R.host) R.host = id;
    send(ws, { t: 'hello', id, now: Date.now(), key: me.key, back: !!old, start: old && R.state === 'race' ? R.last : undefined, ...this.info() }); this.all({ t: 'room', ...this.info() }, id); if (!old) this.note(fresh ? 'open' : 'join'); this.pub();
    if (R.sched && this.seats().length === QM_SIZE) this.schedStart();
    if (old && R.warm) { send(ws, { t: 'ready', ids: this.readyIds() }); this.goIfReady(); }
    this.rest();
  }

  webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > 8192) return;
    if ((att(ws) || {}).watch) { // a spectator: pings and goodbye only
      let m; try { m = JSON.parse(data); } catch { return; } const R = this.wake();
      if (m.t === 'ping' && Number.isFinite(m.c) && R) send(ws, { t: 'pong', c: m.c, now: Date.now(), pings: this.pings() });
      else if (m.t === 'leave') { try { ws.close(1000, 'left'); } catch { /* closed already */ } if (R) this.tellWatchers(ws); }
      return;
    }
    const R = this.wake(), a = att(ws), me = R && a && R.players[a.id]; if (!me || me.conn !== a.conn) return; // not a seat's own connection
    let m; try { m = JSON.parse(data); } catch { return; }
    const id = me.id, driver = R.host === id, host = driver && !R.sched;
    if (m.t === 'contact') {
      const verdict = reviewContact(R, id, m);
      if (verdict) { this.all(verdict); this.save(); }
      return;
    }
    // car reports, link-making and pings change nothing that is kept: handled and done
    if (m.t === 'pose') {
      const o = R.state === 'race' && cleanPose(m, id, driver, R.bots); if (!o) return;
      if (!Array.isArray(m.to)) return this.all(o, id);
      const s = JSON.stringify(o), socks = this.socks(); for (const to of m.to.slice(0, MAX)) { const w = to !== id && socks.get(to); if (w) send(w, s); } this.toWatchers(s);
      return;
    }
    if (m.t === 'bots') {
      if (!driver || R.state !== 'race' || !Array.isArray(m.l) || m.l.length > 10 || !m.l.every(e => Array.isArray(e) && Number.isInteger(e[0]) && e[0] > 100 && e[0] <= 100 + R.bots && Array.isArray(e[1]) && e[1].length <= 16 && e[1].every(Number.isFinite))) return;
      if (!Array.isArray(m.to)) return this.all({ t: 'bots', id, l: m.l }, id);
      const s = JSON.stringify({ t: 'bots', id, l: m.l }), socks = this.socks(); for (const to of m.to.slice(0, MAX)) { const w = to !== id && socks.get(to); if (w) send(w, s); } this.toWatchers(s);
      return;
    }
    if (m.t === 'sig') { const w = m.to !== id && this.socks().get(m.to); if (w && m.d && typeof m.d === 'object') send(w, { t: 'sig', from: id, d: m.d }); return; }
    if (m.t === 'ping') { // answered with the server's clock and everyone's ping (each player reports their own; it is kept on the connection)
      if (!Number.isFinite(m.c)) return; if (Number.isFinite(m.ms)) ws.serializeAttachment({ ...a, ping: Math.max(-1, Math.min(9999, Math.round(m.ms))) });
      return send(ws, { t: 'pong', c: m.c, now: Date.now(), pings: this.pings() });
    }
    if (m.t === 'raceNow' && this.seats().length === 1) this.schedStart();
    if (!QUIET.has(m.t)) this.rest();
    if (m.t === 'team' && R.state === 'lobby' && SLUG.test(m.team || '')) { me.team = m.team; me.paint = cleanPaint(m.paint); this.all({ t: 'room', ...this.info() }); this.pub(); }
    else if (m.t === 'name' && R.state === 'lobby' && typeof m.name === 'string' && m.name.length <= 64) { me.name = named(m.name, id); this.all({ t: 'room', ...this.info() }); this.pub(); }
    else if (m.t === 'setup' && host && R.state === 'lobby') {
      const was = { circuit: R.circuit, laps: R.laps };
      if (SLUG.test(m.circuit || '')) R.circuit = m.circuit; if (Number.isInteger(m.laps) && m.laps >= 1 && m.laps <= LAP_MAX) R.laps = m.laps;
      if (typeof m.open === 'boolean' && m.open !== R.open) { R.open = m.open; R.bots = 0; } if (!R.open && BOTS.includes(m.bots)) R.bots = m.bots; if (AI_LEVELS.includes(m.level)) R.level = m.level;
      if (DRIVES.includes(m.drive)) R.drive = m.drive; if (typeof m.reset === 'boolean') R.reset = m.reset; if (WAITS.includes(m.wait)) R.wait = m.wait; setupMore(R, m);
      for (const p of this.seats()) { if (R.circuit !== was.circuit) p.best = 0; if (R.circuit !== was.circuit || R.laps !== was.laps) p.lobbyReady = false; } // a new circuit forgets everyone's best lap; a new circuit or race length asks everyone to say ready again
      this.all({ t: 'room', ...this.info() }); this.note('setup'); this.pub();
    }
    else if ((m.t === 'start' && host && R.state === 'lobby') || (m.t === 'restart' && host && R.state === 'race')) this.start(); // restart: the same race again from the grid, for everyone
    else if (m.t === 'ready' && R.state === 'race') { me.ready = true; this.all({ t: 'ready', ids: this.readyIds() }); this.goIfReady(); }
    else if (m.t === 'ready' && R.state === 'lobby' && typeof m.on === 'boolean') { this.rest(); if (me.lobbyReady !== m.on) { me.lobbyReady = m.on; this.all({ t: 'room', ...this.info() }); } } // ready in the lobby: starts nothing
    else if (m.t === 'best' && R.state === 'lobby') { const ms = cleanBest(R, m); if (ms && me.best !== ms) { me.best = ms; this.all({ t: 'room', ...this.info() }); } }
    else if (m.t === 'kick' && host && Number.isInteger(m.id) && m.id !== id && R.players[m.id]) { // the host removes a player: the seat is free at once and cannot be taken back
      const t = R.players[m.id], w = this.socks().get(t.id); R.kicked.push(t.id); t.left = true;
      if (w) { send(w, { t: 'kicked' }); send(w, { t: 'bye', why: KICK_WHY }); try { w.close(KICK_CODE, KICK_WHY); } catch { /* closed already */ } }
      this.leave(t);
    }
    else if (m.t === 'host' && host && (R.state === 'lobby' || !R.bots) && Number.isInteger(m.id) && m.id !== id && R.players[m.id] && !R.players[m.id].awayUntil) { R.host = m.id; this.all({ t: 'room', ...this.info() }); this.pub(); } // the host hands the room to another player (not during a race with AI cars: the host's browser drives them)
    else if (m.t === 'go' && host && R.warm) this.go();
    else if (m.t === 'finish' && Number.isInteger(m.b)) { if (driver && R.state === 'race' && !R.warm && !R.over && m.b > 100 && m.b <= 100 + R.bots && !R.botDone.includes(m.b) && m.time > 0 && m.time < 36000) { R.botDone.push(m.b); this.all({ t: 'finish', id: m.b, time: adjusted(R, m.b, m.time) }, id); } }
    else if (m.t === 'finish' && R.state === 'race' && !R.warm && !R.over && !me.done && !me.out && m.time > 0 && m.time < 36000) {
      me.done = adjusted(R, id, m.time); this.all({ t: 'finish', id, time: me.done });
      if (!R.endAt && this.seats().some(p => !p.done && !p.out)) { R.endAt = Date.now() + CLOCK; this.all({ t: 'clock', at: R.endAt }); R.due.clock = R.endAt + 30; }
      this.settle();
    }
    else if (m.t === 'retire' && R.state === 'race' && !R.warm && !R.over && !me.done && !me.out) { me.out = true; this.all({ t: 'retire', id }); this.settle(); }
    else if (m.t === 'chat') { // a ready-made message or a typed one, in any room. One every CHAT_GAP ms at most
      const now = Date.now(); if (now - (me.said || 0) < CHAT_GAP) return; let out = null;
      if (Number.isInteger(m.q) && m.q >= 0 && m.q < QUICK.length) out = { t: 'chat', id, q: m.q };
      else if (typeof m.text === 'string' && m.text.length <= 600) { const text = cleanChat(m.text); if (text) out = { t: 'chat', id, text }; }
      if (out) { me.said = now; this.all(out); }
    }
    else if (m.t === 'leave') { me.left = true; this.leave(me); }
    else if (m.t === 'lobby' && host && R.state === 'race') { R.state = 'lobby'; R.warm = false; R.due.warm = R.due.clock = 0; this.all({ t: 'room', ...this.info() }); this.note('lobby'); this.pub(); this.rest(); }
    if (this.R) { this.save(); this.arm(); }
  }

  // a connection has gone: the seat is free at once if the player said goodbye, else it is kept for a while
  lost(ws) {
    if ((att(ws) || {}).watch) { if (this.wake()) this.tellWatchers(ws); return; } // a spectator has gone
    const R = this.wake(), a = att(ws), me = R && a && R.players[a.id]; if (!me || me.conn !== a.conn) return; // an older connection of a seat that is already back on a new one
    if (me.left || (R.sched && R.state === 'lobby')) this.leave(me);
    else if (!me.awayUntil || me.awayUntil > Date.now() + GRACE) me.awayUntil = Date.now() + GRACE;
    if (this.R) { this.goIfReady(); this.save(); this.arm(); } // a warm-up does not wait for a dropped connection
  }
  // the other side has closed: answer it, so that its close is finished at once (a browser waits for the answer before it tries again)
  webSocketClose(ws) { try { ws.close(1000, 'closed'); } catch { /* answered already */ } this.lost(ws); }
  webSocketError(ws) { this.lost(ws); }

  async alarm() {
    const R = this.wake(); if (!R) return;
    try {
      const now = Date.now() + 25; R.alarm = 0;
      if (R.due.sched && R.due.sched <= now) { R.due.sched = 0; this.schedStart(); if (!this.R) return; }
      if (R.due.warm && R.due.warm <= now) { R.due.warm = 0; this.go(); }
      if (R.due.clock && R.due.clock <= now) { R.due.clock = 0; this.settle(); }
      for (const p of this.seats()) if (this.R && p.awayUntil && p.awayUntil <= now) this.leave(p);
      if (!this.R) return;
      if (R.due.idleEnd && R.due.idleEnd <= now) { // nobody answered: the room is closed
        const socks = this.socks(); for (const ws of socks.values()) { send(ws, { t: 'bye', why: IDLE_BYE }); try { ws.close(1000, 'idle'); } catch { /* closed already */ } }
        R.players = {}; return this.end('close', IDLE_BYE);
      }
      if (R.due.idle && R.due.idle <= now) { R.due.idle = 0; R.due.idleEnd = Date.now() + IDLE_WARN; this.all({ t: 'idle', secs: Math.round(IDLE_WARN / 1000) }); }
      if (R.due.list && R.due.list <= now) this.pub();
    } catch (e) { console.error('room alarm', e); }
    finally { if (this.R) { this.save(); this.arm(); } }
  }
}
