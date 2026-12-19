// Handles and the shared lap leaderboard. Runs inside the game's own server (see vite.config.js) and keeps everything in
// one JSON file, so it needs no outside service. The same four calls can later be served from proper hosting.
//
//   POST /api/claim  { handle }                         -> { handle, key, code }   409 if the handle is taken
//   POST /api/login  { handle, code }                   -> { handle, key }         use a handle on another device
//   POST /api/lap    { handle, key, circuit, team, time, info? } -> { place, of, best }   keeps a player's best lap per circuit, with how it was driven (open.mjs cleanLapInfo)
//   POST /api/record { handle, key, add? }               -> { record, since, laps }  the player's record, kept with the handle:
//                                                          add = what to add to it ({ races, wins, podiums, rooms, laps, clean, m, s });
//                                                          record = the totals, since = when the handle was claimed,
//                                                          laps = [{ circuit, time, place, of }], the handle's leaderboard laps
//   GET  /api/board?circuit=monza[&handle=name]         -> { laps: [{ handle, team, time, at }], of } the fastest 50; with a handle
//                                                          also me: { place, handle, team, time, at } (that handle's lap, wherever it
//                                                          stands) and ahead: { handle, time } (the lap one place better), when there are such
//   GET  /api/feed                                      -> { items: [...] } the main menu's news ticker, newest first (server/feed.mjs)
//   GET  /api/boards                                    -> { boards: { monza: { of, best, by }, ... } } how many laps each board holds, its fastest and whose it is
//   GET  /api/daily[?handle=name]                       -> { day, circuit, ends, now, laps, of } today's track (server/daily.mjs):
//                                                          its circuit, when it gives way to the next (ends, ms) and the
//                                                          server's clock (now, ms), today's fastest 50 and how many drivers;
//                                                          with a handle also me and ahead, as on /api/board
//   POST /api/daily/lap { handle, key, circuit, team, time } -> { place, of, best, day, circuit } a lap on today's track: keeps the
//                                                          player's best of the day; 409 (with today's circuit) when the
//                                                          circuit is not today's, which is how a browser learns the day has turned
//   GET  /api/standings[?handle=name]                   -> { from, day, rows: [{ handle, points, wins, days }], of } this week's
//                                                          points (Monday to today, today as it stands); with a handle also me: { place, ... }
//   GET  /api/config                                    -> { google }              the Google client ID, '' when not set up
//   POST /api/google { credential }                     -> { handle, key } for a Google account that has a handle,
//                                                          else { needHandle: true }
//   POST /api/google { credential, handle }             -> { handle, key }         claim a handle with a Google account
//   POST /api/google { credential, handle, key }        -> { handle, key, linked } tie a handle already owned to a Google account
// credential = what Google's sign-in button hands the browser (checked in server/google.mjs).
//
// A handle is 3 to 16 letters, digits or underscores; capitals are kept for show but two handles that differ only in
// capitals are the same handle. key = what a browser holds to prove a handle is its own. code = shown once when the handle
// is claimed, to get a key on another device. Only hashes of keys and codes are stored.
// Lap times are reported by the player's browser and are taken on trust: this is a friendly board, not a secure one.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { addRecord } from './record.mjs';
import { playerRow, listPlayers } from './players.mjs';
import { friends, invite } from './friends.mjs';
import { cleanPaints, cleanLapInfo } from './open.mjs';
import { feedItems } from './feed.mjs';
import { dayNow, trackOf, endsAt, weekFrom, standings, validLapData, LAP_LIMIT, TAPE_TOP, REPLAY_TOP } from './daily.mjs';

const HANDLE = /^[A-Za-z0-9_]{3,16}$/, SLUG = /^[a-z0-9-]{2,24}$/, TOP = 50, MAX_KEYS = 5, WRITES_A_MINUTE = 30;
const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const code = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = crypto.randomBytes(10); let s = ''; for (let i = 0; i < 10; i++) s += A[b[i] % A.length] + (i === 4 ? '-' : ''); return s; };

