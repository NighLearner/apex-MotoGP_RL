// The news ticker along the bottom of the main menu (GET /api/feed): what players did lately, newest first.
// Shared by the local server (server/board.mjs) and the Worker (worker/index.js).
// Names appear only for what the leaderboards already show (a lap, a new handle). Who is online stays private to
// friends (server/friends.mjs), so arrivals and room races are told without names.
export const FEED_MS = 20000, FEED_N = 24, FEED_AGE = 24 * 3600e3;

// board: { laps: [{ handle, circuit, time, at, place }], daily: [{ handle, circuit, time, at, place }], users: [{ handle, at }] } (at = ISO time)
// stats: { visits: [{ ts, country }], races: [{ ts, circuit }] } (ts = ms), or null where there are no counts (the local server)
export function feedItems(board, stats, now) {
  const out = [], ms = at => Date.parse(at) || 0;
  for (const l of board.laps || []) out.push({ at: ms(l.at), k: l.place === 1 ? 'top' : 'pb', who: l.handle, c: l.circuit, time: l.time, place: l.place });
  for (const l of board.daily || []) out.push({ at: ms(l.at), k: 'daily', who: l.handle, c: l.circuit, time: l.time, place: l.place });
  for (const u of board.users || []) out.push({ at: ms(u.at), k: 'new', who: u.handle });
  if (stats) {
    const seen = new Set();
    for (const v of stats.visits || []) { if (!v.country || seen.has(v.country) || seen.size >= 5) continue; seen.add(v.country); out.push({ at: v.ts, k: 'join', cc: v.country }); }
    for (const r of stats.races || []) out.push({ at: r.ts, k: 'race', c: r.circuit });
  }
  return out.filter(x => x.at && now - x.at < FEED_AGE).sort((a, b) => b.at - a.at).slice(0, FEED_N);
}
