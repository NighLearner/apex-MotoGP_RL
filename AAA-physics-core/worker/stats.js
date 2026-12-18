// Anonymous play counts: what the game reports (/t), who has the game open right now (/hb), and the private admin page
// (/admin, opened with the ADMIN_KEY secret). One Durable Object, Stats, keeps the events and the room history in its
// own small database, and the open tabs and live rooms in memory. No names and no addresses are kept: a random id made
// in the browser tells one visitor from another, and the country comes from Cloudflare.
import { DurableObject } from 'cloudflare:workers';
import { tuneAdmin } from './tune.js';
import ADMIN_HTML from './admin.html';
import { cleanChat, POLL_ID, POLL, POLL_OTHER } from '../server/open.mjs';
import SIGNIN_HTML from './signin.html';
import { makeGoogleCheck } from '../server/google.mjs';

const ONLINE_MS = 330000;     // pages check in every 5 minutes
const ROOM_QUIET_MS = 6 * 3600000; // a live room with no news for this long is taken as gone
const MAX_BODY = 1024, HB_BODY = 16384, HB_EVENTS = 40, AGO_MAX = 900000; // a check-in carries up to 40 waiting events, each up to 15 minutes old
const EVENTS = ['visit', 'loaded', 'drive', 'lap', 'finish', 'room_create', 'room_join', 'handle', 'perf', 'leave', 'replay', 'drive_pick', 'app', 'paddock', 'donate', 'social'];
// installing the game as an app (src/install.js): Install pressed, the browser's box answered yes or no, the browser says it
// installed it, the iPhone steps shown, and the first time the game runs as the installed app on a device (by system)
const DONATE_WHY = ['seen', 'open', 'open_full', 'upi_app', 'upi_copy', 'kofi', 'strip', 'strip_go', 'strip_x', 'amt_49', 'amt_99', 'amt_199', 'amt_other'];
const APP_WHY = ['tap', 'yes', 'no', 'installed', 'steps', 'open_ios', 'open_android', 'open_other'];
const SCREENS = ['boot', 'title', 'menu', 'today', 'multi', 'account', 'single', 'setup', 'team', 'board', 'settings', 'intro', 'grid', 'drive', 'pause', 'results', 'replay'];
const DEVICES = ['phone', 'tablet', 'desktop'], MODES = ['solo', 'ai', 'room'], CTLS = ['keys', 'pad', 'touch'];
const SLUG = /^[a-z0-9-]{2,24}$/;

const pick = (v, list) => (list.includes(v) ? v : null);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const num = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? Math.round(v * 1000) / 1000 : null);
const slug = v => (typeof v === 'string' && SLUG.test(v) ? v : null);
const id = v => (typeof v === 'string' && /^[a-z0-9]{8,32}$/.test(v) ? v : null);
const roomCode = v => (typeof v === 'string' && /^[A-Z]{4}$/.test(v) ? v : null);
const country = req => { const c = req.cf && req.cf.country; return typeof c === 'string' && /^[A-Z0-9]{2}$/.test(c) ? c : null; };
export const statsOf = env => env.STATS.get(env.STATS.idFromName('main'));

// requests a minute from one address, counted in this copy of the Worker only; the address is scrambled with a number that
// changes every minute, and nothing is kept past the minute
let rlMinute = 0, rlCounts = new Map(), rlSalt = 0;
function limited(req, bucket, max) {
  const m = Math.floor(Date.now() / 60000);
  if (m !== rlMinute) { rlMinute = m; rlCounts = new Map(); rlSalt = crypto.getRandomValues(new Uint32Array(1))[0]; }
  let h = (0x811c9dc5 ^ rlSalt) >>> 0;
  for (const c of req.headers.get('CF-Connecting-IP') || '') h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const k = bucket + h, n = (rlCounts.get(k) || 0) + 1; rlCounts.set(k, n);
  return n > max;
}

