// The game on Cloudflare: the built files (dist/) and the two things the game's own server does when it runs on a
// computer (vite.config.js): handles and the lap leaderboard at /api (the same calls as server/board.mjs) and
// multiplayer rooms at /mp (the same messages as server/rooms.mjs). Read those two files for what each call means.
// Board = one Durable Object holding every handle and lap in its own small database.
// Room  = one Durable Object per four-letter room code, alive while anyone is in the room.
// Stats = anonymous play counts and the private admin page (worker/stats.js).
// Shared race replays (server/replays.mjs) are files in the R2 bucket REPLAYS; Board only counts the day's uploads.
import { DurableObject } from 'cloudflare:workers';
import { makeGoogleCheck } from '../server/google.mjs';
import { addRecord } from '../server/record.mjs';
import { playerRow, listPlayers } from '../server/players.mjs';
import { friends, invite } from '../server/friends.mjs';
import { dayNow, trackOf, endsAt, weekFrom, standings, validLapData, LAP_LIMIT, TAPE_TOP, REPLAY_TOP, packLap, unpackLap } from '../server/daily.mjs';
import { Stats, intake, admin, FULL, full, statsOf, poll } from './stats.js';
import { BUILD } from './build.js';
import { feedItems, FEED_MS } from '../server/feed.mjs';
import { LIST_FOR, listOrder, cleanPaints, cleanLapInfo, QM_WAIT, matchTrack } from '../server/open.mjs';
import { MAX_BYTES, CODE_RE, DAY_CAP, SENDER_CAP, checkReplay, readCapped, capOf, utcDay, newCode as newReplayCode } from '../server/replays.mjs';
export { Stats };
export { Room } from './room.js'; // a multiplayer room: its own file