// a player's saved settings: up to 16 short names, each a number, yes/no or a short word; anything else is refused
const cleanPrefs = p => { if (!p || typeof p !== 'object' || Array.isArray(p)) return null; const k = Object.keys(p); if (k.length > 16) return null; const out = {};
  for (const n of k) { const v = p[n]; if (n === 'paint') { if (cleanPaints(v) === null) return null; out[n] = v; continue; } if (!/^[A-Za-z]{1,16}$/.test(n) || !(typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 16))) return null; out[n] = v; } return out; };
// google = { clientId, check } or nothing: check(credential) resolves to the Google account number or throws
export function makeBoard(file, google) {
  let db = { users: {}, laps: {} };
  try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run: empty */ }
  // db.tapes = { day: { id: { time, shape, cols } } }: the recorded best lap of the day's fastest TAPE_TOP drivers, today and yesterday.
  // The older store (db.recordings, one per player, top 10 only) moves across once.
  if (db.recordings) { db.tapes ||= {}; for (const [id, r] of Object.entries(db.recordings)) if (r && r.day) (db.tapes[r.day] ||= {})[id] ||= { time: r.time, shape: r.shape, cols: r.cols }; delete db.recordings; }
  let timer = null;
  const save = () => { if (timer) return; timer = setTimeout(() => { timer = null; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(db)); fs.renameSync(file + '.tmp', file); }, 300); };
  const recent = new Map(); // address -> times of its recent writes
  const tooMany = ip => { const now = Date.now(), list = (recent.get(ip) || []).filter(t => now - t < 60000); list.push(now); recent.set(ip, list); return list.length > WRITES_A_MINUTE; };
  const body = (req, limit = 2000) => new Promise((ok, bad) => { let s = ''; req.on('data', c => { s += c; if (s.length > limit) { bad(new Error('too long')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { bad(e); } }); req.on('error', bad); });
  const send = (res, status, data) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(data)); };
  const owns = (u, key) => !!u && typeof key === 'string' && u.keys.includes(hash(key));
  const board = circuit => Object.values(db.laps[circuit] || {}).sort((a, b) => a.time - b.time);
  const dayLaps = day => Object.values((db.daily || {})[day] || {}).sort((a, b) => a.time - b.time); // db.daily = { day: { id: { handle, team, time, at } } }

  // mounted at /api: req.url is what follows it
  return async function api(req, res) {
    const url = new URL(req.url, 'http://local'), ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '';
    try {
      if (req.method === 'GET' && url.pathname === '/board') {
        const c = url.searchParams.get('circuit') || ''; if (!SLUG.test(c)) return send(res, 400, { error: 'Unknown circuit' });
        const all = board(c), out = { laps: all.slice(0, TOP), of: all.length }, h = String(url.searchParams.get('handle') || '').toLowerCase();
        const k = h ? all.findIndex(l => l.handle.toLowerCase() === h) : -1; if (k >= 0) { out.me = { place: k + 1, ...all[k] }; if (k > 0) out.ahead = { handle: all[k - 1].handle, time: all[k - 1].time }; }
        return send(res, 200, out);
      }
      if (req.method === 'GET' && url.pathname === '/feed') { // the main menu's news ticker (server/feed.mjs); no play counts here, so no anonymous part
        const placeIn = (all, t) => all.filter(l => l.time < t).length + 1, laps = [], day = dayNow(), today = dayLaps(day);
        for (const c in db.laps) for (const l of Object.values(db.laps[c])) laps.push({ circuit: c, handle: l.handle, time: l.time, at: l.at, place: placeIn(Object.values(db.laps[c]), l.time) });
        const newest = (a, n) => a.sort((x, y) => (y.at > x.at) - (y.at < x.at)).slice(0, n);
        return send(res, 200, { now: Date.now(), items: feedItems({ laps: newest(laps, 12), daily: newest(today.map(l => ({ ...l, circuit: trackOf(day), place: placeIn(today, l.time) })), 6), users: newest(Object.values(db.users).map(u => ({ handle: u.handle, at: u.at })), 6) }, null, Date.now()) });
      }
      if (req.method === 'GET' && url.pathname === '/boards') {
        const boards = {}; for (const c in db.laps) { const all = board(c); if (all.length) boards[c] = { of: all.length, best: all[0].time, by: all[0].handle }; }
        return send(res, 200, { boards });
      }
      if (req.method === 'GET' && url.pathname === '/daily/recording') {
        const day = dayNow(), q = url.searchParams, id = (q.get('handle') || '').toLowerCase(), r = db.tapes?.[day]?.[id];
        if (r && +q.get('day') === day && r.time === +q.get('time') && dayLaps(day).slice(0, REPLAY_TOP).some(l => l.handle.toLowerCase() === id && l.time === r.time)) return send(res, 200, { shape:r.shape, cols:r.cols });
        return send(res, 404, { error: 'Lap unavailable.' });
      }
      if (req.method === 'GET' && url.pathname === '/daily') {
        const day = dayNow(), all = dayLaps(day), out = { day, circuit: trackOf(day), ends: endsAt(day), now: Date.now(), laps: all.slice(0, TOP), of: all.length, joined: Object.values(db.users).filter(u => u.at >= new Date(day * 86400000).toISOString()).length }, h = String(url.searchParams.get('handle') || '').toLowerCase();
        out.laps = out.laps.map((l,i) => {
          const r = db.tapes?.[day]?.[l.handle.toLowerCase()];
          return { ...l, replay:i < REPLAY_TOP && r?.time === l.time };
        });
        const k = h ? all.findIndex(l => l.handle.toLowerCase() === h) : -1; if (k >= 0) { out.me = { place: k + 1, ...all[k] }; if (k > 0) out.ahead = { handle: all[k - 1].handle, time: all[k - 1].time }; }
        return send(res, 200, out);
      }
      if (req.method === 'GET' && url.pathname === '/standings') {
        const day = dayNow(), from = weekFrom(day), rows = []; for (let d = from; d <= day; d++) for (const [id, l] of Object.entries((db.daily || {})[d] || {})) rows.push({ day: d, id, handle: l.handle, time: l.time });
        const all = standings(rows), out = { from, day, rows: all.slice(0, TOP), of: all.length }, h = String(url.searchParams.get('handle') || '').toLowerCase(), k = h ? all.findIndex(r => r.handle.toLowerCase() === h) : -1;
        if (k >= 0) out.me = { place: k + 1, ...all[k] };
        return send(res, 200, out);
      }
      if (req.method === 'GET' && (url.pathname === '/players' || url.pathname === '/player')) { // the Player hub: every handle by level, or one player's profile
        const teamOf = id => { let t = '', at = ''; for (const c in db.laps) { const l = db.laps[c][id]; if (l && l.at > at) { at = l.at; t = l.team; } } return t; };
        if (url.pathname === '/players') return send(res, 200, listPlayers(Object.entries(db.users).map(([id, u]) => playerRow(u.handle, u.record, teamOf(id), u.at)), url.searchParams.get('q'), url.searchParams.get('handle')));
        const id = String(url.searchParams.get('handle') || '').toLowerCase(), u = HANDLE.test(id) && db.users[id]; if (!u) return send(res, 404, { error: 'No such player' });
        const laps = []; for (const c in db.laps) { const mine = db.laps[c][id]; if (mine) { const all = Object.values(db.laps[c]); laps.push({ circuit: c, time: mine.time, team: mine.team, place: all.filter(l => l.time < mine.time).length + 1, of: all.length }); } }
        return send(res, 200, { ...playerRow(u.handle, u.record, teamOf(id), u.at), best: laps.sort((a, b) => a.place - b.place) });
      }
      if (req.method === 'GET' && url.pathname === '/config') return send(res, 200, { google: google ? google.clientId : '' });
      if (req.method !== 'POST') return send(res, 404, { error: 'Not found' });
      if (url.pathname === '/friends' || url.pathname === '/invite') { // friends and invites (server/friends.mjs); the same as worker/index.js
        const b = await body(req), name = String(b.handle || '').trim(), id = name.toLowerCase(), u = HANDLE.test(name) ? db.users[id] : null;
        if (!owns(u, b.key)) return send(res, 403, { error: 'Sign in again.' });
        if ((url.pathname === '/invite' || b.add !== undefined || b.remove !== undefined) && tooMany(ip)) return send(res, 429, { error: 'Too many tries. Wait a minute.' });
        db.friends = db.friends || {}; db.invites = db.invites || {};
        const F = db.friends, I = db.invites, teamOf = who => { let t = '', at = ''; for (const c in db.laps) { const l = db.laps[c][who]; if (l && l.at > at) { at = l.at; t = l.team; } } return t; };
        const store = {
          user: who => db.users[who] || null, added: who => Object.keys(F[who] || {}), addedMe: who => Object.keys(F).filter(a => F[a][who]),
          add: (a, x, at) => { (F[a] = F[a] || {})[x] = F[a][x] || at; }, remove: (a, x) => { if (F[a]) delete F[a][x]; if (F[x]) delete F[x][a]; },
          seen: (who, ms, w) => { db.users[who].seen = ms; db.users[who].where = w; }, invites: who => Object.entries(I[who] || {}).map(([from, v]) => ({ from, ...v })),
          invite: (to, from, room, circuit, at) => { (I[to] = I[to] || {})[from] = { room, circuit, at }; }, drop: (to, from) => { if (I[to]) delete I[to][from]; }, team: teamOf
        };
        const [status, out] = (url.pathname === '/friends' ? friends : invite)(store, id, b, Date.now()); save(); return send(res, status, out);
      }
      if (tooMany(ip)) return send(res, 429, { error: 'Too many tries. Wait a minute.' });
      const b = await body(req, url.pathname === '/daily/recording' ? LAP_LIMIT : 2000);
      if (url.pathname === '/google') {
        if (!google) return send(res, 404, { error: 'Google sign-in is not set up.' });
        let gid; try { gid = hash('google:' + await google.check(b.credential)); } catch { return send(res, 403, { error: 'Google did not confirm that sign-in. Try again.' }); }
        const mine = Object.values(db.users).find(x => x.google === gid), newKey = x => { const key = crypto.randomBytes(24).toString('hex'); x.keys = [...x.keys, hash(key)].slice(-MAX_KEYS); save(); return key; };
        const want = String(b.handle || '').trim(), had = db.users[want.toLowerCase()];
        if (b.key) { // signed in with a handle already: tie it to this Google account
          if (!owns(had, b.key)) return send(res, 403, { error: 'Sign in again.' });
          if (mine && mine !== had) return send(res, 409, { error: 'That Google account already has the handle ' + mine.handle + '.' });
          had.google = gid; save(); return send(res, 200, { handle: had.handle, key: b.key, linked: true });
        }
        if (mine) return send(res, 200, { handle: mine.handle, key: newKey(mine), linked: true });
        if (!want) return send(res, 200, { needHandle: true });
        if (!HANDLE.test(want)) return send(res, 400, { error: 'A handle is 3 to 16 letters, digits or underscores.' });
        if (had) return send(res, 409, { error: 'That handle is taken.' });
        const u = db.users[want.toLowerCase()] = { handle: want, keys: [], code: null, google: gid, at: new Date().toISOString() };
        return send(res, 200, { handle: want, key: newKey(u), linked: true });
      }
      const name = String(b.handle || '').trim(), id = name.toLowerCase(), u = db.users[id];
      if (!HANDLE.test(name)) return send(res, 400, { error: 'A handle is 3 to 16 letters, digits or underscores.' });
      if (url.pathname === '/claim') {
        if (u) return send(res, 409, { error: 'That handle is taken.' });
        const key = crypto.randomBytes(24).toString('hex'), c = code();
        db.users[id] = { handle: name, keys: [hash(key)], code: hash(c), at: new Date().toISOString() }; save();
        return send(res, 200, { handle: name, key, code: c });
      }
      if (url.pathname === '/login') {
        if (!u || u.code !== hash(String(b.code || '').trim().toUpperCase())) return send(res, 403, { error: 'That handle and code do not match.' });
        const key = crypto.randomBytes(24).toString('hex'); u.keys = [...u.keys, hash(key)].slice(-MAX_KEYS); save();
        return send(res, 200, { handle: u.handle, key, linked: !!u.google });
      }
      if (url.pathname === '/prefs') { // the player's control settings, kept with the handle; no `prefs` = read them
        if (!owns(u, b.key)) return send(res, 403, { error: 'Sign in again.' });
        if (b.prefs === undefined || b.prefs === null) return send(res, 200, { prefs: u.prefs || null });
        const p = cleanPrefs(b.prefs); if (!p) return send(res, 400, { error: 'Those settings could not be read.' });
        u.prefs = p; save(); return send(res, 200, { prefs: p });
      }
      if (url.pathname === '/record') { // the player's record, kept with the handle; `add` = what this browser has counted since it last reported
        if (!owns(u, b.key)) return send(res, 403, { error: 'Sign in again.' });
        if (b.add) { u.record = addRecord(u.record, b.add); save(); }
        const laps = []; for (const c in db.laps) { const mine = db.laps[c][id]; if (mine) { const all = Object.values(db.laps[c]); laps.push({ circuit: c, time: mine.time, place: all.filter(l => l.time < mine.time).length + 1, of: all.length }); } }
        return send(res, 200, { record: addRecord(u.record), since: u.at, laps });
      }
      if (url.pathname === '/daily/recording') {
        if (!owns(u, b.key)) return send(res, 403, { error: 'Sign in again.' });
        const day = dayNow(), mine = db.daily?.[day]?.[id];
        if (b.day !== day || !mine || mine.time !== b.time || dayLaps(day).filter(l => l.time < b.time).length >= TAPE_TOP || !validLapData(b,b.time)) return send(res,409,{ error:'Lap unavailable.' });
        const tapes = db.tapes ||= {};
        for (const k of Object.keys(tapes)) if (+k < day - 1) delete tapes[k];
        (tapes[day] ||= {})[id] = { time:b.time, shape:b.shape, cols:b.cols };
        save(); return send(res,200,{ ok:true });
      }
      if (url.pathname === '/daily/lap') { // a lap on today's track: the player's best of the day
        if (!owns(u, b.key)) return send(res, 403, { error: 'Sign in again.' });
        const day = dayNow(), c = trackOf(day), team = String(b.team || ''), time = +b.time;
        if (String(b.circuit || '') !== c) return send(res, 409, { error: 'Today\'s track has changed.', day, circuit: c });
        if ((team && !SLUG.test(team)) || !(time > 20 && time < 3600)) return send(res, 400, { error: 'That lap could not be read.' });
        const days = db.daily || (db.daily = {}), laps = days[day] || (days[day] = {}), had = laps[id];
        for (const d in days) if (+d < day - 60) delete days[d]; // two months of days are kept
        if (!had || time < had.time) { laps[id] = { handle: u.handle, team, time: Math.round(time * 1000) / 1000, at: new Date().toISOString() }; save(); }
        const all = dayLaps(day); return send(res, 200, { place: all.findIndex(l => l.handle === u.handle) + 1, of: all.length, best: laps[id].time, day, circuit: c });
      }
      if (url.pathname === '/lap') {
        if (!owns(u, b.key)) return send(res, 403, { error: 'Sign in again.' });
        const c = String(b.circuit || ''), team = String(b.team || ''), time = +b.time;
        if (!SLUG.test(c) || (team && !SLUG.test(team)) || !(time > 20 && time < 3600)) return send(res, 400, { error: 'That lap could not be read.' });
        const laps = db.laps[c] || (db.laps[c] = {}), had = laps[id];
        if (!had || time < had.time) { const info = cleanLapInfo(b.info, Math.round(time * 1000) / 1000); laps[id] = { handle: u.handle, team, time: Math.round(time * 1000) / 1000, at: new Date().toISOString(), ...(info ? { info } : {}) }; save(); }
        const all = board(c); return send(res, 200, { place: all.findIndex(l => l.handle === u.handle) + 1, of: all.length, best: laps[id].time });
      }
      return send(res, 404, { error: 'Not found' });
    } catch { return send(res, 400, { error: 'That request could not be read.' }); }
  };
}
