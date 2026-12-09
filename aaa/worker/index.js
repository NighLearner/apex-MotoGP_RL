// The game on Cloudflare: the built files (dist/) and the two things the game's own server does when it runs on a
// computer (vite.config.js): handles and the lap leaderboard at /api (the same calls as server/board.mjs) and
// multiplayer rooms at /mp (the same messages as server/rooms.mjs). Read those two files for what each call means.
// Board = one Durable Object holding every handle and lap in its own small database.
// Room  = one Durable Object per four-letter room code, alive while anyone is in the room.
// Stats = anonymous play counts and the private admin page (worker/stats.js).
import { DurableObject } from 'cloudflare:workers';
import { makeGoogleCheck } from '../server/google.mjs';
import { addRecord } from '../server/record.mjs';
import { dayNow, trackOf, endsAt, weekFrom, standings } from '../server/daily.mjs';
import { Stats, intake, admin, statsOf, FULL, full } from './stats.js';
import { BUILD } from './build.js';
import { QUICK, CHAT_GAP, AI_LEVELS, AI_LEVEL, DRIVES, WAITS, WARM_MS, LEAD_MS, LIST_FOR, IDLE_WARN, IDLE_BYE, QUIET, idleFor, cleanChat, listRow, listOrder, cleanPaint, cleanPaints } from '../server/open.mjs';
export { Stats };