// x-bgp: full = one of the server's own stores is over its allowance for the day (Cloudflare's free plan); see index.js
export const FULL = /exceed|limit|quota|free tier/i; // the day's allowance is used up (an 'overloaded' store is a busy moment that passes, not this)
export const full = () => new Response(JSON.stringify({ error: 'More drivers came today than the server can take. Back tomorrow.' }), { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-bgp': 'full' } });

// POST /t (one event) and POST /hb (still here)
export async function intake(req, env, ctx, kind) {
  const done = status => new Response(null, { status });
  if (req.method !== 'POST') return done(405);
  if (limited(req, kind, kind === 'hb' ? 30 : 120)) return done(429);
  let b; try { const text = await req.text(); if (text.length > (kind === 'hb' ? HB_BODY : MAX_BODY)) return done(400); b = JSON.parse(text); } catch { return done(400); }
  if (!b || typeof b !== 'object') return done(400);
  const vid = id(b.vid), sid = id(b.sid); if (!vid || !sid) return done(400);
  const now = Date.now();
  if (kind === 'hb') { // the answer says whether an update has been announced (x-bgp-soon: seconds until it; src/busy.js)
    const rows = Array.isArray(b.ev) ? b.ev.slice(0, HB_EVENTS).map(e => e && typeof e === 'object' ? rowOf({ ...e, vid, sid, device: b.device }, req, now - (int(e.ago, 0, AGO_MAX) ?? 0)) : null).filter(Boolean) : [];
    let soon = 0, on = 0, drv = 0; try { ({ soon, on, drv } = await statsOf(env).hb({ vid, sid, bye: b.bye === true, screen: pick(b.screen, SCREENS) || 'menu', circuit: slug(b.circuit), mode: pick(b.mode, MODES), room: roomCode(b.room), device: pick(b.device, DEVICES), country: country(req) }, rows)); } catch (e) { console.error('hb', e); if (FULL.test(String(e && e.message))) return full(); }
    return new Response(null, { status: 204, headers: { ...(soon > 0 ? { 'x-bgp-soon': String(soon) } : {}), ...(on > 0 ? { 'x-bgp-on': String(on), 'x-bgp-drv': String(drv || 0) } : {}) } }); // the menu's online count (src/main.js drawOnline)
  }
  const row = rowOf({ ...b, vid, sid }, req, now); if (!row) return done(400);
  // A visit's report is waited for: it is the first thing a visitor's page asks of the server, so on a day when the
  // stores are over their allowance this answer is how the page learns of it at once (src/busy.js).
  if (row[1] === 'visit') { try { await statsOf(env).event(row); } catch (e) { console.error('event', e); if (FULL.test(String(e && e.message))) return full(); } return done(204); }
  ctx.waitUntil(statsOf(env).event(row).catch(e => console.error('event', e)));
  return done(204);
}
// one event as a row of the events table, or null when its kind is unknown
function rowOf(b, req, ts) {
  const type = pick(b.type, EVENTS); if (!type) return null;
  const ref = type === 'visit' && typeof b.ref === 'string' && /^[a-z0-9.-]{1,64}$/i.test(b.ref) ? b.ref.toLowerCase() : null;
  const why = type === 'paddock' ? pick(b.why, ['news','calendar','drivers','teams','watch','race','updates','article','broadcast','video']) : type === 'leave' ? pick(b.why, SCREENS) : type === 'handle' ? pick(b.why, ['code', 'google', 'results', 'board']) : type === 'room_join' ? pick(b.why, ['link', 'code', 'list', 'quick', 'friend', 'sched']) : type === 'replay' ? pick(b.why, ['watch', 'link', 'share', 'clip', 'photo', 'day_watch', 'day_finish', 'day_ghost', 'day_race']) : type === 'visit' ? pick(b.why, ['again']) : type === 'app' ? pick(b.why, APP_WHY) : type === 'donate' ? pick(b.why, DONATE_WHY) : type === 'social' ? pick(b.why, ['discord', 'instagram', 'x']) : null;
  return [ts, type, b.vid, b.sid, slug(b.circuit), slug(b.team), pick(b.mode, MODES), pick(b.device, DEVICES), num(b.time, 0, 36000), int(b.n, 0, 999),
    roomCode(b.room), why, ref, country(req), int(b.fps, 1, 480), int(b.q, 0, 9), pick(b.ctl, CTLS), slug(b.cam)];
}

const enc = new TextEncoder();
const sha = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
// Who is calling: { role: 'owner' | 'viewer', who }. The ADMIN_KEY is always the owner. A Google sign-in session (a random token the Stats object
// holds only as a hash) gets the role its email has on the access list right now, so taking a person off the list cuts them off at once.
async function authed(req, env) {
  const h = req.headers.get('Authorization') || '', got = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!got) return null;
  if (env.ADMIN_KEY) {
    const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(got)), crypto.subtle.digest('SHA-256', enc.encode(env.ADMIN_KEY))]);
    if (crypto.subtle.timingSafeEqual(a, b)) return { role: 'owner', who: 'key' };
  }
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(got)) return null;
  return statsOf(env).session(await sha(got));
}
const SESSION_MS = 30 * 86400000, EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;
const SIGNIN_HEADERS = { ...{ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' },
  // this page only loads Google's sign-in button; the page with the numbers keeps the stricter rules below
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline' https://accounts.google.com/gsi/client; style-src 'unsafe-inline' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
let googleCheck = null, googleFor = '';
const googleOf = env => { const id = env.GOOGLE_CLIENT_ID || ''; if (!id) return null; if (!googleCheck || googleFor !== id) { googleFor = id; googleCheck = makeGoogleCheck(id, env.GOOGLE_KEYS_URL ? async () => (await (await fetch(env.GOOGLE_KEYS_URL)).json()).keys : undefined); } return googleCheck; };
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const json = (v, status = 200) => Response.json(v, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

async function googleSignIn(req, env) { // the sign-in page hands over Google's note; an email on the access list gets a session
    if (limited(req, 'adminlogin', 15)) return json({ error: 'Too many tries' }, 429);
    const check = googleOf(env); if (!check) return json({ error: 'Google sign-in is not set up.' }, 404);
    const text = await req.text(); if (text.length > 4000) return json({ error: 'That request could not be read' }, 400);
    let who; try { const c = await check.claims(JSON.parse(text).credential); who = c.email_verified === true || c.email_verified === 'true' ? String(c.email || '').toLowerCase() : ''; } catch { return json({ error: 'Google did not confirm that sign-in. Try again.' }, 403); }
    if (!who) return json({ error: 'That Google account does not have access.' }, 403);
    // the Stats store also takes every open tab's check-in, so a busy moment can refuse one call: try three times, and say what went wrong
    const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(33)))).replace(/\+/g, '-').replace(/\//g, '_'), h = await sha(token);
    let me = null, err = null;
    for (let i = 0; i < 3; i++) { try { me = await statsOf(env).signIn(who, h, Date.now() + SESSION_MS); err = null; break; } catch (e) { err = e; console.error('admin sign-in', i, e); await new Promise(r => setTimeout(r, 400 * (i + 1))); } }
    if (err) return json({ error: 'Signed in with Google, but the admin could not save the sign-in (' + String(err && err.message || err).slice(0, 140) + '). Try again.' }, 503);
    return me ? json({ token, email: who, role: me.role, days: 30 }) : json({ error: 'That Google account does not have access.' }, 403);
  
}

// /admin (the page: it holds nothing until a key is typed) and /admin/api/* (the numbers, for a caller with the key)
export async function admin(req, env, url) {
  if (url.pathname === '/admin' || url.pathname === '/admin/') return new Response(ADMIN_HTML, { headers: PAGE_HEADERS });
  if (url.pathname === '/admin/signin') return new Response(SIGNIN_HTML.replace('__GOOGLE_ID__', env.GOOGLE_CLIENT_ID || ''), { headers: SIGNIN_HEADERS });
  if (limited(req, 'admin', 120)) return json({ error: 'Too many requests' }, 429);
  if (url.pathname === '/admin/api/google' && req.method === 'POST') return googleSignIn(req, env).catch(e => { console.error('admin google', e); return json({ error: 'Sign-in failed on the server (' + String(e && e.message || e).slice(0, 140) + '). Try again.' }, 500); });
  const me = await authed(req, env);
  if (!me) return json({ error: 'Wrong key' }, 401);
  const api = url.pathname.slice('/admin/api/'.length), now = Date.now();
  // a person added from the People page can look but not change anything: leaderboard laps, announcements and the access list are the owner's
  if (me.role !== 'owner' && req.method !== 'GET') return json({ error: 'Only the owner can do that.' }, 403);
  if (api === 'me') return json({ role: me.role, who: me.who });
  if (api === 'tune' || api === 'tune/new') { if (me.role !== 'owner') return json({ error: 'Only the owner can do that.' }, 403); return tuneAdmin(req, env, url, api); }
  if (api === 'poll') return json(await statsOf(env).pollAdmin());
  if (api === 'signout' && req.method === 'POST') { const g = (req.headers.get('Authorization') || '').slice(7); if (me.who !== 'key') await statsOf(env).endSession(await sha(g)); return json({ ok: true }); }
  if (api === 'people') { // the access list: GET lists it; POST { email, role } adds or changes someone; DELETE ?email= takes someone off. Owner only.
    if (me.role !== 'owner') return json({ error: 'Only the owner can see or change who has access.' }, 403);
    if (req.method === 'GET') return json({ rows: await statsOf(env).people() });
    if (req.method === 'POST') {
      let b; try { b = await req.json(); } catch { return json({ error: 'That request could not be read' }, 400); }
      const email = String(b && b.email || '').trim().toLowerCase(), role = b && b.role === 'owner' ? 'owner' : 'viewer';
      if (!EMAIL.test(email)) return json({ error: 'That does not look like an email address.' }, 400);
      return json({ rows: await statsOf(env).addPerson(email, role, me.who) });
    }
    if (req.method === 'DELETE') { const email = (url.searchParams.get('email') || '').toLowerCase(); return json({ rows: await statsOf(env).removePerson(email) }); }
  }
  if (api === 'live') return json({ now, ...(await statsOf(env).live()) });
  if (api === 'soon' && req.method === 'POST') { // announce an update: ?minutes=5 (0 takes the announcement back). Every open page shows a countdown within a check-in
    const m = +url.searchParams.get('minutes'); if (!(m >= 0 && m <= 60)) return json({ error: 'Minutes from 0 to 60' }, 400);
    return json(await statsOf(env).setSoon(m));
  }
  if (api === 'lap' && req.method === 'POST') { // set one leaderboard lap by hand: ?circuit=monza&handle=name&time=seconds
    const q = url.searchParams, time = +q.get('time'); if (!(time > 20 && time < 1200)) return json({ error: 'Bad time' }, 400);
    return json(await env.BOARD.get(env.BOARD.idFromName('board')).setLap(q.get('circuit') || '', (q.get('handle') || '').toLowerCase(), time));
  }
  if (api === 'seed' && req.method === 'POST') { // made-up drivers' laps for the boards (tools/board/seed.mjs): { rows: [{ circuit, handle, team, time, at }] }, up to 1000 a call
    let b; try { b = await req.json(); } catch { return json({ error: 'That request could not be read' }, 400); }
    if (!b || !Array.isArray(b.rows) || b.rows.length > 1000) return json({ error: 'Up to 1000 rows a call' }, 400);
    return json(await env.BOARD.get(env.BOARD.idFromName('board')).seedLaps(b.rows));
  }
  if (api === 'daily-laps') { // the kept recordings of today's track, for films of every lap at once: ?day=N (today or yesterday)&after=<next>&limit=1..100. Owner only
    if (me.role !== 'owner') return json({ error: 'Only the owner can read the recorded laps.' }, 403);
    const q = url.searchParams, r = await env.BOARD.get(env.BOARD.idFromName('board')).dailyLaps(q.has('day') ? Math.floor(+q.get('day')) : null, int(+(q.get('after') || 0), 0, 1e6) ?? 0, int(+(q.get('limit') || 50), 1, 100) ?? 50);
    return json(r, r.error ? 404 : 200);
  }
  if (api === 'unseed' && req.method === 'POST') return json(await env.BOARD.get(env.BOARD.idFromName('board')).unseed()); // take every made-up lap out again
  if (api === 'events') { // the activity feed, older pages: ?before=<id of the oldest row you have>&type=lap&limit=100
    const q = url.searchParams, type = (q.get('type') || '').replace(/[^a-z_]/g, '').slice(0, 24);
    return json({ rows: await statsOf(env).events(int(+q.get('before'), 1, 2 ** 40) ?? 0, type, int(+q.get('limit'), 1, 200) ?? 100) });
  }
  if (api === 'rooms') return json({ rows: await statsOf(env).roomsBefore(int(+url.searchParams.get('before'), 1, 2 ** 50) ?? 0, int(+url.searchParams.get('limit'), 1, 200) ?? 100) }); // room history, older pages: ?before=<created_at of the oldest row you have>
  if (api === 'rollnow' && req.method === 'POST' && env.SEED_EVENTS === '1') return json(await statsOf(env).rollNow(int(+url.searchParams.get('n'), 1, 1e6) ?? 20000)); // local tests only
  if (api === 'seedevents' && req.method === 'POST' && env.SEED_EVENTS === '1') { const q = url.searchParams; return json(await statsOf(env).seedEvents(int(+q.get('n'), 1, 500000) ?? 1000, +q.get('from'), +q.get('to'))); } // local tests only (.dev.vars)
  if (api === 'summary') {
    // since=all is everything; otherwise at most 31 days back. tz = the viewer's minutes ahead of UTC, for the hour and day columns. top = how long the ranked lists are (default 12).
    const p = url.searchParams.get('since'), top = int(+url.searchParams.get('top'), 5, 100) ?? 0;
    const since = p === 'all' ? 0 : Math.max(now - 31 * 86400000, Math.min(now, Math.floor(+p / 1000) * 1000 || now - 86400000));
    const tz = int(+url.searchParams.get('tz'), -840, 840) ?? 0, step = since && now - since <= 86400000 ? 3600000 : 86400000;
    const [s, board] = await Promise.all([statsOf(env).summary(since, tz, step, top, url.searchParams.get('raw') === '1'), env.BOARD.get(env.BOARD.idFromName('board')).counts().catch(() => null)]);
    return json({ ...s, board });
  }
  return json({ error: 'Not found' }, 404);
}

import { ROLLUP_TABLES, roll, rollCost, rolledUp, rolledSummary } from './rollup.js';
const COLS = 'ts, type, vid, sid, circuit, team, mode, device, time, n, room, why, ref, country, fps, q, ctl, cam';
export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.born = Date.now();
    this.seen = new Map();  // open tabs: sid -> its latest check-in
    this.rooms = new Map(); // live rooms: code -> { id, code, created, updated, state, circuit, players, bots, races, max, joins, country }
    this.cache = new Map();
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, type TEXT NOT NULL, vid TEXT, sid TEXT, circuit TEXT, team TEXT, mode TEXT, device TEXT,
      time REAL, n INTEGER, room TEXT, why TEXT, ref TEXT, country TEXT, fps INTEGER, q INTEGER, ctl TEXT, cam TEXT)`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS events_ts ON events (ts)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, code TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, closed_at INTEGER, circuit TEXT,
      max_players INTEGER NOT NULL DEFAULT 0, joins INTEGER NOT NULL DEFAULT 0, races INTEGER NOT NULL DEFAULT 0, bots INTEGER NOT NULL DEFAULT 0, country TEXT, state TEXT, players INTEGER NOT NULL DEFAULT 0, laps INTEGER)`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS rooms_created ON rooms (created_at)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS votes (vid TEXT NOT NULL, poll TEXT NOT NULL, pick INTEGER NOT NULL, text TEXT, device TEXT, country TEXT, ts INTEGER NOT NULL, PRIMARY KEY (vid, poll))');
    for (const q of ROLLUP_TABLES) this.sql.exec(q);
    this.sql.exec('CREATE TABLE IF NOT EXISTS admins (email TEXT PRIMARY KEY, role TEXT NOT NULL, added_at INTEGER NOT NULL, added_by TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS admin_sessions (h TEXT PRIMARY KEY, email TEXT NOT NULL, exp INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS notes (k TEXT PRIMARY KEY, v INTEGER)'); const soon = [...this.sql.exec("SELECT v FROM notes WHERE k = 'soon'")][0]; this.soon = soon ? soon.v : 0; // when an announced update lands (ms), kept because this object is unloaded when idle
    // Cloudflare drops this object from memory when it has been idle, so the rooms still open are read back from the database
    for (const r of this.all('SELECT * FROM rooms WHERE closed_at IS NULL AND updated_at > ?', Date.now() - ROOM_QUIET_MS))
      this.rooms.set(r.code, { id: r.id, code: r.code, created: r.created_at, updated: r.updated_at, races: r.races, joins: r.joins, max: r.max_players, country: r.country, state: r.state || 'lobby', circuit: r.circuit, players: r.players, bots: r.bots, laps: r.laps });
  }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }

  ticker() { // the news ticker's anonymous part (server/feed.mjs): arrivals by country and finished room races
    const since = Date.now() - 3600e3;
    return { visits: this.all("SELECT ts, country FROM events WHERE type = 'visit' AND ts > ? AND country IS NOT NULL ORDER BY id DESC LIMIT 60", since),
      races: this.all("SELECT ts, circuit FROM events WHERE type = 'finish' AND mode = 'room' AND n = 1 AND ts > ? ORDER BY id DESC LIMIT 4", since) };
  }
  event(row) { this.sql.exec(`INSERT INTO events (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...row); }
  hb(p, rows) { // answers with the seconds until an announced update (0 = none) and how many players have the game open; rows = events that came with it
    if (Array.isArray(rows)) for (const r of rows) this.event(r);
    const now = Date.now();
    if (p.bye) this.seen.delete(p.sid); else this.seen.set(p.sid, { ...p, t: now });
    // the admin's running totals (rollup.js), a few thousand rows at a time
    if (now - (this.rolledAt || 0) > 5000) { this.rolledAt = now; try { roll(this.ctx.storage); } catch (e) { console.log('roll', e.message); } }
    return { soon: Math.max(0, Math.round((this.soon - now) / 1000)), ...this.counts() };
  }
  // open game tabs (one player may have several) and how many of them are on track: the same count the admin's Live page shows
  counts() {
    const now = Date.now(); let on = 0, drv = 0;
    for (const q of this.seen.values()) if (now - q.t < ONLINE_MS) { on++; if (q.screen === 'drive' || q.screen === 'grid' || q.screen === 'pause') drv++; }
    // The open tabs live only in memory, so after a restart (a deploy) the count starts at 0 and takes a full check-in round
    // to fill. Until then the last count saved before the restart (kept once a minute) is the floor.
    if (now - this.born < ONLINE_MS) {
      if (this.before === undefined) { const r = [...this.sql.exec("SELECT v FROM notes WHERE k = 'online'")][0]; try { this.before = r ? JSON.parse(r.v) : null; } catch { this.before = null; } }
      const b = this.before; if (b && now - b.at < ONLINE_MS + 120000) { on = Math.max(on, b.on); drv = Math.max(drv, b.drv); }
    } else if (now - (this.keptAt || 0) > 60000) { this.keptAt = now; this.sql.exec("INSERT INTO notes (k, v) VALUES ('online', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", JSON.stringify({ on, drv, at: now })); }
    return { on, drv };
  }
  // the admin access list and the sign-in sessions (a session is only a hash of a random token, kept 30 days)
  // the results-screen question: one row per visitor and question (a second vote replaces the first)
  vote(vid, pick, text, device, country) {
    this.sql.exec('INSERT OR REPLACE INTO votes (vid, poll, pick, text, device, country, ts) VALUES (?, ?, ?, ?, ?, ?, ?)', vid, POLL_ID, pick, text || null, device || null, country || null, Date.now());
    return this.pollCounts();
  }
  pollCounts() {
    const n = Array(POLL.length + 1).fill(0); let total = 0;
    for (const r of this.sql.exec('SELECT pick, COUNT(*) AS c FROM votes WHERE poll = ? GROUP BY pick', POLL_ID)) { if (r.pick >= 0 && r.pick < n.length) n[r.pick] = r.c; total += r.c; }
    return { poll: POLL_ID, total, n };
  }
  pollAdmin() {
    const dev = {}; for (const r of this.sql.exec('SELECT device, pick, COUNT(*) AS c FROM votes WHERE poll = ? GROUP BY device, pick', POLL_ID)) (dev[r.device || 'unknown'] ||= Array(POLL.length + 1).fill(0))[r.pick] = r.c;
    const text = [...this.sql.exec('SELECT text, device, country, ts FROM votes WHERE poll = ? AND text IS NOT NULL ORDER BY ts DESC LIMIT 200', POLL_ID)];
    const days = [...this.sql.exec("SELECT strftime('%Y-%m-%d', ts / 1000, 'unixepoch', '+330 minutes') AS d, COUNT(*) AS c FROM votes WHERE poll = ? GROUP BY d ORDER BY d", POLL_ID)];
    return { ...this.pollCounts(), options: POLL, dev, text, days };
  }
  signIn(email, hash, exp) {
    const p = this.all('SELECT role FROM admins WHERE email = ?', email)[0]; if (!p) return null;
    this.sql.exec('DELETE FROM admin_sessions WHERE exp < ?', Date.now());
    this.sql.exec('INSERT INTO admin_sessions (h, email, exp) VALUES (?, ?, ?)', hash, email, exp); return { role: p.role };
  }
  session(hash) {
    const r = this.all('SELECT s.email, s.exp, a.role FROM admin_sessions s JOIN admins a ON a.email = s.email WHERE s.h = ?', hash)[0];
    return r && r.exp > Date.now() ? { role: r.role, who: r.email } : null;
  }
  endSession(hash) { this.sql.exec('DELETE FROM admin_sessions WHERE h = ?', hash); }
  people() { return this.all('SELECT email, role, added_at, added_by, (SELECT COUNT(*) FROM admin_sessions s WHERE s.email = admins.email AND s.exp > ?) sessions FROM admins ORDER BY added_at', Date.now()); }
  addPerson(email, role, by) { this.sql.exec('INSERT INTO admins (email, role, added_at, added_by) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET role = excluded.role', email, role, Date.now(), by); return this.people(); }
  removePerson(email) { this.sql.exec('DELETE FROM admins WHERE email = ?', email); this.sql.exec('DELETE FROM admin_sessions WHERE email = ?', email); return this.people(); }
  setSoon(minutes) { this.soon = minutes > 0 ? Date.now() + minutes * 60000 : 0; this.sql.exec("INSERT INTO notes (k, v) VALUES ('soon', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", this.soon); return { soon: this.soon, minutes }; }

  // called by a Room each time it changes: kind = open, join, leave, setup, start, lobby or close; s = the room afterwards
  room(kind, s) {
    if (!s || typeof s.rid !== 'string' || !roomCode(s.code)) return;
    const now = Date.now(); let r = this.rooms.get(s.code);
    if (r && r.id !== s.rid) { this.sql.exec('UPDATE rooms SET closed_at = ? WHERE id = ? AND closed_at IS NULL', now, r.id); r = null; }
    if (!r) { r = { id: s.rid, code: s.code, created: now, races: 0, joins: 0, max: 0, country: s.country || null }; this.rooms.set(s.code, r); }
    Object.assign(r, { updated: now, state: s.state === 'race' ? 'race' : 'lobby', circuit: slug(s.circuit), players: int(s.players, 0, 64) || 0, bots: int(s.bots, 0, 64) || 0, laps: int(s.laps, 1, 99), open: typeof s.open === 'boolean' ? s.open : undefined });
    r.max = Math.max(r.max, r.players); if (kind === 'open' || kind === 'join') r.joins++; if (kind === 'start') r.races++;
    const closing = kind === 'close'; if (closing) this.rooms.delete(s.code);
    this.sql.exec(`INSERT INTO rooms (id, code, created_at, updated_at, closed_at, circuit, max_players, joins, races, bots, country, state, players, laps) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, closed_at = excluded.closed_at, circuit = excluded.circuit, max_players = MAX(rooms.max_players, excluded.max_players),
      joins = MAX(rooms.joins, excluded.joins), races = MAX(rooms.races, excluded.races), bots = MAX(rooms.bots, excluded.bots), state = excluded.state, players = excluded.players, laps = excluded.laps`,
      r.id, r.code, r.created, now, closing ? now : null, r.circuit, r.max, r.joins, r.races, r.bots, r.country, r.state, r.players, r.laps);
  }

  live() {
    const now = Date.now();
    for (const [sid, p] of this.seen) if (now - p.t > ONLINE_MS * 2) this.seen.delete(sid);
    for (const r of [...this.rooms.values()]) if (now - r.updated > ROOM_QUIET_MS) { this.rooms.delete(r.code); this.sql.exec('UPDATE rooms SET closed_at = ? WHERE id = ? AND closed_at IS NULL', r.updated, r.id); }
    const on = [...this.seen.values()].filter(p => now - p.t < ONLINE_MS);
    const count = (list, key) => { const o = {}; for (const p of list) { const k = p[key] ?? 'unknown'; o[k] = (o[k] || 0) + 1; } return o; };
    const driving = on.filter(p => p.screen === 'drive' || p.screen === 'grid' || p.screen === 'pause');
    return {
      online: Math.max(on.length, this.counts().on), visitors: new Set(on.map(p => p.vid)).size, driving: Math.max(driving.length, this.counts().drv), // counts(): the floor after a restart
      screens: count(on, 'screen'), devices: count(on, 'device'), countries: count(on, 'country'), circuits: count(driving, 'circuit'), modes: count(driving, 'mode'),
      rooms: [...this.rooms.values()].sort((a, b) => b.created - a.created),
      feed: this.all('SELECT id, ts, type, substr(vid, 1, 4) who, circuit, team, mode, device, time, n, room, why, country, fps, q FROM events ORDER BY id DESC LIMIT 60'),
      recentRooms: this.all('SELECT id, code, created_at, updated_at, closed_at, circuit, max_players, joins, races, bots, country FROM rooms ORDER BY created_at DESC LIMIT 40'),
    };
  }

  events(before, type, limit) { // admin: the activity feed, a page at a time, newest first
    const where = [], args = []; if (before) { where.push('id < ?'); args.push(before); } if (type) { where.push('type = ?'); args.push(type); }
    return this.all(`SELECT id, ts, type, substr(vid, 1, 4) who, circuit, team, mode, device, time, n, room, why, country, fps, q FROM events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...args, limit);
  }
  roomsBefore(before, limit) { // admin: room history, a page at a time, newest first
    return this.all(`SELECT id, code, created_at, updated_at, closed_at, circuit, max_players, joins, races, bots, country FROM rooms ${before ? 'WHERE created_at < ?' : ''} ORDER BY created_at DESC LIMIT ?`, ...(before ? [before] : []), limit);
  }

  rollNow(n) { const t = Date.now(), left = roll(this.ctx.storage, n); return { left, ms: Date.now() - t, ...rollCost }; }
  seedEvents(n, from, to) { // made-up events for timing the admin page on a local copy (route seedevents, only with SEED_EVENTS=1)
    const T = ['visit', 'loaded', 'drive', 'drive', 'lap', 'lap', 'lap', 'finish', 'leave', 'perf', 'perf', 'room_join', 'room_create', 'handle', 'app', 'donate', 'drive_pick'];
    const pickOf = (a, r) => `(CASE ${r} ${a.map((x, i) => `WHEN ${i} THEN '${x}'`).join(' ')} END)`;
    this.sql.exec(`WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ?), r AS (SELECT abs(random()) a, abs(random()) b, abs(random()) c FROM c)
      INSERT INTO events (${COLS}) SELECT ? + a % ?, ${pickOf(T, 'b % 17')}, 'v' || (c % 60000), 's' || (c % 60000) || '-' || (a % 3),
        ${pickOf(['monza', 'spa', 'suzuka', 'oval', 'yasmarina'], 'a % 5')}, ${pickOf(['ferrari', 'mclaren', 'haas'], 'b % 3')}, ${pickOf(['solo', 'ai', 'room'], 'c % 3')},
        ${pickOf(['desktop', 'phone', 'tablet'], 'a % 3')}, (b % 4000) / 10.0, b % 12, CASE WHEN c % 4 = 0 THEN 'ABCD' END, ${pickOf(['again', 'menu', 'open_ios', 'seen', 'kofi', 'link', 'google'], 'c % 7')},
        ${pickOf(['t.co', 'google', 'instagram'], 'b % 3')}, ${pickOf(['IN', 'US', 'PK', 'BD'], 'c % 4')}, 20 + b % 140, b % 5, ${pickOf(['keys', 'pad', 'touch'], 'a % 3')}, ${pickOf(['chase', 'tv', 'cockpit'], 'c % 3')} FROM r`,
      n, from, Math.max(1, to - from));
    return { n, rows: this.all('SELECT COUNT(*) n FROM events')[0].n };
  }
  summary(since, tz, step, top = 0, raw = false) {
    if (!raw) { // from the running totals when they are up to date (rollup.js), kept a minute; else count the raw events as before
      const rk = `r|${since}|${tz}|${step}|${top}`, rh = this.cache.get(rk); if (rh && Date.now() - rh.at < 60000) return rh.v;
      try { roll(this.ctx.storage, 50000); if (rolledUp(this.sql) === 0) { const v = rolledSummary((q, ...a) => this.all(q, ...a), since, tz, step, top, Date.now()); if (v) { if (this.cache.size > 20) this.cache = new Map(); this.cache.set(rk, { at: Date.now(), v }); return v; } } } catch (e) { console.log('rolled summary', e.message); }
    }
    const key = `${since}|${tz}|${step}|${top}`, hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < (since ? 240000 : 600000)) return hit.v; // a range is counted at most every 4 minutes (all time: 10): counting holds up every player's check-in
    const one = (q, ...a) => this.all(q, ...a)[0] || {}, by = (col, where = '', lim = 12) => (lim = Math.max(lim, top)) &&
      this.all(`SELECT ${col} k, COUNT(DISTINCT vid) n FROM events WHERE ts >= ? AND ${col} IS NOT NULL ${where} GROUP BY ${col} ORDER BY n DESC LIMIT ${lim}`, since);
    const v = {
      since, tz, step, first: one('SELECT MIN(ts) ts FROM events').ts ?? null,
      ...one(`SELECT COUNT(DISTINCT vid) visitors, COUNT(DISTINCT sid) visits,
        COUNT(DISTINCT CASE WHEN type = 'visit' AND n = 1 THEN vid END) fresh,
        COUNT(DISTINCT CASE WHEN type = 'loaded' THEN vid END) loaded, COUNT(DISTINCT CASE WHEN type = 'drive' THEN vid END) drivers,
        COUNT(DISTINCT CASE WHEN type = 'lap' THEN vid END) lappers, COUNT(DISTINCT CASE WHEN type = 'finish' THEN vid END) finishers,
        COUNT(DISTINCT CASE WHEN type = 'drive' AND mode = 'room' THEN vid END) room_drivers,
        SUM(type = 'drive') drives, SUM(type = 'lap') laps, SUM(type = 'lap' AND n = 1) clean_laps, SUM(type = 'finish') finishes, SUM(type = 'finish' AND n = 1) wins,
        SUM(type = 'room_create') creates, COUNT(DISTINCT CASE WHEN type = 'room_join' THEN vid END) joiners, SUM(type = 'room_join' AND why = 'link') link_joins,
        SUM(type = 'drive_pick' AND n = 1) picked_awd, SUM(type = 'drive_pick' AND n = 0) picked_rwd, SUM(type = 'handle') handles, SUM(type = 'handle' AND why = 'google') google_handles, COUNT(DISTINCT country) country_count,
        COUNT(DISTINCT CASE WHEN why = 'day_watch' THEN vid END) daily_viewers,
        COUNT(DISTINCT CASE WHEN type='paddock' THEN vid END) pd_users,
        SUM(type='paddock' AND why='article') pd_articles, SUM(type='paddock' AND why='race') pd_race,
        SUM(type='paddock' AND why IN ('broadcast','video')) pd_watch,
        SUM(type='paddock' AND why='calendar') pd_calendar, SUM(type='paddock' AND why IN ('drivers','teams')) pd_tables,
        SUM(why = 'day_watch') daily_views, SUM(why = 'day_finish') daily_finishes,
        COUNT(DISTINCT CASE WHEN why = 'day_ghost' THEN vid END) daily_ghosts, SUM(why = 'day_race') daily_runs,
        COUNT(DISTINCT CASE WHEN type = 'app' AND why LIKE 'open%' THEN vid END) app_opens, COUNT(DISTINCT CASE WHEN type = 'app' AND why = 'open_ios' THEN vid END) app_ios,
        COUNT(DISTINCT CASE WHEN type = 'app' AND why = 'open_android' THEN vid END) app_android, COUNT(DISTINCT CASE WHEN type = 'app' AND why = 'installed' THEN vid END) app_installed,
        COUNT(DISTINCT CASE WHEN type = 'app' AND why = 'tap' THEN vid END) app_taps, COUNT(DISTINCT CASE WHEN type = 'app' AND why = 'yes' THEN vid END) app_yes, COUNT(DISTINCT CASE WHEN type = 'app' AND why = 'steps' THEN vid END) app_steps,
        SUM(type = 'social' AND why = 'discord') so_discord, SUM(type = 'social' AND why = 'instagram') so_instagram, SUM(type = 'social' AND why = 'x') so_x, COUNT(DISTINCT CASE WHEN type = 'social' THEN vid END) so_people,
        COUNT(DISTINCT CASE WHEN type = 'donate' AND why = 'seen' THEN vid END) don_seen, COUNT(DISTINCT CASE WHEN type = 'donate' AND why LIKE 'open%' THEN vid END) don_open,
        COUNT(DISTINCT CASE WHEN type = 'donate' AND why = 'open_full' THEN vid END) don_full, COUNT(DISTINCT CASE WHEN type = 'donate' AND why LIKE 'upi%' THEN vid END) don_upi,
        COUNT(DISTINCT CASE WHEN type = 'donate' AND why = 'kofi' THEN vid END) don_kofi, COUNT(DISTINCT CASE WHEN type = 'donate' AND why LIKE 'amt%' THEN vid END) don_amt,
        AVG(CASE WHEN type = 'leave' THEN time END) avg_stay, AVG(CASE WHEN type = 'loaded' THEN time END) avg_load FROM events WHERE ts >= ?`, since),
      circuits: this.all(`SELECT circuit k, COUNT(DISTINCT CASE WHEN type = 'drive' THEN vid END) drivers, SUM(type = 'drive') drives, SUM(type = 'lap') laps, SUM(type = 'lap' AND n = 1) clean,
        MIN(CASE WHEN type = 'lap' AND n = 1 THEN time END) best, AVG(CASE WHEN type = 'lap' AND n = 1 THEN time END) avg, SUM(type = 'finish') finishes
        FROM events WHERE ts >= ? AND circuit IS NOT NULL AND type IN ('drive', 'lap', 'finish') GROUP BY circuit ORDER BY drives DESC, laps DESC`, since),
      teams: by('team', "AND type = 'drive'", 11), cams: by('cam', "AND type = 'drive'"), ctls: by('ctl', "AND type = 'drive'"),
      reloads: this.all(`SELECT device k, COUNT(*) n, COUNT(DISTINCT vid) v FROM events WHERE ts >= ? AND type = 'visit' AND why = 'again' GROUP BY device ORDER BY n DESC`, since), // pages the browser reloaded while the game was loading (src/stats.js)
      devices: by('device'), countries: by('country', '', 10), refs: by('ref', "AND type = 'visit'", 8),
      modes: this.all(`SELECT mode k, COUNT(*) n FROM events WHERE ts >= ? AND type = 'drive' AND mode IS NOT NULL GROUP BY mode ORDER BY n DESC`, since),
      // b = the hour or day number in the viewer's time zone
      series: this.all(`SELECT CAST((ts + ?) / ? AS INTEGER) b, COUNT(DISTINCT vid) visitors, SUM(type = 'drive') drives, SUM(type = 'lap') laps FROM events WHERE ts >= ? GROUP BY b ORDER BY b`, tz * 60000, step, since),
      leaves: this.all(`SELECT why k, COUNT(*) n, AVG(time) avg_time FROM events WHERE ts >= ? AND type = 'leave' AND why IS NOT NULL GROUP BY why ORDER BY n DESC`, since),
      stays: this.all(`SELECT CASE WHEN time < 30 THEN 0 WHEN time < 120 THEN 1 WHEN time < 300 THEN 2 WHEN time < 900 THEN 3 ELSE 4 END k, COUNT(*) n FROM events WHERE ts >= ? AND type = 'leave' AND time IS NOT NULL GROUP BY k ORDER BY k`, since),
      loads: this.all(`SELECT CASE WHEN time < 5 THEN 0 WHEN time < 15 THEN 1 WHEN time < 30 THEN 2 WHEN time < 60 THEN 3 ELSE 4 END k, COUNT(*) n FROM events WHERE ts >= ? AND type = 'loaded' AND time IS NOT NULL GROUP BY k ORDER BY k`, since),
      fps: this.all(`SELECT CASE WHEN fps < 30 THEN 0 WHEN fps < 50 THEN 1 WHEN fps < 70 THEN 2 WHEN fps < 110 THEN 3 ELSE 4 END k, COUNT(*) n FROM events WHERE ts >= ? AND type = 'perf' AND fps IS NOT NULL GROUP BY k ORDER BY k`, since),
      fpsRoom: this.all(`SELECT CASE WHEN n <= 2 THEN 0 WHEN n <= 5 THEN 1 WHEN n <= 9 THEN 2 WHEN n <= 14 THEN 3 ELSE 4 END k, COUNT(*) n, AVG(fps) avg, SUM(fps < 30) slow FROM events WHERE ts >= ? AND type = 'perf' AND room IS NOT NULL AND n IS NOT NULL AND fps IS NOT NULL GROUP BY k ORDER BY k`, since),
      fpsBy: this.all(`SELECT device k, COUNT(*) n, AVG(fps) avg FROM events WHERE ts >= ? AND type = 'perf' AND fps IS NOT NULL AND device IS NOT NULL GROUP BY device ORDER BY n DESC`, since),
      quality: this.all(`SELECT q k, COUNT(*) n FROM events WHERE ts >= ? AND type = 'perf' AND q IS NOT NULL GROUP BY q ORDER BY q`, since),
      rooms: one('SELECT COUNT(*) rooms, SUM(max_players >= 2) together, SUM(races) races, SUM(bots > 0) with_ai, MAX(max_players) biggest FROM rooms WHERE created_at >= ?', since),
    };
    if (this.cache.size > 20) this.cache = new Map();
    this.cache.set(key, { at: Date.now(), v });
    return v;
  }
}

