import { TRIAL } from './phys.js';
// The player's handle and the shared leaderboard (server/board.mjs). The browser keeps the handle and the key that
// proves it is this player's; with the handle the server keeps the player's best laps, control settings and record.
import './busy.js';
const SLOT = 'apex.account';
// The server answers reads that name no player from a copy it keeps for a few seconds (worker/index.js). After this player's
// own lap such a read must show it, so for WROTE ms (longer than any copy is kept) reads of the boards carry `fresh`, which
// goes past the copy. The time is kept in the browser, so that the leaderboard page opened right after a lap knows of it too.
const WROTE = 90000, MARK = 'apex.wrote'; let wrote = 0; try { wrote = +localStorage.getItem(MARK) || 0; } catch { wrote = 0; }
const mark = () => { wrote = Date.now(); try { localStorage.setItem(MARK, wrote); } catch { /* private window: this tab still knows */ } };
export const fresh = path => path + (Date.now() - wrote < WROTE ? (path.includes('?') ? '&' : '?') + 'fresh=1' : '');
const call = async (path, data, signal) => {
  let r; try { r = await fetch('/api/' + path, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : { signal }); } catch { throw new Error('The leaderboard cannot be reached right now.'); }
  let out = null; try { out = await r.json(); } catch { /* not the leaderboard: a plain web host with no /api */ }
  if (!r.ok || !out) throw new Error((out && out.error) || 'The leaderboard cannot be reached right now.');
  return out;
};
const KEPT = 45000, reads = new Map(); // a read of the boards: its answer, for 45 s; forgotten when this player sends a lap or changes handle
const kept = path => { const now = Date.now(), h = reads.get(path); if (h && now - h.t < KEPT) return h.p; const p = call(fresh(path)); reads.set(path, { t: now, p }); p.catch(() => reads.delete(path)); return p; };
const keep = a => { reads.clear(); try { localStorage.setItem(SLOT, JSON.stringify(a)); } catch { /* private window: the handle lasts until the tab closes */ } held = a; return a; };
let held = null, cfg = null; try { held = JSON.parse(localStorage.getItem(SLOT)); } catch { held = null; }

export const account = {
  get me() { return held && held.handle && held.key ? held : null; },
  // claim a new handle: resolves to { handle, code }; the code is shown to the player once
  async claim(handle) { const r = await call('claim', { handle }); keep({ handle: r.handle, key: r.key }); return r; },
  // what the server offers: { google } = the Google client ID, '' when Google sign-in is not set up
  config: () => cfg || (cfg = call('config').catch(() => ({ google: '' }))),
  // Sign in with Google. credential = what Google's button hands back. Resolves to { handle } when signed in, or to
  // { needHandle: true } when this Google account has no handle yet: call again with the handle the player chooses.
  async google(credential, handle) { const r = await call('google', { credential, handle }); if (r.handle) keep({ handle: r.handle, key: r.key, linked: true }); return r; },
  // tie the handle this browser is signed in with to a Google account, so it can be used on another device without its code
  async link(credential) { const a = this.me, r = await call('google', { credential, handle: a.handle, key: a.key }); return keep({ ...a, linked: true }); },
  // use a handle claimed earlier, with the code it came with
  async signIn(handle, code) { const r = await call('login', { handle, code }); return keep({ handle: r.handle, key: r.key, linked: !!r.linked }); },
  signOut() { try { localStorage.removeItem(SLOT); } catch { /* nothing kept */ } held = null; },
  // send a lap; resolves to { place, of, best } or null when not signed in or the board cannot be reached
  async lap(circuit, team, time, info) { const a = this.me; if (!a || TRIAL) return null; mark(); try { const r = await call('lap', { handle: a.handle, key: a.key, circuit, team, time, info }); reads.clear(); return r; } catch { return null; } },
  // the player's control settings, kept with the handle: prefs(p) saves them, prefs() fetches them; { prefs } (null when
  // none are saved yet), or null when not signed in or the server cannot be reached
  async prefs(p) { const a = this.me; if (!a) return null; try { return await call('prefs', { handle: a.handle, key: a.key, prefs: p }); } catch { return null; } },
  // the player's record, kept with the handle (server/record.mjs): add = what this browser has counted since it last
  // reported, or nothing just to read; { record, since, laps }, or null when not signed in or the server cannot be reached
  async record(add) { const a = this.me; if (!a) return null; try { return await call('record', { handle: a.handle, key: a.key, add }); } catch { return null; } },
  // the fastest laps on a circuit: { laps: [{ handle, team, time, at }], of }, and for a player with a handle
  // me: { place, ...lap } and ahead: { handle, time } (the lap one place better)
  // Both reads are kept for a short while (KEPT): going back and forth between screens and circuits must not ask again.
  board(circuit) { const a = this.me; return kept('board?circuit=' + encodeURIComponent(circuit) + (a ? '&handle=' + encodeURIComponent(a.handle) : '')); },
  // how many laps each circuit's board holds, its fastest and whose it is: { boards: { monza: { of, best, by } } }
  boards: () => kept('boards'),
  // the Player hub (server/players.mjs): every player with a handle by level, with q a part of a handle to look for; one player's profile
  players(q) { const a = this.me; return kept('players?q=' + encodeURIComponent(q || '') + (a ? '&handle=' + encodeURIComponent(a.handle) : '')); },
  player: handle => kept('player?handle=' + encodeURIComponent(handle)),
  // friends (server/friends.mjs): news and where this player is; more = { add | remove | drop: handle }. Throws with the server's words.
  friends(more) { const a = this.me; if (!a) return Promise.resolve(null); return call('friends', { handle: a.handle, key: a.key, ...more }); },
  // ask a friend into this player's room
  invite(to, room, circuit) { const a = this.me; return call('invite', { handle: a.handle, key: a.key, to, room, circuit }); },
  // the open multiplayer rooms (server/open.mjs): { rooms: [{ code, circuit, laps, state, host, players, seats: [team], of }] }
  // now = not from the server's kept copy: right after this player left a room, and when a room is about to be picked from the list
  rooms: now => call('rooms' + (now ? '?fresh=1' : '')),
  // today's track (server/daily.mjs): { day, circuit, ends, now, laps, of }, and me and ahead for a player with a handle
  daily() { const a = this.me; return call(fresh('daily' + (a ? '?handle=' + encodeURIComponent(a.handle) : ''))); },
  // a clean lap on today's track; { place, of, best }, or null with no handle, when the day has turned, or when the server cannot be reached
  async recording(day, lap) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
    try { return await call('daily/recording?' + new URLSearchParams({ day, handle: lap.handle, time: lap.time }), undefined, controller.signal); }
    finally { clearTimeout(timer); }
  },
  async saveRecording(day, time, shape, cols) {
    const a = this.me;
    if (!a || TRIAL) return;
    await call('daily/recording', { handle:a.handle, key:a.key, day, time, shape, cols });
    mark();
  },
  async dailyLap(circuit, team, time) { const a = this.me; if (!a || TRIAL) return null; mark(); try { return await call('daily/lap', { handle: a.handle, key: a.key, circuit, team, time }); } catch { return null; } },
  // this week's points: { from, day, rows: [{ handle, points, wins, days }], of }, and me for a player with a handle
  standings() { const a = this.me; return call(fresh('standings' + (a ? '?handle=' + encodeURIComponent(a.handle) : ''))); }
};