const HANDLE = /^[A-Za-z0-9_]{3,16}$/, SLUG = /^[a-z0-9-]{2,24}$/, TOP = 50, MAX_KEYS = 5, WRITES_A_MINUTE = 30;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', MAX = 8, LAP_MAX = 60, BOTS = [0, 3, 5, 10], CLOCK = 45000, GRACE = 20000; // CLOCK = ms the others have once the first player has finished; GRACE = ms a player whose connection dropped keeps the seat
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const hash = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s))));
const newKey = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const newCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = crypto.getRandomValues(new Uint8Array(10)); let s = ''; for (let i = 0; i < 10; i++) s += A[b[i] % A.length] + (i === 4 ? '-' : ''); return s; };
const roomCode = () => { const b = crypto.getRandomValues(new Uint8Array(4)); let c = ''; for (let i = 0; i < 4; i++) c += LETTERS[b[i] % LETTERS.length]; return c; };
// a player's saved settings: up to 16 short names, each a number, yes/no or a short word; anything else is refused
const cleanPrefs = p => { if (!p || typeof p !== 'object' || Array.isArray(p)) return null; const k = Object.keys(p); if (k.length > 16) return null; const out = {};
  for (const n of k) { const v = p[n]; if (n === 'paint') { if (cleanPaints(v) === null) return null; out[n] = v; continue; } if (!/^[A-Za-z]{1,16}$/.test(n) || !(typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 16))) return null; out[n] = v; } return out; };
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.recent = new Map();
    this.sql.exec('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, handle TEXT NOT NULL, keys TEXT NOT NULL, code TEXT, google TEXT, at TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS users_google ON users (google)');
    try { this.sql.exec('ALTER TABLE users ADD COLUMN prefs TEXT'); } catch { /* the column is there already */ }
    try { this.sql.exec('ALTER TABLE users ADD COLUMN record TEXT'); } catch { /* the column is there already */ }
    this.sql.exec('CREATE TABLE IF NOT EXISTS laps (circuit TEXT NOT NULL, id TEXT NOT NULL, handle TEXT NOT NULL, team TEXT NOT NULL, time REAL NOT NULL, at TEXT NOT NULL, PRIMARY KEY (circuit, id))');
    this.sql.exec('CREATE INDEX IF NOT EXISTS laps_time ON laps (circuit, time)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS open_rooms (code TEXT PRIMARY KEY, at INTEGER NOT NULL, row TEXT NOT NULL)'); // the list of open rooms: each room tells it of every change and every 25 s (Room.pub)
    try { this.sql.exec('ALTER TABLE laps ADD COLUMN seed INTEGER'); } catch { /* the column is there already */ } // 1 = a made-up driver's lap (seedLaps)
    // today's track (server/daily.mjs): a driver's best lap of each day
    this.sql.exec('CREATE TABLE IF NOT EXISTS daily (day INTEGER NOT NULL, id TEXT NOT NULL, handle TEXT NOT NULL, team TEXT NOT NULL, time REAL NOT NULL, at TEXT NOT NULL, PRIMARY KEY (day, id))');
    this.sql.exec('CREATE INDEX IF NOT EXISTS daily_time ON daily (day, time)');
    const id = env.GOOGLE_CLIENT_ID || '', keysUrl = env.GOOGLE_KEYS_URL; // GOOGLE_KEYS_URL: tests only, a stand-in for Google's keys
    this.google = id ? { clientId: id, check: makeGoogleCheck(id, keysUrl ? async () => (await (await fetch(keysUrl)).json()).keys : undefined) } : null;
  }
  user(id) { const r = this.sql.exec('SELECT * FROM users WHERE id = ?', id).toArray()[0]; return r ? { ...r, keys: JSON.parse(r.keys) } : null; }
  // a new key for a user: what the browser holds from now on to prove the handle is its own
  async key(u) { const key = newKey(), keys = [...u.keys, await hash(key)].slice(-MAX_KEYS); this.sql.exec('UPDATE users SET keys = ? WHERE id = ?', JSON.stringify(keys), u.id); return key; }
  // for the admin page: how many handles and leaderboard laps there are
  counts() {
    // real players' laps only; made_up = the laps of made-up drivers (seedLaps), counted apart so the admin page never takes them for players
    return { ...this.sql.exec('SELECT COUNT(*) handles, COUNT(google) google FROM users').one(), laps: this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed IS NULL').one().n, made_up: this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed = 1').one().n,
      circuits: this.sql.exec('SELECT circuit k, COUNT(*) n, MIN(time) best FROM laps WHERE seed IS NULL GROUP BY circuit ORDER BY n DESC').toArray() };
  }
  // the owner's correction of one lap by hand (only the admin page's key reaches this: worker/stats.js)
  setLap(circuit, id, time) { this.sql.exec('UPDATE laps SET time = ? WHERE circuit = ? AND id = ?', time, circuit, id); return { laps: this.sql.exec('SELECT circuit, handle, time FROM laps WHERE circuit = ? AND id = ?', circuit, id).toArray() }; }
  // Made-up drivers that fill out the boards (tools/board/seed.mjs; only the admin page's key reaches these: worker/stats.js).
  // rows = [{ circuit, handle, team, time, at }]. A made-up lap never replaces a lap that is there and never takes a real
  // player's handle, and every one is marked (seed = 1), so unseed() takes them all out again. Today's track is not touched.
  seedLaps(rows) {
    const n = () => this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed = 1').one().n, before = n();
    for (const r of rows) {
      const handle = String(r.handle || ''), id = handle.toLowerCase(), c = String(r.circuit || ''), team = String(r.team || ''), time = Math.round(+r.time * 1000) / 1000;
      if (!HANDLE.test(handle) || !SLUG.test(c) || (team && !SLUG.test(team)) || !(time > 20 && time < 3600) || isNaN(Date.parse(r.at)) || this.user(id)) continue;
      this.sql.exec('INSERT OR IGNORE INTO laps (circuit, id, handle, team, time, at, seed) VALUES (?, ?, ?, ?, ?, ?, 1)', c, id, handle, team, time, new Date(r.at).toISOString());
    }
    return { added: n() - before, made_up: n() };
  }
  unseed() { const n = this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed = 1').one().n; this.sql.exec('DELETE FROM laps WHERE seed = 1'); return { removed: n }; }
  madeUp(id) { return this.sql.exec('SELECT 1 FROM laps WHERE id = ? AND seed = 1 LIMIT 1', id).toArray().length > 0; } // is that handle a made-up driver's?
  tooMany(ip) { const now = Date.now(), list = (this.recent.get(ip) || []).filter(t => now - t < 60000); list.push(now); this.recent.set(ip, list); if (this.recent.size > 5000) this.recent.clear(); return list.length > WRITES_A_MINUTE; }

  // an open room says how it stands now (row), or that it is no longer open or has no players (row = null)
  openRoom(code, row) {
    if (row) this.sql.exec('INSERT INTO open_rooms (code, at, row) VALUES (?, ?, ?) ON CONFLICT (code) DO UPDATE SET at = excluded.at, row = excluded.row', code, Date.now(), JSON.stringify(row));
    else this.sql.exec('DELETE FROM open_rooms WHERE code = ?', code);
  }
  async fetch(req) {
    const url = new URL(req.url), path = url.pathname.replace(/^\/api/, ''), ip = req.headers.get('cf-connecting-ip') || '';
    try {
      if (req.method === 'GET' && path === '/rooms') { // the open rooms; one that has not reported for LIST_FOR ms is gone (a room that ended without saying so)
        this.sql.exec('DELETE FROM open_rooms WHERE at < ?', Date.now() - LIST_FOR);
        return json(200, { rooms: listOrder(this.sql.exec('SELECT row FROM open_rooms').toArray().map(r => JSON.parse(r.row))) });
      }
      if (req.method === 'GET' && path === '/board') {
        const c = url.searchParams.get('circuit') || ''; if (!SLUG.test(c)) return json(400, { error: 'Unknown circuit' });
        const out = { laps: this.sql.exec('SELECT handle, team, time, at FROM laps WHERE circuit = ? ORDER BY time LIMIT ?', c, TOP).toArray(), of: this.sql.exec('SELECT COUNT(*) AS n FROM laps WHERE circuit = ?', c).one().n };
        const h = String(url.searchParams.get('handle') || '').toLowerCase(), mine = h && HANDLE.test(h) ? this.sql.exec('SELECT handle, team, time, at FROM laps WHERE circuit = ? AND id = ?', c, h).toArray()[0] : null;
        if (mine) { // that handle's own lap, wherever it stands, and the lap one place better (the same answer as server/board.mjs)
          out.me = { place: this.sql.exec('SELECT COUNT(*) AS n FROM laps WHERE circuit = ? AND time < ?', c, mine.time).one().n + 1, ...mine };
          const ahead = this.sql.exec('SELECT handle, time FROM laps WHERE circuit = ? AND time < ? ORDER BY time DESC LIMIT 1', c, mine.time).toArray()[0]; if (ahead) out.ahead = ahead;
        }
        return json(200, out);
      }
      if (req.method === 'GET' && path === '/boards') {
        const boards = {}; for (const r of this.sql.exec('SELECT circuit, COUNT(*) AS n, MIN(time) AS best, handle AS who FROM laps GROUP BY circuit').toArray()) boards[r.circuit] = { of: r.n, best: r.best, by: r.who }; // with MIN(), SQLite takes the other columns from the row that holds the minimum
        return json(200, { boards });
      }
      if (req.method === 'GET' && path === '/daily') { // today's track and its board (the same answer as server/board.mjs)
        const day = dayNow(), out = { day, circuit: trackOf(day), ends: endsAt(day), now: Date.now(), laps: this.sql.exec('SELECT handle, team, time, at FROM daily WHERE day = ? ORDER BY time LIMIT ?', day, TOP).toArray(), of: this.sql.exec('SELECT COUNT(*) AS n FROM daily WHERE day = ?', day).one().n };
        const h = String(url.searchParams.get('handle') || '').toLowerCase(), mine = h && HANDLE.test(h) ? this.sql.exec('SELECT handle, team, time, at FROM daily WHERE day = ? AND id = ?', day, h).toArray()[0] : null;
        if (mine) {
          out.me = { place: this.sql.exec('SELECT COUNT(*) AS n FROM daily WHERE day = ? AND time < ?', day, mine.time).one().n + 1, ...mine };
          const ahead = this.sql.exec('SELECT handle, time FROM daily WHERE day = ? AND time < ? ORDER BY time DESC LIMIT 1', day, mine.time).toArray()[0]; if (ahead) out.ahead = ahead;
        }
        return json(200, out);
      }
      if (req.method === 'GET' && path === '/standings') { // this week's points, Monday to today
        const day = dayNow(), from = weekFrom(day), all = standings(this.sql.exec('SELECT day, id, handle, time FROM daily WHERE day >= ? AND day <= ?', from, day).toArray());
        const out = { from, day, rows: all.slice(0, TOP), of: all.length }, h = String(url.searchParams.get('handle') || '').toLowerCase(), k = h ? all.findIndex(r => r.handle.toLowerCase() === h) : -1;
        if (k >= 0) out.me = { place: k + 1, ...all[k] };
        return json(200, out);
      }
      if (req.method === 'GET' && path === '/config') return json(200, { google: this.google ? this.google.clientId : '' });
      if (req.method !== 'POST') return json(404, { error: 'Not found' });
      if (this.tooMany(ip)) return json(429, { error: 'Too many tries. Wait a minute.' });
      const text = await req.text(); if (text.length > 4000) return json(400, { error: 'That request could not be read.' }); // a Google sign-in note is about 1,200 characters
      const b = JSON.parse(text || '{}'), now = new Date().toISOString();
      if (path === '/google') {
        if (!this.google) return json(404, { error: 'Google sign-in is not set up.' });
        let gid; try { gid = await hash('google:' + await this.google.check(b.credential)); } catch { return json(403, { error: 'Google did not confirm that sign-in. Try again.' }); }
        const row = this.sql.exec('SELECT id FROM users WHERE google = ?', gid).toArray()[0], mine = row ? this.user(row.id) : null;
        const want = String(b.handle || '').trim(), had = this.user(want.toLowerCase());
        if (b.key) { // signed in with a handle already: tie it to this Google account
          if (!had || typeof b.key !== 'string' || !had.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
          if (mine && mine.id !== had.id) return json(409, { error: 'That Google account already has the handle ' + mine.handle + '.' });
          this.sql.exec('UPDATE users SET google = ? WHERE id = ?', gid, had.id); return json(200, { handle: had.handle, key: b.key, linked: true });
        }
        if (mine) return json(200, { handle: mine.handle, key: await this.key(mine), linked: true });
        if (!want) return json(200, { needHandle: true });
        if (!HANDLE.test(want)) return json(400, { error: 'A handle is 3 to 16 letters, digits or underscores.' });
        if (had || this.madeUp(want.toLowerCase())) return json(409, { error: 'That handle is taken.' });
        const key = newKey(); this.sql.exec('INSERT INTO users (id, handle, keys, code, google, at) VALUES (?, ?, ?, NULL, ?, ?)', want.toLowerCase(), want, JSON.stringify([await hash(key)]), gid, now);
        return json(200, { handle: want, key, linked: true });
      }
      const name = String(b.handle || '').trim(), id = name.toLowerCase();
      if (!HANDLE.test(name)) return json(400, { error: 'A handle is 3 to 16 letters, digits or underscores.' });
      const u = this.user(id);
      if (path === '/claim') {
        if (u || this.madeUp(id)) return json(409, { error: 'That handle is taken.' });
        const key = newKey(), c = newCode(); this.sql.exec('INSERT INTO users (id, handle, keys, code, google, at) VALUES (?, ?, ?, ?, NULL, ?)', id, name, JSON.stringify([await hash(key)]), await hash(c), now);
        return json(200, { handle: name, key, code: c });
      }
      if (path === '/login') {
        if (!u || !u.code || u.code !== await hash(String(b.code || '').trim().toUpperCase())) return json(403, { error: 'That handle and code do not match.' });
        return json(200, { handle: u.handle, key: await this.key(u), linked: !!u.google });
      }
      if (path === '/prefs') { // the player's control settings, kept with the handle so they follow it to another device; no `prefs` = read them
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        if (b.prefs === undefined || b.prefs === null) return json(200, { prefs: u.prefs ? JSON.parse(u.prefs) : null });
        const p = cleanPrefs(b.prefs); if (!p) return json(400, { error: 'Those settings could not be read.' });
        this.sql.exec('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify(p), id); return json(200, { prefs: p });
      }
      if (path === '/record') { // the player's record, kept with the handle; `add` = what this browser has counted since it last reported
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        const record = addRecord(u.record ? JSON.parse(u.record) : null, b.add); if (b.add) this.sql.exec('UPDATE users SET record = ? WHERE id = ?', JSON.stringify(record), id);
        const laps = this.sql.exec('SELECT l.circuit, l.time, (SELECT COUNT(*) FROM laps x WHERE x.circuit = l.circuit AND x.time < l.time) + 1 AS place, (SELECT COUNT(*) FROM laps x WHERE x.circuit = l.circuit) AS "of" FROM laps l WHERE l.id = ?', id).toArray();
        return json(200, { record, since: u.at, laps });
      }
      if (path === '/daily/lap') { // a lap on today's track: the player's best of the day
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        const day = dayNow(), c = trackOf(day), team = String(b.team || ''), time = Math.round(+b.time * 1000) / 1000;
        if (String(b.circuit || '') !== c) return json(409, { error: 'Today\'s track has changed.', day, circuit: c });
        if ((team && !SLUG.test(team)) || !(time > 20 && time < 3600)) return json(400, { error: 'That lap could not be read.' });
        const had = this.sql.exec('SELECT time FROM daily WHERE day = ? AND id = ?', day, id).toArray()[0];
        if (!had || time < had.time) this.sql.exec('INSERT OR REPLACE INTO daily (day, id, handle, team, time, at) VALUES (?, ?, ?, ?, ?, ?)', day, id, u.handle, team, time, now);
        const best = had && had.time <= time ? had.time : time;
        return json(200, { place: this.sql.exec('SELECT COUNT(*) AS n FROM daily WHERE day = ? AND time < ?', day, best).one().n + 1, of: this.sql.exec('SELECT COUNT(*) AS n FROM daily WHERE day = ?', day).one().n, best, day, circuit: c });
      }
      if (path === '/lap') {
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        const c = String(b.circuit || ''), team = String(b.team || ''), time = Math.round(+b.time * 1000) / 1000;
        if (!SLUG.test(c) || (team && !SLUG.test(team)) || !(time > 20 && time < 3600)) return json(400, { error: 'That lap could not be read.' });
        const had = this.sql.exec('SELECT time FROM laps WHERE circuit = ? AND id = ?', c, id).toArray()[0];
        if (!had || time < had.time) this.sql.exec('INSERT OR REPLACE INTO laps (circuit, id, handle, team, time, at) VALUES (?, ?, ?, ?, ?, ?)', c, id, u.handle, team, time, now);
        const best = had && had.time <= time ? had.time : time;
        return json(200, { place: this.sql.exec('SELECT COUNT(*) AS n FROM laps WHERE circuit = ? AND time < ?', c, best).one().n + 1, of: this.sql.exec('SELECT COUNT(*) AS n FROM laps WHERE circuit = ?', c).one().n, best });
      }
      return json(404, { error: 'Not found' });
    } catch (e) { if (FULL.test(String(e && e.message))) return full(); return json(400, { error: 'That request could not be read.' }); }
  }
}

const clean = s => String(s || '').replace(/[^A-Za-z0-9_ ]/g, '').trim().slice(0, 16) || 'Player';
const named = (s, id) => { const n = clean(s); return n === 'Player' ? 'Player ' + id : n; }; // no name of their own: told apart by their number in the room
const send = (ws, m) => { try { ws.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch { /* that player has gone */ } };

export class Room extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.R = null; }
  async fetch(req) {
    const q = new URL(req.url).searchParams, fresh = req.headers.get('x-new') === '1';
    if (fresh && this.R) return new Response('in use', { status: 409 }); // the code drawn for a new room is taken: the Worker draws another
    const pair = new WebSocketPair(), ws = pair[1]; ws.accept(); this.join(ws, q, fresh, req.headers.get('x-country'));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  join(ws, q, fresh, country) {
    const bye = why => { send(ws, { t: 'bye', why }); try { ws.close(1000, 'bye'); } catch { /* closed already */ } };
    if (fresh) this.R = { code: q.get('room'), rid: q.get('room') + '-' + Date.now(), country, players: new Map(), host: 0, next: 1, state: 'lobby', circuit: SLUG.test(q.get('circuit') || '') ? q.get('circuit') : 'monza', laps: 3, bots: 0, level: AI_LEVEL, open: q.get('open') === '1', drive: 'free', reset: true, contact: true, wait: 'auto', warm: false, warmer: null, beat: null, botDone: new Set(), endAt: 0, over: false, timer: null };
    const R = this.R; if (!R) return bye(q.get('back') ? 'That room has closed. If Browser GP was just updated, reload the page to get the new version.' : 'There is no room with that code.'); // a seat number: a player coming back after a drop, as every player does when a new version of this server ends the rooms
    const hostOf = () => R.players.get(R.host) || {};
    // the list of open rooms (kept by the Board object): told of every change, and every 25 s for as long as the room is open
    const pub = () => {
      const on = R.open && R.players.size > 0 && this.R === R, board = this.env.BOARD.get(this.env.BOARD.idFromName('board'));
      this.ctx.waitUntil(board.openRoom(R.code, on ? listRow(R.code, R, [...R.players.values()], hostOf().name || 'Player') : null).catch(() => {}));
      if (on && !R.beat) R.beat = setInterval(pub, 25000); else if (!on && R.beat) { clearInterval(R.beat); R.beat = null; }
    };
    const info = () => ({ room: R.code, host: R.host, state: R.state, circuit: R.circuit, laps: R.laps, bots: R.bots, level: R.level, open: R.open, drive: R.drive, reset: R.reset, contact: R.contact, wait: R.wait, players: [...R.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, paint: p.paint || '' })) });
    // the admin page's list of rooms (worker/stats.js): only counts, never names
    const note = kind => this.ctx.waitUntil(statsOf(this.env).room(kind, { rid: R.rid, code: R.code, country: R.country, state: R.state, circuit: R.circuit, laps: R.laps, bots: R.bots, players: R.players.size }).catch(() => {}));
    const all = (m, but) => { const s = JSON.stringify(m); for (const p of R.players.values()) if (p.id !== but) send(p.ws, s); };
    // The warm-up before a race (the same rules as server/rooms.mjs). go: it ends, and the lights go out LEAD_MS from now.
    const readyIds = () => [...R.players.values()].filter(p => p.ready).map(p => p.id);
    const go = () => { if (!R.warm) return; R.warm = false; clearTimeout(R.warmer); R.last = { ...R.last, warm: false, at: Date.now() + LEAD_MS }; all({ t: 'go', at: R.last.at }); };
    // with wait 'auto' it ends as soon as every player still connected is ready: a dropped connection is not waited for
    const goIfReady = () => { if (!R.warm || R.wait !== 'auto') return; const here = [...R.players.values()].filter(p => !p.away); if (here.length && here.every(p => p.ready)) go(); };
    const team = SLUG.test(q.get('team') || '') ? q.get('team') : 'ferrari';
    // a player whose connection dropped comes back with the seat's number and its key (the same rules as server/rooms.mjs)
    const back = +q.get('back') || 0, old = back ? R.players.get(back) : null;
    if (back && !(old && old.key === q.get('key'))) return bye('Your seat in that room is gone.');
    if (!old && R.players.size >= MAX) return bye('That room is full.');
    if (!old && R.state !== 'lobby') return bye('That room is in the middle of a race. Try again when it ends.');
    const id = old ? old.id : R.next++, me = old || { id, ws, name: named(q.get('name'), id), team, paint: cleanPaint(q.get('paint')), done: 0, out: false, ready: false, ping: -1, key: newKey().slice(0, 24), away: null, left: false };
    if (old) { clearTimeout(me.away); me.away = null; const was = me.ws; me.ws = ws; try { was.close(1000, 'replaced'); } catch { /* closed already */ } }
    // How a race ends (the same rules as server/rooms.mjs): once the first player has finished, the rest have CLOCK ms; a
    // player may retire; the race is over when nobody is still racing or the clock has run out, and 'over' names those who did not finish.
    const settle = () => {
      if (R.state !== 'race' || R.over || R.warm) return;
      const open = [...R.players.values()].filter(p => !p.done && !p.out);
      if (open.length && !(R.endAt && Date.now() >= R.endAt)) return;
      R.over = true; clearTimeout(R.timer); all({ t: 'over', dnf: open.map(p => p.id) }); note('over'); queueMicrotask(rest);
    };
    R.players.set(id, me); if (!R.host) R.host = id;
    send(ws, { t: 'hello', id, now: Date.now(), key: me.key, back: !!old, start: old && R.state === 'race' ? R.last : undefined, ...info() }); all({ t: 'room', ...info() }, id); if (!old) note(fresh ? 'open' : 'join'); pub();
    if (old && R.warm) { send(ws, { t: 'ready', ids: readyIds() }); goIfReady(); }

    // The idle clock (server/open.mjs): started again by anything a player does, and by the room changing state.
    const rest = () => {
      clearTimeout(R.idle); clearTimeout(R.idleEnd); R.idle = R.idleEnd = null; if (this.R !== R) return;
      R.idle = setTimeout(() => {
        all({ t: 'idle', secs: Math.round(IDLE_WARN / 1000) });
        R.idleEnd = setTimeout(() => {
          for (const p of [...R.players.values()]) { p.left = true; clearTimeout(p.away); send(p.ws, { t: 'bye', why: IDLE_BYE }); try { p.ws.close(1000, 'idle'); } catch { /* closed already */ } }
          R.players.clear(); clearTimeout(R.timer); clearTimeout(R.warmer); if (this.R === R) this.R = null; note('close'); pub();
        }, IDLE_WARN);
      }, idleFor(R));
    };
    rest();
    ws.addEventListener('message', e => {
      if (typeof e.data !== 'string' || e.data.length > 8192) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!QUIET.has(m.t)) queueMicrotask(rest);
      const host = R.host === id;
      if (m.t === 'pose') {
        if (R.state !== 'race' || !Array.isArray(m.p) || m.p.length > 16 || !m.p.every(Number.isFinite)) return;
        if (!Array.isArray(m.to)) return all({ t: 'pose', id, p: m.p }, id);
        const s = JSON.stringify({ t: 'pose', id, p: m.p }); for (const to of m.to.slice(0, MAX)) { const p = R.players.get(to); if (p && p.id !== id) send(p.ws, s); }
      }
      else if (m.t === 'sig') { const p = R.players.get(m.to); if (p && p.id !== id && m.d && typeof m.d === 'object') send(p.ws, { t: 'sig', from: id, d: m.d }); }
      else if (m.t === 'ping') {
        if (!Number.isFinite(m.c)) return; if (Number.isFinite(m.ms)) me.ping = Math.max(-1, Math.min(9999, Math.round(m.ms)));
        send(ws, { t: 'pong', c: m.c, now: Date.now(), pings: [...R.players.values()].map(p => [p.id, p.ping]) });
      }
      else if (m.t === 'team' && R.state === 'lobby' && SLUG.test(m.team || '')) { me.team = m.team; me.paint = cleanPaint(m.paint); all({ t: 'room', ...info() }); pub(); }
      else if (m.t === 'name' && R.state === 'lobby' && typeof m.name === 'string' && m.name.length <= 64) { me.name = named(m.name, id); all({ t: 'room', ...info() }); pub(); }
      else if (m.t === 'setup' && host && R.state === 'lobby') { if (SLUG.test(m.circuit || '')) R.circuit = m.circuit; if (Number.isInteger(m.laps) && m.laps >= 1 && m.laps <= LAP_MAX) R.laps = m.laps; if (typeof m.open === 'boolean' && m.open !== R.open) { R.open = m.open; R.bots = 0; } if (!R.open && BOTS.includes(m.bots)) R.bots = m.bots; if (AI_LEVELS.includes(m.level)) R.level = m.level; if (DRIVES.includes(m.drive)) R.drive = m.drive; if (typeof m.reset === 'boolean') R.reset = m.reset; if (typeof m.contact === 'boolean') R.contact = m.contact; if (WAITS.includes(m.wait)) R.wait = m.wait; all({ t: 'room', ...info() }); note('setup'); pub(); }
      else if ((m.t === 'start' && host && R.state === 'lobby') || (m.t === 'restart' && host && R.state === 'race')) { // restart: the same race again from the grid, for everyone
        R.state = 'race'; for (const p of R.players.values()) { p.done = 0; p.out = false; p.ready = false; } R.botDone.clear(); R.endAt = 0; R.over = false; clearTimeout(R.timer); clearTimeout(R.warmer);
        const grid = [...R.players.keys()]; for (let k = 1; k <= R.bots; k++) grid.push(100 + k); for (let i = grid.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [grid[i], grid[j]] = [grid[j], grid[i]]; }
        // the warm-up begins: no time for the lights yet ('go' brings it). by = when it ends by itself; 0 = only when the host says go
        R.warm = true; R.last = { t: 'start', warm: true, by: R.wait === 'auto' ? Date.now() + WARM_MS : 0, grid, circuit: R.circuit, laps: R.laps, level: R.open ? undefined : R.level, driver: R.host, drive: R.drive, reset: R.reset, contact: R.contact, wait: R.wait }; all(R.last); note('start'); pub();
        if (R.wait === 'auto') R.warmer = setTimeout(go, WARM_MS);
      }
      else if (m.t === 'ready' && R.state === 'race') { me.ready = true; all({ t: 'ready', ids: readyIds() }); goIfReady(); }
      else if (m.t === 'go' && host && R.warm) go();
      else if (m.t === 'finish' && Number.isInteger(m.b)) { if (host && R.state === 'race' && !R.warm && !R.over && m.b > 100 && m.b <= 100 + R.bots && !R.botDone.has(m.b) && m.time > 0 && m.time < 36000) { R.botDone.add(m.b); all({ t: 'finish', id: m.b, time: +m.time }, id); } }
      else if (m.t === 'bots') {
        if (!host || R.state !== 'race' || !Array.isArray(m.l) || m.l.length > 10 || !m.l.every(e => Array.isArray(e) && Number.isInteger(e[0]) && e[0] > 100 && e[0] <= 100 + R.bots && Array.isArray(e[1]) && e[1].length <= 16 && e[1].every(Number.isFinite))) return;
        if (!Array.isArray(m.to)) return all({ t: 'bots', id, l: m.l }, id);
        const s = JSON.stringify({ t: 'bots', id, l: m.l }); for (const to of m.to.slice(0, MAX)) { const p = R.players.get(to); if (p && p.id !== id) send(p.ws, s); }
      }
      else if (m.t === 'finish' && R.state === 'race' && !R.warm && !R.over && !me.done && !me.out && m.time > 0 && m.time < 36000) {
        me.done = +m.time; all({ t: 'finish', id, time: me.done });
        if (!R.endAt && [...R.players.values()].some(p => !p.done && !p.out)) { R.endAt = Date.now() + CLOCK; all({ t: 'clock', at: R.endAt }); R.timer = setTimeout(settle, CLOCK + 30); }
        settle();
      }
      else if (m.t === 'retire' && R.state === 'race' && !R.warm && !R.over && !me.done && !me.out) { me.out = true; all({ t: 'retire', id }); settle(); }
      else if (m.t === 'chat') { // a ready-made message or a typed one, in any room. One every CHAT_GAP ms at most
        const now = Date.now(); if (now - (me.said || 0) < CHAT_GAP) return; let out = null;
        if (Number.isInteger(m.q) && m.q >= 0 && m.q < QUICK.length) out = { t: 'chat', id, q: m.q };
        else if (typeof m.text === 'string' && m.text.length <= 600) { const text = cleanChat(m.text); if (text) out = { t: 'chat', id, text }; }
        if (out) { me.said = now; all(out); }
      }
      else if (m.t === 'leave') { me.left = true; leave(); }
      else if (m.t === 'lobby' && host && R.state === 'race') { R.state = 'lobby'; R.warm = false; clearTimeout(R.timer); clearTimeout(R.warmer); all({ t: 'room', ...info() }); note('lobby'); pub(); }
    });
    const leave = () => { // out of the room for good
      if (R.players.get(id) !== me) return; clearTimeout(me.away); try { me.ws.close(1000, 'left'); } catch { /* closed already */ }
      R.players.delete(id);
      if (!R.players.size) { clearTimeout(R.timer); clearTimeout(R.warmer); clearTimeout(R.idle); clearTimeout(R.idleEnd); if (this.R === R) this.R = null; note('close'); pub(); return; } // the room is over: its code is free again
      if (R.host === id) R.host = R.players.keys().next().value;
      all({ t: 'room', ...info() }); note('leave'); pub(); goIfReady(); settle(); // the one who left may have been the last not ready, or the last still racing
    };
    const lost = () => {
      if (me.ws !== ws || me.away) return;         // already back on a new connection, or already counted as dropped
      if (me.left) return leave();                // said goodbye first: the seat is free at once
      me.away = setTimeout(leave, GRACE);         // a dropped connection: the seat is kept for a while
      goIfReady();                                // and a warm-up does not wait for it
    };
    ws.addEventListener('close', lost); ws.addEventListener('error', lost);
  }
}