// /api/poll: GET = how everyone voted so far (kept 60 s at each Cloudflare location, so a busy results screen costs the store
// little); POST { vid, pick, text } = one visitor's vote, answered with the counts including it
const POLL_KEY = 'https://poll.local/' + POLL_ID;
export async function poll(req, env, ctx) {
  try {
    if (req.method === 'GET') {
      const cache = caches.default, hit = await cache.match(POLL_KEY); if (hit) return hit;
      const res = Response.json(await statsOf(env).pollCounts(), { headers: { 'Cache-Control': 'public, max-age=60' } });
      ctx.waitUntil(cache.put(POLL_KEY, res.clone())); return res;
    }
    if (req.method !== 'POST') return json({ error: 'GET or POST' }, 405);
    if (limited(req, 'poll', 12)) return json({ error: 'Too many tries' }, 429);
    const raw = await req.text(); if (raw.length > 1024) return json({ error: 'Too long' }, 400);
    let b; try { b = JSON.parse(raw); } catch { return json({ error: 'That request could not be read' }, 400); }
    const vid = id(b && b.vid), pick = b && Number.isInteger(b.pick) && b.pick >= 0 && b.pick <= POLL_OTHER ? b.pick : -1;
    if (!vid || pick < 0) return json({ error: 'That vote could not be read' }, 400);
    const text = pick === POLL_OTHER ? cleanChat(b.text) : '';
    if (pick === POLL_OTHER && !text) return json({ error: 'Write a few words (no links)' }, 400);
    const device = ['desktop', 'phone', 'tablet'].includes(b.device) ? b.device : null, country = req.cf && /^[A-Z]{2}$/.test(req.cf.country || '') ? req.cf.country : null;
    const counts = await statsOf(env).vote(vid, pick, text, device, country);
    ctx.waitUntil(caches.default.delete(POLL_KEY));
    return json(counts);
  } catch (e) { console.error('poll', e); if (FULL.test(String(e && e.message))) return full(); return json({ error: 'The vote could not be saved. Try again.' }, 503); }
}