const HANDLE = /^[A-Za-z0-9_]{3,16}$/, SLUG = /^[a-z0-9-]{2,24}$/, TOP = 50, MAX_KEYS = 5, WRITES_A_MINUTE = 30;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const hash = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s))));
const newKey = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const newCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = crypto.getRandomValues(new Uint8Array(10)); let s = ''; for (let i = 0; i < 10; i++) s += A[b[i] % A.length] + (i === 4 ? '-' : ''); return s; };
const roomCode = () => { const b = crypto.getRandomValues(new Uint8Array(4)); let c = ''; for (let i = 0; i < 4; i++) c += LETTERS[b[i] % LETTERS.length]; return c; };
// a player's saved settings: up to 16 short names, each a number, yes/no or a short word; anything else is refused
const cleanPrefs = p => { if (!p || typeof p !== 'object' || Array.isArray(p)) return null; const k = Object.keys(p); if (k.length > 16) return null; const out = {};
  for (const n of k) { const v = p[n]; if (n === 'paint') { if (cleanPaints(v) === null) return null; out[n] = v; continue; } if (!/^[A-Za-z]{1,16}$/.test(n) || !(typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 16))) return null; out[n] = v; } return out; };
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// how many entries of a sorted list are below x
const below = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; };
export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.recent = new Map();
    this.shift = (Math.floor(+env.TEST_DAY_SHIFT) || 0) * 864e5; // local tests only (wrangler dev --var TEST_DAY_SHIFT:1): the day as if that many days later
    this.sql.exec('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, handle TEXT NOT NULL, keys TEXT NOT NULL, code TEXT, google TEXT, at TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS users_google ON users (google)');
    try { this.sql.exec('ALTER TABLE users ADD COLUMN prefs TEXT'); } catch { /* the column is there already */ }
    try { this.sql.exec('ALTER TABLE users ADD COLUMN record TEXT'); } catch { /* the column is there already */ }
    this.sql.exec('CREATE TABLE IF NOT EXISTS laps (circuit TEXT NOT NULL, id TEXT NOT NULL, handle TEXT NOT NULL, team TEXT NOT NULL, time REAL NOT NULL, at TEXT NOT NULL, PRIMARY KEY (circuit, id))');
    this.sql.exec('CREATE INDEX IF NOT EXISTS laps_time ON laps (circuit, time)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS laps_id ON laps (id, at)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS laps_at ON laps (at)'); this.sql.exec('CREATE INDEX IF NOT EXISTS users_at ON users (at)'); // the news ticker's newest laps and names, today's new names
    // friends (server/friends.mjs): a added b; two rows, one each way, make friends. place = where the player last said they were (seen, ms)
    this.sql.exec('CREATE TABLE IF NOT EXISTS friends (a TEXT NOT NULL, b TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (a, b))');
    this.sql.exec('CREATE INDEX IF NOT EXISTS friends_b ON friends (b)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS invites (to_id TEXT NOT NULL, from_id TEXT NOT NULL, room TEXT NOT NULL, circuit TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (to_id, from_id))');
    try { this.sql.exec('ALTER TABLE users ADD COLUMN seen INTEGER'); } catch { /* the column is there already */ }
    try { this.sql.exec('ALTER TABLE users ADD COLUMN place TEXT'); } catch { /* the column is there already */ } // a player's laps, newest first (the Player hub)
    this.sql.exec('CREATE TABLE IF NOT EXISTS matches (region TEXT PRIMARY KEY, code TEXT, deadline INTEGER, circuit TEXT, players INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS open_rooms (code TEXT PRIMARY KEY, at INTEGER NOT NULL, row TEXT NOT NULL)'); // the list of open rooms: each room tells it of every change and every 25 s (Room.pub)
    try { this.sql.exec('ALTER TABLE laps ADD COLUMN info TEXT'); } catch { /* the column is there already */ } // how the lap was driven, JSON (cleanLapInfo)
    try { this.sql.exec('ALTER TABLE laps ADD COLUMN seed INTEGER'); } catch { /* the column is there already */ } // 1 = a made-up driver's lap (seedLaps)
    // today's track (server/daily.mjs): a driver's best lap of each day
    this.sql.exec('CREATE TABLE IF NOT EXISTS daily (day INTEGER NOT NULL, id TEXT NOT NULL, handle TEXT NOT NULL, team TEXT NOT NULL, time REAL NOT NULL, at TEXT NOT NULL, PRIMARY KEY (day, id))');
    // the recorded best lap of each of the day's fastest TAPE_TOP drivers, today's and yesterday's; data = packLap (gzipped JSON)
    this.sql.exec('CREATE TABLE IF NOT EXISTS daily_tape (day INTEGER NOT NULL, id TEXT NOT NULL, time REAL NOT NULL, data BLOB NOT NULL, PRIMARY KEY (day, id))');
    if (this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'daily_recording'").toArray().length) { // the older top-10 store, keyed by player alone: its laps move across once
      this.sql.exec('INSERT OR IGNORE INTO daily_tape (day, id, time, data) SELECT day, id, time, data FROM daily_recording WHERE day IS NOT NULL AND time IS NOT NULL AND data IS NOT NULL');
      this.sql.exec('DROP TABLE daily_recording');
    }
    this.sql.exec('CREATE INDEX IF NOT EXISTS daily_time ON daily (day, time)');
    // shared replays uploaded per UTC day and sender (a hash of the address), for the day's limits (replayUpload)
    this.sql.exec('CREATE TABLE IF NOT EXISTS replay_uploads (day INTEGER NOT NULL, sender TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, sender))');
    const id = env.GOOGLE_CLIENT_ID || '', keysUrl = env.GOOGLE_KEYS_URL; // GOOGLE_KEYS_URL: tests only, a stand-in for Google's keys
    this.google = id ? { clientId: id, check: makeGoogleCheck(id, keysUrl ? async () => (await (await fetch(keysUrl)).json()).keys : undefined) } : null;
  }
  // the store server/friends.mjs works on
  friendStore() {
    const q = (sql, ...a) => this.sql.exec(sql, ...a).toArray();
    return {
      user: id => { const r = q('SELECT handle, record, at, seen, place FROM users WHERE id = ?', id)[0]; return r ? { ...r, where: r.place ? JSON.parse(r.place) : null } : null; },
      added: id => q('SELECT b FROM friends WHERE a = ?', id).map(r => r.b),
      addedMe: id => q('SELECT a FROM friends WHERE b = ?', id).map(r => r.a),
      add: (a, b, at) => this.sql.exec('INSERT OR IGNORE INTO friends (a, b, at) VALUES (?, ?, ?)', a, b, at),
      remove: (a, b) => this.sql.exec('DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', a, b, b, a),
      seen: (id, ms, w) => this.sql.exec('UPDATE users SET seen = ?, place = ? WHERE id = ?', ms, JSON.stringify(w), id),
      invites: id => q('SELECT from_id AS "from", room, circuit, at FROM invites WHERE to_id = ?', id),
      invite: (to, from, room, circuit, at) => this.sql.exec('INSERT OR REPLACE INTO invites (to_id, from_id, room, circuit, at) VALUES (?, ?, ?, ?, ?)', to, from, room, circuit, at),
      drop: (to, from) => this.sql.exec('DELETE FROM invites WHERE to_id = ? AND from_id = ?', to, from),
      team: id => { const r = q('SELECT team FROM laps WHERE id = ? ORDER BY at DESC LIMIT 1', id)[0]; return r ? r.team : ''; }
    };
  }
  user(id) { const r = this.sql.exec('SELECT * FROM users WHERE id = ?', id).toArray()[0]; return r ? { ...r, keys: JSON.parse(r.keys) } : null; }
  // a new key for a user: what the browser holds from now on to prove the handle is its own
  async key(u) { const key = newKey(), keys = [...u.keys, await hash(key)].slice(-MAX_KEYS); this.sql.exec('UPDATE users SET keys = ? WHERE id = ?', JSON.stringify(keys), u.id); return key; }
  // for the admin page: how many handles and leaderboard laps there are
  // the news ticker's part from the boards (server/feed.mjs): the newest real laps, today's-track laps and new handles
  feedRows() {
    const place = (t, c, time) => this.placeOf(t, c, time), day = this.day();
    return {
      laps: this.sql.exec('SELECT circuit, handle, time, at FROM laps WHERE seed IS NULL ORDER BY at DESC LIMIT 12').toArray().map(l => ({ ...l, place: place('laps', l.circuit, l.time) })),
      daily: this.sql.exec('SELECT handle, time, at FROM daily WHERE day = ? ORDER BY at DESC LIMIT 6', day).toArray().map(l => ({ ...l, circuit: trackOf(day), place: place('daily', day, l.time) })),
      users: this.sql.exec('SELECT handle, at FROM users ORDER BY at DESC LIMIT 6').toArray(),
    };
  }
  counts() {
    // real players' laps only; made_up = the laps of made-up drivers (seedLaps), counted apart so the admin page never takes them for players
    return { ...this.sql.exec('SELECT COUNT(*) handles, COUNT(google) google FROM users').one(), laps: this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed IS NULL').one().n, made_up: this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed = 1').one().n,
      circuits: this.sql.exec('SELECT circuit k, COUNT(*) n, MIN(time) best FROM laps WHERE seed IS NULL GROUP BY circuit ORDER BY n DESC').toArray() };
  }
  // the owner's correction of one lap by hand (only the admin page's key reaches this: worker/stats.js)
  // Places on the boards come from sorted lap times kept in memory (per circuit, and per day for today's track): a place is
  // a binary search, where counting the faster laps in the table reads (and bills) a row for each of them, thousands per answer.
  times(t, k) {
    const m = (this.tm ||= { laps: null, daily: new Map() });
    if (t === 'laps') {
      if (!m.laps) { m.laps = new Map(); for (const r of this.sql.exec('SELECT circuit k, time FROM laps ORDER BY circuit, time')) (m.laps.get(r.k) || m.laps.set(r.k, []).get(r.k)).push(r.time); }
      return m.laps.get(k) || [];
    }
    if (!m.daily.has(k)) { if (m.daily.size > 3) m.daily.clear(); m.daily.set(k, this.sql.exec('SELECT time FROM daily WHERE day = ? ORDER BY time', k).toArray().map(r => r.time)); }
    return m.daily.get(k);
  }
  day() { return dayNow(Date.now() + this.shift); } // today's track day (shift: local tests only)
  placeOf(t, k, time) { return below(this.times(t, k), time) + 1; }
  ofCount(t, k) { return this.times(t, k).length; }
  // the fastest driver's name on a circuit, kept until that circuit's best lap changes
  leader(c) {
    const best = this.times('laps', c)[0], m = (this.lead ||= new Map()), h = m.get(c);
    if (h && h.best === best) return h.by;
    const r = this.sql.exec('SELECT handle FROM laps WHERE circuit = ? ORDER BY time LIMIT 1', c).toArray()[0], by = r ? r.handle : null;
    m.set(c, { best, by }); return by;
  }
  // names claimed since the start of `day` (a UTC day, today's track), counted once and then kept up by named()
  joined(day) {
    if (!this.jn || this.jn.day !== day) this.jn = { day, n: this.sql.exec('SELECT COUNT(*) AS n FROM users WHERE at >= ?', new Date(day * 86400000).toISOString()).one().n };
    return this.jn.n;
  }
  named(handle, at) {
    if (this.jn && this.jn.day === this.day()) this.jn.n++;
    if (this.pl) this.pl.rows.push(playerRow(handle, null, null, at));
  }
  // a player's best moved from `from` (null = new) to `to`; only lists already in memory are changed, the others are read fresh when needed
  moved(t, k, from, to) {
    const m = this.tm; if (!m) return; const map = t === 'laps' ? m.laps : m.daily; if (!map || (t === 'daily' && !map.has(k))) return;
    const a = map.get(k) || map.set(k, []).get(k);
    if (from != null) { const i = below(a, from); if (a[i] === from) a.splice(i, 1); }
    a.splice(below(a, to), 0, to);
  }
  // the ?phys=libre tuning chat (worker/tune.js)
  tuneNew(note) { return tuneStore.tuneNew(this.sql, note); }
  tuneList() { return tuneStore.tuneList(this.sql); }
  tuneRead(code, after, full) { return tuneStore.tuneRead(this.sql, code, after, full); }
  tuneSay(code, who, text, data) { return tuneStore.tuneSay(this.sql, code, who, text, data); }
  tuneNumbers(code, numbers) { return tuneStore.tuneNumbers(this.sql, code, numbers); }
  tuneNumbersRead(code, after) { return tuneStore.tuneNumbersRead(this.sql, code, after); }
  // For the admin page's owner only (worker/stats.js): the kept recordings of `day` (today or yesterday), fastest first, a page
  // at a time: { day, circuit, of, kept, laps: [{ place, handle, team, time, shape, cols }], next } (next = `after` for the next page, or null)
  async dailyLaps(day, after, limit) {
    const today = this.day(); if (day === null) day = today;
    if (day !== today && day !== today - 1) return { error: 'Only today\'s and yesterday\'s laps are kept.', today };
    const cut = this.times('daily', day)[TAPE_TOP - 1] ?? 1e9, from = 'FROM daily d JOIN daily_tape t ON t.day = d.day AND t.id = d.id AND t.time = d.time WHERE d.day = ? AND d.time <= ?';
    const kept = this.sql.exec('SELECT COUNT(*) n ' + from, day, cut).one().n, laps = [];
    for (const r of this.sql.exec('SELECT d.handle, d.team, d.time, t.data ' + from + ' ORDER BY d.time, d.id LIMIT ? OFFSET ?', day, cut, limit, after).toArray()) {
      const { shape, cols } = await unpackLap(r.data); laps.push({ place: this.placeOf('daily', day, r.time), handle: r.handle, team: r.team, time: r.time, shape, cols });
    }
    return { day, circuit: trackOf(day), of: this.ofCount('daily', day), kept, laps, next: after + laps.length < kept ? after + laps.length : null };
  }
  setLap(circuit, id, time) { this.tm = null; this.sql.exec('UPDATE laps SET time = ? WHERE circuit = ? AND id = ?', time, circuit, id); return { laps: this.sql.exec('SELECT circuit, handle, time FROM laps WHERE circuit = ? AND id = ?', circuit, id).toArray() }; }
  // Made-up drivers that fill out the boards (tools/board/seed.mjs; only the admin page's key reaches these: worker/stats.js).
  // rows = [{ circuit, handle, team, time, at }]. A made-up lap never replaces a lap that is there and never takes a real
  // player's handle, and every one is marked (seed = 1), so unseed() takes them all out again. Today's track is not touched.
  seedLaps(rows) { this.tm = null;
    const n = () => this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed = 1').one().n, before = n();
    for (const r of rows) {
      const handle = String(r.handle || ''), id = handle.toLowerCase(), c = String(r.circuit || ''), team = String(r.team || ''), time = Math.round(+r.time * 1000) / 1000;
      if (!HANDLE.test(handle) || !SLUG.test(c) || (team && !SLUG.test(team)) || !(time > 20 && time < 3600) || isNaN(Date.parse(r.at)) || this.user(id)) continue;
      this.sql.exec('INSERT OR IGNORE INTO laps (circuit, id, handle, team, time, at, seed) VALUES (?, ?, ?, ?, ?, ?, 1)', c, id, handle, team, time, new Date(r.at).toISOString());
    }
    return { added: n() - before, made_up: n() };
  }
  unseed() { this.tm = null; const n = this.sql.exec('SELECT COUNT(*) n FROM laps WHERE seed = 1').one().n; this.sql.exec('DELETE FROM laps WHERE seed = 1'); return { removed: n }; }
  madeUp(id) { return this.sql.exec('SELECT 1 FROM laps WHERE id = ? AND seed = 1 LIMIT 1', id).toArray().length > 0; } // is that handle a made-up driver's?
  // One more shared replay from this sender today, if the day's limits allow: true, or false when over a limit.
  replayUpload(day, sender, dayCap, senderCap) {
    this.sql.exec('DELETE FROM replay_uploads WHERE day < ?', day - 1);
    const total = this.sql.exec('SELECT COALESCE(SUM(n), 0) AS n FROM replay_uploads WHERE day = ?', day).one().n;
    const mine = (this.sql.exec('SELECT n FROM replay_uploads WHERE day = ? AND sender = ?', day, sender).toArray()[0] || { n: 0 }).n;
    if (total >= dayCap || mine >= senderCap) return false;
    this.sql.exec('INSERT INTO replay_uploads (day, sender, n) VALUES (?, ?, 1) ON CONFLICT (day, sender) DO UPDATE SET n = n + 1', day, sender);
    return true;
  }
  tooMany(ip) { const now = Date.now(), list = (this.recent.get(ip) || []).filter(t => now - t < 60000); list.push(now); this.recent.set(ip, list); if (this.recent.size > 5000) this.recent.clear(); return list.length > WRITES_A_MINUTE; }

  // an open room says how it stands now (row), or that it is no longer open or has no players (row = null)
  // Synchronous SQLite calls reserve one queue even if several sockets arrive together.
  match(region, join = false) {
    const now = Date.now();
    const row = this.sql.exec('SELECT * FROM matches WHERE region = ? AND deadline > ?', region, now).toArray()[0];
    if (row) return row;
    const circuit = matchTrack(now);
    if (!join) return { circuit, players: 0 };
    const code = 'O' + roomCode().slice(1), deadline = now + QM_WAIT;
    this.sql.exec('INSERT OR REPLACE INTO matches VALUES (?, ?, ?, ?, 0)', region, code, deadline, circuit);
    return { code, deadline, circuit };
  }
  matchCount(code, deadline, players) {
    if (players) this.sql.exec('UPDATE matches SET players = ? WHERE code = ? AND deadline = ?', players, code, deadline);
    else this.sql.exec('DELETE FROM matches WHERE code = ? AND deadline = ?', code, deadline);
  }
  openRoom(code, row) {
    if (row) this.sql.exec('INSERT INTO open_rooms (code, at, row) VALUES (?, ?, ?) ON CONFLICT (code) DO UPDATE SET at = excluded.at, row = excluded.row', code, Date.now(), JSON.stringify(row));
    else this.sql.exec('DELETE FROM open_rooms WHERE code = ?', code);
  }
  async fetch(req) {
    const url = new URL(req.url), path = url.pathname.replace(/^\/api/, ''), ip = req.headers.get('cf-connecting-ip') || '';
    try {
      if (req.method === 'GET' && path === '/rooms') { // the open rooms; one that has not reported for LIST_FOR ms is gone (a room that ended without saying so)
        this.sql.exec('DELETE FROM open_rooms WHERE at < ?', Date.now() - LIST_FOR);
        const { players, circuit, deadline } = this.match(new URL(req.url).searchParams.get('region'));
        return json(200, { quick: { players, circuit, deadline }, rooms: listOrder(this.sql.exec('SELECT row FROM open_rooms').toArray().map(r => JSON.parse(r.row))) });
      }
      if (req.method === 'GET' && path === '/board') {
        const c = url.searchParams.get('circuit') || ''; if (!SLUG.test(c)) return json(400, { error: 'Unknown circuit' });
        const withInfo = l => { if (l.info) try { l.info = JSON.parse(l.info); } catch { l.info = null; } return l; };
        const out = { laps: this.sql.exec('SELECT handle, team, time, at, info FROM laps WHERE circuit = ? ORDER BY time LIMIT ?', c, TOP).toArray().map(withInfo), of: this.ofCount('laps', c) };
        const h = String(url.searchParams.get('handle') || '').toLowerCase(), mine = h && HANDLE.test(h) ? this.sql.exec('SELECT handle, team, time, at, info FROM laps WHERE circuit = ? AND id = ?', c, h).toArray().map(withInfo)[0] : null;
        if (mine) { // that handle's own lap, wherever it stands, and the lap one place better (the same answer as server/board.mjs)
          out.me = { place: this.placeOf('laps', c, mine.time), ...mine };
          const ahead = this.sql.exec('SELECT handle, time FROM laps WHERE circuit = ? AND time < ? ORDER BY time DESC LIMIT 1', c, mine.time).toArray()[0]; if (ahead) out.ahead = ahead;
        }
        return json(200, out);
      }
      if (req.method === 'GET' && path === '/boards') {
        // sizes and fastest times from the sorted lap times in memory; only each leader's name is read (one row a circuit)
        this.times('laps', ''); const boards = {};
        for (const [c, a] of this.tm.laps) if (a.length) boards[c] = { of: a.length, best: a[0], by: this.leader(c) };
        return json(200, { boards });
      }
      if (req.method === 'GET' && path === '/daily/recording') { // players may watch and race only today's fastest REPLAY_TOP
        const day = this.day(), q = url.searchParams, id = (q.get('handle') || '').toLowerCase(), time = +q.get('time');
        const top = +q.get('day') === day && this.sql.exec('SELECT id, time FROM daily WHERE day = ? ORDER BY time, id LIMIT ?', day, REPLAY_TOP).toArray().some(l => l.id === id && l.time === time);
        const row = top && this.sql.exec('SELECT data FROM daily_tape WHERE day = ? AND id = ? AND time = ?', day, id, time).toArray()[0];
        return row ? json(200, await unpackLap(row.data)) : json(404, { error: 'Lap unavailable.' });
      }
      if (req.method === 'GET' && path === '/daily') { // today's track and its board (the same answer as server/board.mjs)
        const day = this.day(), out = { day, circuit: trackOf(day), ends: endsAt(day), now: Date.now(), laps: this.sql.exec('SELECT handle, team, time, at, EXISTS(SELECT 1 FROM daily_tape r WHERE r.day=d.day AND r.id=d.id AND r.time=d.time) AS replay FROM daily d WHERE day = ? ORDER BY time, id LIMIT ?', day, TOP).toArray().map((l, i) => ({ ...l, replay: i < REPLAY_TOP && !!l.replay })), of: this.ofCount('daily', day), joined: this.joined(day) }; // joined: names claimed since today's track began
        const h = String(url.searchParams.get('handle') || '').toLowerCase(), mine = h && HANDLE.test(h) ? this.sql.exec('SELECT handle, team, time, at FROM daily WHERE day = ? AND id = ?', day, h).toArray()[0] : null;
        if (mine) {
          out.me = { place: this.placeOf('daily', day, mine.time), ...mine };
          const ahead = this.sql.exec('SELECT handle, time FROM daily WHERE day = ? AND time < ? ORDER BY time DESC LIMIT 1', day, mine.time).toArray()[0]; if (ahead) out.ahead = ahead;
        }
        return json(200, out);
      }
      if (req.method === 'GET' && path === '/standings') { // this week's points, Monday to today
        const day = this.day(), from = weekFrom(day), all = standings(this.sql.exec('SELECT day, id, handle, time FROM daily WHERE day >= ? AND day <= ?', from, day).toArray());
        const out = { from, day, rows: all.slice(0, TOP), of: all.length }, h = String(url.searchParams.get('handle') || '').toLowerCase(), k = h ? all.findIndex(r => r.handle.toLowerCase() === h) : -1;
        if (k >= 0) out.me = { place: k + 1, ...all[k] };
        return json(200, out);
      }
      if (req.method === 'GET' && path === '/players') { // the Player hub: every handle by level (server/players.mjs)
        // every name is read at most once a minute (records and teams may be a minute old); a new name is added at once (named())
        if (!this.pl || Date.now() - this.pl.at > 60000) this.pl = { at: Date.now(), rows: this.sql.exec('SELECT handle, record, at, (SELECT team FROM laps WHERE laps.id = users.id ORDER BY at DESC LIMIT 1) AS team FROM users').toArray().map(r => playerRow(r.handle, r.record, r.team, r.at)) };
        return json(200, listPlayers(this.pl.rows, url.searchParams.get('q'), url.searchParams.get('handle')));
      }
      if (req.method === 'GET' && path === '/player') { // one player's profile: the record and the best lap and place on every circuit
        const id = String(url.searchParams.get('handle') || '').toLowerCase(), u = HANDLE.test(id) ? this.sql.exec('SELECT handle, record, at FROM users WHERE id = ?', id).toArray()[0] : null; if (!u) return json(404, { error: 'No such player' });
        const laps = this.sql.exec('SELECT circuit, time, team FROM laps WHERE id = ?', id).toArray().map(l => ({ ...l, place: this.placeOf('laps', l.circuit, l.time), of: this.ofCount('laps', l.circuit) })).sort((a, b) => a.place - b.place);
        const team = this.sql.exec('SELECT team FROM laps WHERE id = ? ORDER BY at DESC LIMIT 1', id).toArray()[0];
        return json(200, { ...playerRow(u.handle, u.record, team && team.team, u.at), best: laps });
      }
      if (req.method === 'GET' && path === '/config') return json(200, { google: this.google ? this.google.clientId : '' });
      if (req.method !== 'POST') return json(404, { error: 'Not found' });
      if (path === '/friends' || path === '/invite') { // friends and invites (server/friends.mjs); asking for news is not counted against the address's writes, adding, removing and inviting are
        const text = await req.text(); if (text.length > 2000) return json(400, { error: 'That request could not be read.' });
        const b = JSON.parse(text || '{}'), name = String(b.handle || '').trim(), id = name.toLowerCase(), u = HANDLE.test(name) ? this.user(id) : null;
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        if ((path === '/invite' || b.add !== undefined || b.remove !== undefined) && this.tooMany(ip)) return json(429, { error: 'Too many tries. Wait a minute.' });
        const [status, out] = (path === '/friends' ? friends : invite)(this.friendStore(), id, b, Date.now()); return json(status, out);
      }
      if (this.tooMany(ip)) return json(429, { error: 'Too many tries. Wait a minute.' });
      const text = await req.text(); if (text.length > (path === '/daily/recording' ? LAP_LIMIT : 4000)) return json(400, { error: 'That request could not be read.' }); // a Google sign-in note is about 1,200 characters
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
        const key = newKey(); this.sql.exec('INSERT INTO users (id, handle, keys, code, google, at) VALUES (?, ?, ?, NULL, ?, ?)', want.toLowerCase(), want, JSON.stringify([await hash(key)]), gid, now); this.named(want, now);
        return json(200, { handle: want, key, linked: true });
      }
      const name = String(b.handle || '').trim(), id = name.toLowerCase();
      if (!HANDLE.test(name)) return json(400, { error: 'A handle is 3 to 16 letters, digits or underscores.' });
      const u = this.user(id);
      if (path === '/claim') {
        if (u || this.madeUp(id)) return json(409, { error: 'That handle is taken.' });
        const key = newKey(), c = newCode(); this.sql.exec('INSERT INTO users (id, handle, keys, code, google, at) VALUES (?, ?, ?, ?, NULL, ?)', id, name, JSON.stringify([await hash(key)]), await hash(c), now); this.named(name, now);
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
        const laps = this.sql.exec('SELECT circuit, time FROM laps WHERE id = ?', id).toArray().map(l => ({ ...l, place: this.placeOf('laps', l.circuit, l.time), of: this.ofCount('laps', l.circuit) }));
        return json(200, { record, since: u.at, laps });
      }
      if (path === '/daily/recording') { // the recording of the player's best lap of today, kept while that lap is in the day's TAPE_TOP
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        const day = this.day(), mine = this.sql.exec('SELECT time FROM daily WHERE day = ? AND id = ?', day, id).toArray()[0];
        if (day !== b.day || !mine || mine.time !== b.time || this.placeOf('daily', day, b.time) > TAPE_TOP || !validLapData(b, b.time)) return json(409, { error: 'Lap unavailable.' });
        const data = (await packLap(b)).buffer;
        this.sql.exec('DELETE FROM daily_tape WHERE day < ?', day - 1);
        this.sql.exec('INSERT OR REPLACE INTO daily_tape (day, id, time, data) VALUES (?, ?, ?, ?)', day, id, b.time, data);
        return json(200, { ok:true });
      }
      if (path === '/daily/lap') { // a lap on today's track: the player's best of the day
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        const day = this.day(), c = trackOf(day), team = String(b.team || ''), time = Math.round(+b.time * 1000) / 1000;
        if (String(b.circuit || '') !== c) return json(409, { error: 'Today\'s track has changed.', day, circuit: c });
        if ((team && !SLUG.test(team)) || !(time > 20 && time < 3600)) return json(400, { error: 'That lap could not be read.' });
        const had = this.sql.exec('SELECT time FROM daily WHERE day = ? AND id = ?', day, id).toArray()[0];
        if (!had || time < had.time) { this.sql.exec('INSERT OR REPLACE INTO daily (day, id, handle, team, time, at) VALUES (?, ?, ?, ?, ?, ?)', day, id, u.handle, team, time, now); this.moved('daily', day, had ? had.time : null, time); }
        const best = had && had.time <= time ? had.time : time;
        return json(200, { place: this.placeOf('daily', day, best), of: this.ofCount('daily', day), best, day, circuit: c });
      }
      if (path === '/lap') {
        if (!u || typeof b.key !== 'string' || !u.keys.includes(await hash(b.key))) return json(403, { error: 'Sign in again.' });
        const c = String(b.circuit || ''), team = String(b.team || ''), time = Math.round(+b.time * 1000) / 1000;
        if (!SLUG.test(c) || (team && !SLUG.test(team)) || !(time > 20 && time < 3600)) return json(400, { error: 'That lap could not be read.' });
        const had = this.sql.exec('SELECT time FROM laps WHERE circuit = ? AND id = ?', c, id).toArray()[0];
        const info = cleanLapInfo(b.info, time);
        if (!had || time < had.time) { this.sql.exec('INSERT OR REPLACE INTO laps (circuit, id, handle, team, time, at, info) VALUES (?, ?, ?, ?, ?, ?, ?)', c, id, u.handle, team, time, now, info ? JSON.stringify(info) : null); this.moved('laps', c, had ? had.time : null, time); }
        const best = had && had.time <= time ? had.time : time;
        return json(200, { place: this.placeOf('laps', c, best), of: this.ofCount('laps', c), best });
      }
      return json(404, { error: 'Not found' });
    } catch (e) { if (FULL.test(String(e && e.message))) return full(); return json(400, { error: 'That request could not be read.' }); }
  }
}


