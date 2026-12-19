// Friends and invites (the Player hub's Friends tab, the room's Invite friends list). Shared by the local server
// (server/board.mjs) and the Worker (worker/index.js), each handing in a store with the same few calls.
// Adding a player is one row (a added b); two rows, one each way, make them friends. Only friends see each other's
// online state and room, and only friends can invite each other. A browser reports where its player is each time it
// asks for news (every POLL ms while on a menu screen), so a player is online for ONLINE_MS after their last ask.
import { playerRow } from './players.mjs';
export const POLL = 20000, ONLINE_MS = 60000, INVITE_MS = 180000, INVITE_GAP = 20000, MAX_FRIENDS = 200;
const HANDLE = /^[A-Za-z0-9_]{3,16}$/, ROOM = /^[A-Z]{4}$/, SLUG = /^[a-z0-9-]{2,24}$/;
const PLACES = ['menu', 'room', 'race'];

// where a player is, as a browser reports it: on the menus, in a room's lobby (room = its code, open = a public room), or racing
export function cleanWhere(w) {
  if (!w || typeof w !== 'object') return null;
  const s = PLACES.includes(w.s) ? w.s : 'menu', room = typeof w.room === 'string' && ROOM.test(w.room) ? w.room : '';
  return { s, room: s === 'menu' ? '' : room, open: !!(w.open && room && s === 'room') };
}

// store: user(id) -> { handle, record, at, seen, where } | null; added(id) -> ids this player added; addedMe(id) -> ids
// that added this player; add(a, b, at); remove(a, b) (both ways); seen(id, ms, where); invites(id) -> [{ from, room, circuit, at }];
// invite(to, from, room, circuit, at); drop(to, from); team(id) -> the team of the player's newest leaderboard lap.
export function news(store, me, now) {
  const mine = new Set(store.added(me)), theirs = new Set(store.addedMe(me)), out = { friends: [], requests: [], sent: [], invites: [], poll: POLL };
  for (const id of mine) {
    const u = store.user(id); if (!u) continue;
    if (!theirs.has(id)) { out.sent.push(u.handle); continue; }
    const on = !!u.seen && now - u.seen < ONLINE_MS, w = on && u.where ? u.where : null, row = playerRow(u.handle, u.record, store.team(id), u.at);
    out.friends.push({ handle: u.handle, team: row.team, level: row.level, online: on, s: w ? w.s : '', room: w && w.open ? w.room : '', seen: u.seen || 0 });
  }
  for (const id of theirs) if (!mine.has(id)) { const u = store.user(id); if (u) out.requests.push(u.handle); }
  for (const v of store.invites(me)) {
    if (now - v.at > INVITE_MS || !mine.has(v.from) || !theirs.has(v.from)) { store.drop(me, v.from); continue; }
    const u = store.user(v.from); if (u) out.invites.push({ from: u.handle, room: v.room, circuit: v.circuit, at: v.at });
  }
  out.friends.sort((a, b) => (b.online - a.online) || a.handle.localeCompare(b.handle));
  return out;
}

// POST /api/friends { handle, key, where?, add?, remove?, drop? } (the key already checked) -> [status, answer]
// add: a handle to add (or to accept a request from); remove: a handle to unfriend, or a request to turn down; drop: an invite's sender, once answered
export function friends(store, me, b, now) {
  const where = cleanWhere(b.where); if (where) store.seen(me, now, where);
  const name = v => (typeof v === 'string' && HANDLE.test(v.trim()) ? v.trim().toLowerCase() : null);
  if (b.add !== undefined) {
    const id = name(b.add); if (!id || !store.user(id)) return [404, { error: 'No player has that handle.' }];
    if (id === me) return [400, { error: 'That is your own handle.' }];
    if (store.added(me).length >= MAX_FRIENDS) return [400, { error: `You can add up to ${MAX_FRIENDS} players.` }];
    store.add(me, id, new Date(now).toISOString());
  }
  if (b.remove !== undefined) { const id = name(b.remove); if (id) { store.remove(me, id); store.drop(me, id); store.drop(id, me); } }
  if (b.drop !== undefined) { const id = name(b.drop); if (id) store.drop(me, id); }
  return [200, news(store, me, now)];
}

// POST /api/invite { handle, key, to, room, circuit } -> [status, answer]: a friend asked into this player's room
export function invite(store, me, b, now) {
  const to = typeof b.to === 'string' && HANDLE.test(b.to.trim()) ? b.to.trim().toLowerCase() : null;
  if (!to || !store.added(me).includes(to) || !store.addedMe(me).includes(to)) return [403, { error: 'You can invite friends only: both of you add each other first.' }];
  if (typeof b.room !== 'string' || !ROOM.test(b.room)) return [400, { error: 'That room code could not be read.' }];
  const had = store.invites(to).find(v => v.from === me); if (had && had.room === b.room && now - had.at < INVITE_GAP) return [429, { error: 'Invited already. Wait a few seconds.' }];
  store.invite(to, me, b.room, typeof b.circuit === 'string' && SLUG.test(b.circuit) ? b.circuit : '', now);
  return [200, { ok: true }];
}
