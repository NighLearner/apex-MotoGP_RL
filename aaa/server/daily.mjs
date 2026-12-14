// Today's track: one circuit for everyone, a new one every day, with its own board that starts empty each day and
// points for the day's ten fastest that add up over the week. The rules, shared by the leaderboard on a computer
// (server/board.mjs), the one on Cloudflare (worker/index.js) and the game itself (src/daily.js), so all three agree on
// which circuit today is.
//
// A day is a UTC day: the track changes at midnight UTC (05:30 in India). The circuits go round in the order of
// ROTATION, long real ones and short made-up ones mixed, starting from DAY0. A week runs Monday to Sunday.
export const ROTATION = ['suzuka', 'oval', 'monaco', 'silverstone', 'paperclip', 'spa', 'cota', 'trioval', 'interlagos', 'zandvoort', 'eight', 'imola', 'redbullring', 'monza',
  'bahrain', 'yasmarina', 'hungaroring', 'catalunya', 'montreal', 'mexico', 'shanghai', 'baku', 'jeddah', 'miami', 'lusail', 'madrid', 'sepang'];
export const DAY0 = 20786; // 29 Nov 2026, the day the first track was set
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]; // for the day's ten fastest, as in a Grand Prix
const DAY = 864e5;
export const dayNow = (ms = Date.now()) => Math.floor(ms / DAY);
export const trackOf = day => ROTATION[(((day - DAY0) % ROTATION.length) + ROTATION.length) % ROTATION.length];
export const endsAt = day => (day + 1) * DAY; // when that day's track gives way to the next, in ms
export const weekFrom = day => day - ((day + 3) % 7); // the Monday of that day's week (day 0, 1 Jan 1970, was a Thursday)

// The week's standings from every daily lap of the week: rows = [{ day, id, handle, time }], one per driver per day.
// Returns [{ handle, points, wins, days }], most points first; wins = days won, days = days in the points.
export function standings(rows) {
  const byDay = new Map(), tot = new Map();
  for (const r of rows) { if (!byDay.has(r.day)) byDay.set(r.day, []); byDay.get(r.day).push(r); }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.time - b.time);
    list.slice(0, POINTS.length).forEach((r, i) => { if (!tot.has(r.id)) tot.set(r.id, { handle: r.handle, points: 0, wins: 0, days: 0 }); const t = tot.get(r.id); t.points += POINTS[i]; t.days++; if (!i) t.wins++; });
  }
  return [...tot.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.handle.localeCompare(b.handle));
}

// A daily recording contains just one car's fixed-rate columns, never account data.
export const LAP_LIMIT = 512000;
export function validLapData(r, time) {
  const n = r?.cols?.[0]?.length;
  return Number.isFinite(time) && time > 20 && time <= 300 && Math.abs(n - 1 - time * 20) <= 1.1 &&
    typeof r.shape === 'string' && /^[a-z0-9]+[.][0-9]{1,7}$/.test(r.shape) &&
    Array.isArray(r.cols) && r.cols.length === 13 &&
    r.cols.every((c, i) => Array.isArray(c) && c.length === n &&
      c.every(v => Number.isInteger(v) && Math.abs(v) <= [5000000,500000,5000000,10000000,7000,7000,4000,5000,500000,1000,20,12,2][i] && (i !== 12 || v === 0 || v === 2)));
}