// Safari plays a film only from a server that can send a named part of the file, and the static files cannot (they
// answer with the whole file). So a request for a part of something in /media is cut here.
async function part(req, env) {
  const whole = await env.ASSETS.fetch(new Request(req.url)), m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (whole.status !== 200 || !m || (!m[1] && !m[2])) return whole;
  const buf = await whole.arrayBuffer(), n = buf.byteLength, a = m[1] ? +m[1] : Math.max(0, n - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1; // "-500" = the last 500 bytes
  if (a >= n || a > b) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${n}` } });
  const h = new Headers(whole.headers); h.set('content-range', `bytes ${a}-${b}/${n}`); h.set('content-length', String(b - a + 1)); h.set('accept-ranges', 'bytes');
  return new Response(req.method === 'HEAD' ? null : buf.slice(a, b + 1), { status: 206, headers: h });
}

// Every answer this server gives carries x-bgp, so that the game can tell the server's own answers from Cloudflare's
// refusals once the day's allowance is used up (src/busy.js). x-bgp: full = one of the server's own stores is over its
// allowance for the day. x-bgp-v = the version of the game's files this server went out with: a page that is older
// asks its player to reload.
export default {
  async fetch(req, env, ctx) {
    let res;
    try { res = await route(req, env, ctx); }
    catch (e) { console.error('route', e); if (FULL.test(String(e && e.message))) return full(); return new Response(null, { status: 500, headers: { 'x-bgp': '1' } }); }
    if (res.status === 101 || res.webSocket) return res;
    const out = new Response(res.body, res); if (!out.headers.has('x-bgp')) out.headers.set('x-bgp', '1'); out.headers.set('x-bgp-v', BUILD); return out;
  }
};
async function route(req, env, ctx) {
  {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/media/') && req.headers.has('range')) return part(req, env);
    if (url.pathname === '/t' || url.pathname === '/hb') return intake(req, env, ctx, url.pathname.slice(1));
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return admin(req, env, url);
    if (url.pathname === '/mp') {
      if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('This address is for the game.', { status: 426 });
      const from = req.cf && /^[A-Z0-9]{2}$/.test(req.cf.country || '') ? req.cf.country : '';
      const room = code => { url.searchParams.set('room', code); const r = new Request(url, req); r.headers.delete('x-new'); r.headers.delete('x-country'); if (from) r.headers.set('x-country', from); return r; };
      const code = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      if (code) return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(room(code));
      for (let i = 0; i < 8; i++) { // a new room: draw codes until one is free
        const c = roomCode(), r = room(c); r.headers.set('x-new', '1');
        const res = await env.ROOMS.get(env.ROOMS.idFromName(c)).fetch(r); if (res.status !== 409) return res;
      }
      return new Response('No room could be made.', { status: 503 });
    }
    if (url.pathname.startsWith('/api/')) return env.BOARD.get(env.BOARD.idFromName('board')).fetch(req);
    if (url.pathname === '/__perf') return new Response(null, { status: 404 }); // frame-time reports are kept only when the game runs from a computer; the game stops sending after this answer
    return env.ASSETS.fetch(req);
  }
};