// GET /api/feed, the main menu's news ticker: kept FEED_MS at each Cloudflare site, so the two stores are asked about
// once per site in that time however many players are watching
async function feed(req, env, ctx) {
  const key = new Request(new URL('/api/feed?b=' + Math.floor(Date.now() / FEED_MS), req.url)), hit = await caches.default.match(key); if (hit) return hit;
  const [board, stats] = await Promise.all([env.BOARD.get(env.BOARD.idFromName('board')).feedRows(), statsOf(env).ticker().catch(() => null)]);
  const res = new Response(JSON.stringify({ now: Date.now(), items: feedItems(board, stats, Date.now()) }), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${FEED_MS / 1000}` } });
  ctx.waitUntil(caches.default.put(key, res.clone())); return res;
}

// Shared replays (server/replays.mjs): GET reads the file from R2 and never wakes the Board; POST checks the file, asks
// the Board to count it against the day's limits, then keeps it in R2.
async function replay(req, env, url) {
  const p = url.pathname.slice('/api/replay'.length);
  if (req.method === 'GET' && p.startsWith('/')) {
    const code = p.slice(1); if (!CODE_RE.test(code)) return json(404, { error: 'No such replay.' });
    const obj = await env.REPLAYS.get(code + '.bgpr'); if (!obj) return json(404, { error: 'No such replay.' });
    return new Response(obj.body, { status: 200, headers: { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' } });
  }
  if (req.method !== 'POST' || p !== '') return json(404, { error: 'Not found' });
  if (+req.headers.get('content-length') > MAX_BYTES) return json(413, { error: 'That replay is too big.' });
  const bytes = req.body ? await readCapped(req.body, MAX_BYTES) : new Uint8Array(0); if (!bytes) return json(413, { error: 'That replay is too big.' });
  const ok = await checkReplay(bytes); if (!ok.ok) return json(400, { error: ok.error });
  const sender = await hash('replay:' + (req.headers.get('cf-connecting-ip') || ''));
  const allowed = await env.BOARD.get(env.BOARD.idFromName('board')).replayUpload(utcDay(), sender, capOf(env.REPLAY_DAY_CAP, DAY_CAP), capOf(env.REPLAY_SENDER_CAP, SENDER_CAP));
  if (!allowed) return json(429, { error: 'Too many replays shared today. Try again tomorrow.' });
  const code = newReplayCode(); // 36^10 codes: one drawn twice is not worth a check
  await env.REPLAYS.put(code + '.bgpr', bytes, { httpMetadata: { contentType: 'application/octet-stream' } });
  return json(201, { code });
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

// Reads of the boards that name no player are the same for everyone, so they are answered from Cloudflare's cache for a few
// seconds (LIVES) and most never reach the Board object, where every call is billed. A read that names a handle, or carries
// `fresh` (the game adds it for a while after the player's own lap, src/account.js), always goes to the Board, and a
// `fresh` answer replaces the kept copy. The browser is still told no-store: the kept copy is an inside one with its own
// life. An answer from the copy carries x-bgp-c: hit.
const LIVES = { rooms: 5, board: 20, boards: 30, daily: 30, standings: 60, config: 300, players: 60 };
const matchRegion = req => req.cf?.continent || 'local';
// The menu's online count rides on the open-rooms list the menu already asks for every 8 s. One copy per Cloudflare
// location is kept 15 s, so this adds at most one call to the Stats store per location every 15 s.
async function online(env, ctx) {
  const key = new Request('https://counts.local/online'), cache = caches.default;
  const hit = await cache.match(key).catch(() => null); if (hit) return hit.json();
  const c = await statsOf(env).counts().catch(() => null); if (!c) return null;
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(c), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=15' } })).catch(() => {}));
  return c;
}
async function boards(req, env, ctx, url) {
  if (url.pathname === '/api/rooms' && req.method === 'GET') {
    const [res, c] = await Promise.all([boardsAsk(req, env, ctx, url), online(env, ctx)]);
    if (!c || res.status !== 200) return res;
    let d; try { d = await res.clone().json(); } catch { return res; }
    const h = new Headers(res.headers); h.delete('content-length');
    return new Response(JSON.stringify({ ...d, online: c }), { status: 200, headers: h });
  }
  return boardsAsk(req, env, ctx, url);
}
async function boardsAsk(req, env, ctx, url) {
  if (url.pathname === '/api/rooms') {
    url.searchParams.set('region', matchRegion(req));
    req = new Request(url, req);
  }
  const ask = () => env.BOARD.get(env.BOARD.idFromName('board')).fetch(req), name = url.pathname.slice(5);
  if (req.method !== 'GET' || !Object.hasOwn(LIVES, name) || url.searchParams.has('handle')) return ask();
  const k = new URL(url); k.searchParams.delete('fresh'); const key = new Request(k.href), cache = caches.default;
  const hit = url.searchParams.has('fresh') ? null : await cache.match(key).catch(() => null);
  if (hit) {
    let body = hit.body;
    if (name === 'daily' || name === 'standings') { // a copy from before the day turned is no use, and today's track tells the page the time, which must be now
      const d = await hit.json(); if (name === 'daily') d.now = Date.now(); body = d.day === dayNow() ? JSON.stringify(d) : null;
    }
    if (body) return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-bgp-c': 'hit' } });
  }
  const res = await ask();
  if (res.status === 200 && res.headers.get('x-bgp') !== 'full') ctx.waitUntil(cache.put(key, new Response(res.clone().body, { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=' + LIVES[name] } })).catch(() => { /* no copy kept: the next read asks the Board */ }));
  return res;
}

// Every answer this server gives carries x-bgp, so that the game can tell the server's own answers from Cloudflare's
// refusals once the day's allowance is used up (src/busy.js). x-bgp: full = one of the server's own stores is over its
// allowance for the day. x-bgp-v = the version of the game's files this server went out with: a page that is older
// asks its player to reload.
import { paddockFeed } from './paddock.js';
import { tune, tuneStore } from './tune.js';
export default {
  async fetch(req, env, ctx) {
    let res;
    try { res = await route(req, env, ctx); }
    catch (e) { console.error('route', e); if (FULL.test(String(e && e.message))) return full(); return new Response(null, { status: 500, headers: { 'x-bgp': '1' } }); }
    if (res.status === 101 || res.webSocket) return res;
    const out = new Response(res.body, res); if (!out.headers.has('x-bgp')) out.headers.set('x-bgp', '1'); out.headers.set('x-bgp-v', BUILD);
    return env.TEST_COPY ? testCopy(out) : out;
  }
};
// The test copy (wrangler.jsonc env staging): kept out of search engines, and every page says it is the test copy.
const BADGE = '<div style="position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:99999;pointer-events:none;font:700 11px/1 system-ui,sans-serif;letter-spacing:.08em;color:#111;background:#ffd400;padding:4px 9px;border-radius:3px">TEST COPY</div>';
function testCopy(res) {
  res.headers.set('x-robots-tag', 'noindex, nofollow');
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;
  return new HTMLRewriter().on('body', { element(e) { e.append(BADGE, { html: true }); } }).transform(res);
}
async function route(req, env, ctx) {
  {
    const url = new URL(req.url);
    const moved = movedFrom(req, url); if (moved) return moved;
    if (url.pathname.startsWith('/media/') && req.headers.has('range')) return part(req, env);
    if (url.pathname === '/t' || url.pathname === '/hb') return intake(req, env, ctx, url.pathname.slice(1));
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return admin(req, env, url);
    if (url.pathname === '/mp') {
      if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('This address is for the game.', { status: 426 });
      const from = req.cf && /^[A-Z0-9]{2}$/.test(req.cf.country || '') ? req.cf.country : '';
      const room = code => { url.searchParams.set('room', code); const r = new Request(url, req); r.headers.delete('x-new'); r.headers.delete('x-sched'); r.headers.delete('x-country'); if (from) r.headers.set('x-country', from); return r; };
      const code = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      if (code) return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(room(code));
      if (url.searchParams.get('quick') === '1') {
        const board = env.BOARD.get(env.BOARD.idFromName('board'));
        for (let i = 0; i < 3; i++) {
          const { code, deadline, circuit } = await board.match(matchRegion(req), true);
          url.searchParams.set('circuit', circuit);
          const r = room(code); r.headers.set('x-sched', String(deadline));
          const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(r);
          if (res.status !== 409) return res;
          await board.matchCount(code, deadline, 0);
        }
        return new Response('Please try again.', { status: 503 });
      }
      for (let i = 0; i < 8; i++) { // a new room: draw codes until one is free
        const c = roomCode(), r = room(c); r.headers.set('x-new', '1');
        const res = await env.ROOMS.get(env.ROOMS.idFromName(c)).fetch(r); if (res.status !== 409) return res;
      }
      return new Response('No room could be made.', { status: 503 });
    }
    if (url.pathname === '/api/replay' || url.pathname.startsWith('/api/replay/')) return replay(req, env, url);
    if (url.pathname === '/api/poll') return poll(req, env, ctx);
    if (url.pathname === '/api/tune') return tune(req, env, url);
    if (url.pathname.startsWith('/api/paddock/')) return paddockFeed(req, ctx);
    if (url.pathname === '/api/feed') return feed(req, env, ctx);
    if (url.pathname.startsWith('/api/')) return boards(req, env, ctx, url);
    if (url.pathname === '/__perf') return new Response(null, { status: 404 }); // frame-time reports are kept only when the game runs from a computer; the game stops sending after this answer
    return env.ASSETS.fetch(req);
  }
};

// The game's address is browsergp.com. www forwards there. On f1.honkpop.com a visit to one of the pages gets a short page
// that hands the player's saved things (name and its code, laps, settings) to the new address after # (public/move.js);
// everything else there (rooms, leaderboards, counts, files) is still served, so a page opened before the move keeps working.
const HOME = 'browsergp.com', PAGES = new Set(['/', '/index.html', '/leaderboard', '/leaderboard.html', '/privacy', '/privacy.html']);
function movedFrom(req, url) {
  if (url.hostname === 'www.' + HOME) return Response.redirect('https://' + HOME + url.pathname + url.search, 301);
  if (url.hostname !== 'f1.honkpop.com') return null;
  if ((url.pathname === '/admin' || url.pathname.startsWith('/admin/')) && req.method === 'GET' && !req.headers.has('authorization')) return Response.redirect('https://' + HOME + url.pathname + url.search, 301);
  if (req.method !== 'GET' || !PAGES.has(url.pathname)) return null;
  // search engines carry no saved things to hand over, so they get a real permanent move and the new address gets the old one's links
  if (/Googlebot|bingbot|DuckDuckBot|YandexBot|Baiduspider|Applebot/i.test(req.headers.get('user-agent') || '')) return Response.redirect('https://' + HOME + url.pathname + url.search, 301);
  const to = JSON.stringify('https://' + HOME + url.pathname + url.search);
  return new Response(MOVE_PAGE.replace('__TO__', to), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
const MOVE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Browser GP has moved</title>
<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0a0b12;color:#f4f3ef;font:600 18px system-ui,sans-serif}a{color:#ff2a6d}</style></head>
<body><p>Browser GP is now at <a id="go" href="https://browsergp.com/">browsergp.com</a></p>
<script>(() => { const to = __TO__; let tail = '';
  try { const all = {}; let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^(apex|apx)\\./.test(k)) { all[k] = localStorage.getItem(k); n += k.length + all[k].length; } }
    if (n > 200000) for (const k in all) if (k.startsWith('apex.ghost.')) delete all[k];
    if (Object.keys(all).length) { const b = new TextEncoder().encode(JSON.stringify(all)); let s = ''; for (const x of b) s += String.fromCharCode(x); tail = '#move=' + btoa(s).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, ''); } } catch {}
  const a = document.getElementById('go'); if (a) a.href = to; location.replace(to + tail); })();</script>
<noscript><meta http-equiv="refresh" content="0; url=https://browsergp.com/"></noscript></body></html>`;
