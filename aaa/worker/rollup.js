// Running totals for the admin page. Counting the raw events table for a range takes about 25 s a day of traffic, and
// the Stats store does nothing else meanwhile (players' check-ins wait). So new events are added up as they come, a few
// thousand rows at a time, into small tables, and the admin's summary reads those.
//   agg    (b = half hour, k = what, n)          sums: drives, laps, histogram buckets, per circuit ...
//   seen   (g, b, id = vid, f = flags)           one row per visitor per half hour (g 0) and per India day (g 1)
//   sess   (g, b, sid)                            the same for game tabs ("visits")
//   picks  (g, k, b, id = vid)                    visitor by team, camera, controls, device, country, referrer, circuit
// A visitor in two half hours (or days) has two rows, so unique counts over a range are COUNT(DISTINCT id).
// Day rows use India days (UTC+5:30); a viewer in another time zone gets the raw count instead.
// mark (notes 'roll') = the last events.id already added. Half-hour rows older than 3 days are dropped.
const HALF = 1800000, DAY = 86400000, IST = 330, IST_MS = IST * 60000;
const D = `((ts + ${IST_MS}) / ${DAY})`, H = `(ts / ${HALF})`;

export const ROLLUP_TABLES = [
  'CREATE TABLE IF NOT EXISTS agg (b INTEGER NOT NULL, k TEXT NOT NULL, n REAL NOT NULL, PRIMARY KEY (b, k)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS seen (g INTEGER NOT NULL, b INTEGER NOT NULL, id TEXT NOT NULL, f INTEGER NOT NULL, PRIMARY KEY (g, b, id)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS sess (g INTEGER NOT NULL, b INTEGER NOT NULL, id TEXT NOT NULL, PRIMARY KEY (g, b, id)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS picks (g INTEGER NOT NULL, k TEXT NOT NULL, b INTEGER NOT NULL, id TEXT NOT NULL, PRIMARY KEY (g, k, b, id)) WITHOUT ROWID',
];

// the visitor flags; each is a condition on one event row
const FLAGS = [
  ["type = 'visit' AND n = 1", 'fresh'], ["type = 'loaded'", 'loaded'], ["type = 'drive'", 'drivers'], ["type = 'lap'", 'lappers'], ["type = 'finish'", 'finishers'],
  ["type = 'drive' AND mode = 'room'", 'room_drivers'], ["type = 'room_join'", 'joiners'],
  ["type = 'app' AND why LIKE 'open%'", 'app_opens'], ["type = 'app' AND why = 'open_ios'", 'app_ios'], ["type = 'app' AND why = 'open_android'", 'app_android'],
  ["type = 'app' AND why = 'installed'", 'app_installed'], ["type = 'app' AND why = 'tap'", 'app_taps'], ["type = 'app' AND why = 'yes'", 'app_yes'], ["type = 'app' AND why = 'steps'", 'app_steps'],
  ["type = 'donate' AND why = 'seen'", 'don_seen'], ["type = 'donate' AND why LIKE 'open%'", 'don_open'], ["type = 'donate' AND why = 'open_full'", 'don_full'],
  ["type = 'donate' AND why LIKE 'upi%'", 'don_upi'], ["type = 'donate' AND why = 'kofi'", 'don_kofi'],
  // Append only. Existing visitor records store the earlier flags at fixed bit positions.
  ["type = 'paddock'", 'pd_users'], ["why = 'day_watch'", 'daily_viewers'], ["why = 'day_ghost'", 'daily_ghosts'],
  ["type = 'donate' AND why LIKE 'amt%'", 'don_amt'], ["type = 'social'", 'so_people'],
];
const FBITS = FLAGS.map(([c], i) => `(MAX(CASE WHEN ${c} THEN 1 ELSE 0 END) << ${i})`).join(' | ');

// sums: [key expression, value expression, condition]
const SUMS = [
  ["'engage:' || why", 'COUNT(*)', "(type = 'paddock' OR type = 'replay') AND why IS NOT NULL"], ["'social:' || why", 'COUNT(*)', "type = 'social' AND why IS NOT NULL"],
  ["'drives'", 'COUNT(*)', "type = 'drive'"], ["'laps'", 'COUNT(*)', "type = 'lap'"], ["'clean_laps'", 'COUNT(*)', "type = 'lap' AND n = 1"],
  ["'finishes'", 'COUNT(*)', "type = 'finish'"], ["'wins'", 'COUNT(*)', "type = 'finish' AND n = 1"], ["'creates'", 'COUNT(*)', "type = 'room_create'"],
  ["'link_joins'", 'COUNT(*)', "type = 'room_join' AND why = 'link'"], ["'picked_awd'", 'COUNT(*)', "type = 'drive_pick' AND n = 1"], ["'picked_rwd'", 'COUNT(*)', "type = 'drive_pick' AND n = 0"],
  ["'handles'", 'COUNT(*)', "type = 'handle'"], ["'google_handles'", 'COUNT(*)', "type = 'handle' AND why = 'google'"],
  ["'stay_s'", 'SUM(time)', "type = 'leave' AND time IS NOT NULL"], ["'stay_n'", 'COUNT(*)', "type = 'leave' AND time IS NOT NULL"],
  ["'load_s'", 'SUM(time)', "type = 'loaded' AND time IS NOT NULL"], ["'load_n'", 'COUNT(*)', "type = 'loaded' AND time IS NOT NULL"],
  ["'c:' || circuit || ':drives'", 'COUNT(*)', "circuit IS NOT NULL AND type = 'drive'"], ["'c:' || circuit || ':laps'", 'COUNT(*)', "circuit IS NOT NULL AND type = 'lap'"],
  ["'c:' || circuit || ':clean'", 'COUNT(*)', "circuit IS NOT NULL AND type = 'lap' AND n = 1"], ["'c:' || circuit || ':finishes'", 'COUNT(*)', "circuit IS NOT NULL AND type = 'finish'"],
  ["'c:' || circuit || ':cs'", 'SUM(time)', "circuit IS NOT NULL AND type = 'lap' AND n = 1 AND time IS NOT NULL"], ["'c:' || circuit || ':cn'", 'COUNT(*)', "circuit IS NOT NULL AND type = 'lap' AND n = 1 AND time IS NOT NULL"],
  ["'c:' || circuit || ':best'", 'MIN(time)', "circuit IS NOT NULL AND type = 'lap' AND n = 1 AND time IS NOT NULL"],
  ["'rl:' || device", 'COUNT(*)', "type = 'visit' AND why = 'again' AND device IS NOT NULL"], ["'rl:'", 'COUNT(*)', "type = 'visit' AND why = 'again' AND device IS NULL"],
  ["'mode:' || mode", 'COUNT(*)', "type = 'drive' AND mode IS NOT NULL"],
  ["'lv:' || why || ':n'", 'COUNT(*)', "type = 'leave' AND why IS NOT NULL"], ["'lv:' || why || ':ts'", 'SUM(time)', "type = 'leave' AND why IS NOT NULL AND time IS NOT NULL"], ["'lv:' || why || ':tn'", 'COUNT(*)', "type = 'leave' AND why IS NOT NULL AND time IS NOT NULL"],
  ["'st:' || (CASE WHEN time < 30 THEN 0 WHEN time < 120 THEN 1 WHEN time < 300 THEN 2 WHEN time < 900 THEN 3 ELSE 4 END)", 'COUNT(*)', "type = 'leave' AND time IS NOT NULL"],
  ["'ld:' || (CASE WHEN time < 5 THEN 0 WHEN time < 15 THEN 1 WHEN time < 30 THEN 2 WHEN time < 60 THEN 3 ELSE 4 END)", 'COUNT(*)', "type = 'loaded' AND time IS NOT NULL"],
  ["'fps:' || (CASE WHEN fps < 30 THEN 0 WHEN fps < 50 THEN 1 WHEN fps < 70 THEN 2 WHEN fps < 110 THEN 3 ELSE 4 END)", 'COUNT(*)', "type = 'perf' AND fps IS NOT NULL"],
  ...[['n', 'COUNT(*)'], ['fs', 'SUM(fps)'], ['sl', 'SUM(fps < 30)']].map(([s, v]) => [`'fr:' || (CASE WHEN n <= 2 THEN 0 WHEN n <= 5 THEN 1 WHEN n <= 9 THEN 2 WHEN n <= 14 THEN 3 ELSE 4 END) || ':${s}'`, v, "type = 'perf' AND room IS NOT NULL AND n IS NOT NULL AND fps IS NOT NULL"]),
  ["'fb:' || device || ':n'", 'COUNT(*)', "type = 'perf' AND fps IS NOT NULL AND device IS NOT NULL"], ["'fb:' || device || ':fs'", 'SUM(fps)', "type = 'perf' AND fps IS NOT NULL AND device IS NOT NULL"],
  ["'q:' || q", 'COUNT(*)', "type = 'perf' AND q IS NOT NULL"],
];
// visitor by something: [key expression, condition]
const PICKS = [
  ["'team:' || team", "type = 'drive' AND team IS NOT NULL"], ["'cam:' || cam", "type = 'drive' AND cam IS NOT NULL"], ["'ctl:' || ctl", "type = 'drive' AND ctl IS NOT NULL"],
  ["'dev:' || device", 'device IS NOT NULL'], ["'cty:' || country", 'country IS NOT NULL'], ["'ref:' || ref", "type = 'visit' AND ref IS NOT NULL"],
  ["'cdrv:' || circuit", "type = 'drive' AND circuit IS NOT NULL"], ["'rlv:' || coalesce(device, '')", "type = 'visit' AND why = 'again'"],
];

const R = 'id > ?1 AND id <= ?2';
const STEPS = [
  ...SUMS.map(([k, v, c]) => `INSERT INTO agg (b, k, n) SELECT ${H}, ${k}, ${v} FROM events WHERE ${R} AND ${c} GROUP BY 1, 2
    ON CONFLICT (b, k) DO UPDATE SET n = CASE WHEN agg.k LIKE '%:best' THEN min(agg.n, excluded.n) ELSE agg.n + excluded.n END`),
  ...[[0, H], [1, D]].flatMap(([g, b]) => [
    `INSERT INTO seen (g, b, id, f) SELECT ${g}, ${b}, vid, ${FBITS} FROM events WHERE ${R} AND vid IS NOT NULL GROUP BY 2, 3 ON CONFLICT (g, b, id) DO UPDATE SET f = seen.f | excluded.f`,
    `INSERT OR IGNORE INTO sess (g, b, id) SELECT DISTINCT ${g}, ${b}, sid FROM events WHERE ${R} AND sid IS NOT NULL`,
    ...PICKS.map(([k, c]) => `INSERT OR IGNORE INTO picks (g, k, b, id) SELECT DISTINCT ${g}, ${k}, ${b}, vid FROM events WHERE ${R} AND vid IS NOT NULL AND ${c}`),
  ]),
];

// add events after the mark, at most `most` rows; returns how many are still waiting
// rows the last roll read and wrote (Cloudflare bills SQLite by rows; the local test route reports them)
export const rollCost = { read: 0, written: 0 };
let cleanedAt = 0;
export function roll(storage, most = 20000) {
  const sql = storage.sql; rollCost.read = rollCost.written = 0;
  const run = (q, ...a) => { const c = sql.exec(q, ...a), rows = [...c]; rollCost.read += c.rowsRead; rollCost.written += c.rowsWritten; return rows; };
  const mark = run("SELECT v FROM notes WHERE k = 'roll'")[0]?.v ?? 0, top = run('SELECT MAX(id) m FROM events')[0]?.m ?? 0;
  if (top <= mark) return 0;
  const to = Math.min(top, mark + most);
  storage.transactionSync(() => {
    for (const q of STEPS) run(q, mark, to);
    run("INSERT INTO notes (k, v) VALUES ('roll', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", to);
  });
  // Dropping old half-hour rows reads the whole picks table (its key starts with k, not b), so it runs once an hour, not
  // on every roll: every 5 s it read about a billion rows an hour (14 Dec 2026).
  if (Date.now() - cleanedAt > 3600000) {
    cleanedAt = Date.now();
    const cut = Math.floor((Date.now() - 3 * DAY) / HALF);
    for (const t of ['seen', 'sess']) run(`DELETE FROM ${t} WHERE g = 0 AND b < ?`, cut);
    run('DELETE FROM picks WHERE g = 0 AND b < ?', cut);
  }
  return top - to;
}
export const rolledUp = sql => { const m = [...sql.exec("SELECT v FROM notes WHERE k = 'roll'")][0]?.v ?? 0, t = [...sql.exec('SELECT MAX(id) m FROM events')][0]?.m ?? 0; return t - m; };

// the admin summary from the totals; null when they cannot answer it (another time zone, or still catching up)
export function rolledSummary(all, since, tz, step, top, now) {
  if (tz !== IST) return null;
  const dayStart = since === 0 || (since + IST_MS) % DAY === 0; // the range starts at an India midnight: day rows
  const g = dayStart ? 1 : 0, b0 = since === 0 ? -1e9 : dayStart ? (since + IST_MS) / DAY : Math.floor(since / HALF), h0 = since === 0 ? -1e9 : Math.floor(since / HALF);
  const one = (q, ...a) => all(q, ...a)[0] || {};
  const S = new Map(all('SELECT k, SUM(n) n FROM agg WHERE b >= ? AND k NOT LIKE ? GROUP BY k', h0, '%:best').map(r => [r.k, r.n]));
  const best = new Map(all("SELECT k, MIN(n) n FROM agg WHERE b >= ? AND k LIKE '%:best' GROUP BY k", h0).map(r => [r.k, r.n]));
  const s = k => S.get(k) || 0, lim = l => Math.max(l, top);
  const flags = one(`SELECT COUNT(DISTINCT id) visitors, ${FLAGS.map(([, n], i) => `COUNT(DISTINCT CASE WHEN f & ${1 << i} THEN id END) ${n}`).join(', ')} FROM seen WHERE g = ? AND b >= ?`, g, b0);
  const pick = (p, l) => all(`SELECT substr(k, ${p.length + 1}) k, COUNT(DISTINCT id) n FROM picks WHERE g = ? AND k >= ? AND k < ? AND b >= ? GROUP BY k ORDER BY n DESC LIMIT ${l}`, g, p, p + '￿', b0);
  const keys = p => [...S.keys()].filter(k => k.startsWith(p));
  const avg = (a, b) => (s(b) ? s(a) / s(b) : null);
  const cdrv = new Map(pick('cdrv:', 1e6).map(r => [r.k, r.n]));
  const circs = [...new Set(keys('c:').map(k => k.slice(2, k.lastIndexOf(':'))))].map(c => ({ k: c, drivers: cdrv.get(c) || 0, drives: s(`c:${c}:drives`), laps: s(`c:${c}:laps`), clean: s(`c:${c}:clean`),
    best: best.get(`c:${c}:best`) ?? null, avg: avg(`c:${c}:cs`, `c:${c}:cn`), finishes: s(`c:${c}:finishes`) })).sort((a, b) => b.drives - a.drives || b.laps - a.laps);
  const bucket = (p, n = 5) => Array.from({ length: n }, (_, k) => ({ k, n: s(p + k) })).filter(r => r.n);
  const rlv = new Map(pick('rlv:', 1e6).map(r => [r.k, r.n]));
  // b in the viewer's hours or days, as the raw query numbers them
  const series = step === 3600000
    ? (() => { const v = new Map(all(`SELECT CAST((b * ${HALF} + ?) / ? AS INTEGER) h, COUNT(DISTINCT id) n FROM seen WHERE g = 0 AND b >= ? GROUP BY h`, tz * 60000, step, h0).map(r => [r.h, r.n]));
      const d = new Map(); for (const r of all(`SELECT CAST((b * ${HALF} + ?) / ? AS INTEGER) h, k, SUM(n) n FROM agg WHERE b >= ? AND k IN ('drives', 'laps') GROUP BY h, k`, tz * 60000, step, h0)) (d.get(r.h) || d.set(r.h, {}).get(r.h))[r.k] = r.n;
      return [...new Set([...v.keys(), ...d.keys()])].sort((a, b) => a - b).map(h => ({ b: h, visitors: v.get(h) || 0, drives: d.get(h)?.drives || 0, laps: d.get(h)?.laps || 0 })); })()
    : (() => { const v = new Map(all('SELECT b, COUNT(*) n FROM seen WHERE g = 1 AND b >= ? GROUP BY b', b0).map(r => [r.b, r.n]));
      const d = new Map(); for (const r of all(`SELECT CAST((b * ${HALF} + ${IST_MS}) / ${DAY} AS INTEGER) h, k, SUM(n) n FROM agg WHERE b >= ? AND k IN ('drives', 'laps') GROUP BY h, k`, h0)) (d.get(r.h) || d.set(r.h, {}).get(r.h))[r.k] = r.n;
      return [...new Set([...v.keys(), ...d.keys()])].sort((a, b) => a - b).map(h => ({ b: h, visitors: v.get(h) || 0, drives: d.get(h)?.drives || 0, laps: d.get(h)?.laps || 0 })); })();
  return {
    since, tz, step, first: one('SELECT MIN(ts) ts FROM events').ts ?? null, rolled: true,
    ...flags, visits: one('SELECT COUNT(DISTINCT id) n FROM sess WHERE g = ? AND b >= ?', g, b0).n || 0,
    drives: s('drives'), laps: s('laps'), clean_laps: s('clean_laps'), finishes: s('finishes'), wins: s('wins'), creates: s('creates'), link_joins: s('link_joins'),
    daily_views: s('engage:day_watch'), daily_finishes: s('engage:day_finish'), daily_runs: s('engage:day_race'),
    pd_articles: s('engage:article'), pd_race: s('engage:race'), pd_calendar: s('engage:calendar'),
    pd_watch: s('engage:broadcast') + s('engage:video'), pd_tables: s('engage:drivers') + s('engage:teams'),
    so_discord: s('social:discord'), so_instagram: s('social:instagram'), so_x: s('social:x'),
    picked_awd: s('picked_awd'), picked_rwd: s('picked_rwd'), handles: s('handles'), google_handles: s('google_handles'),
    country_count: one("SELECT COUNT(DISTINCT k) n FROM picks WHERE g = ? AND k >= 'cty:' AND k < 'cty:￿' AND b >= ?", g, b0).n || 0,
    avg_stay: avg('stay_s', 'stay_n'), avg_load: avg('load_s', 'load_n'),
    circuits: circs,
    teams: pick('team:', lim(11)), cams: pick('cam:', lim(12)), ctls: pick('ctl:', lim(12)),
    reloads: keys('rl:').map(k => ({ k: k.slice(3) || null, n: s(k), v: rlv.get(k.slice(3)) || 0 })).sort((a, b) => b.n - a.n),
    devices: pick('dev:', lim(12)), countries: pick('cty:', lim(10)), refs: pick('ref:', lim(8)),
    modes: keys('mode:').map(k => ({ k: k.slice(5), n: s(k) })).sort((a, b) => b.n - a.n),
    series,
    leaves: keys('lv:').filter(k => k.endsWith(':n')).map(k => { const w = k.slice(3, -2); return { k: w, n: s(k), avg_time: avg(`lv:${w}:ts`, `lv:${w}:tn`) }; }).sort((a, b) => b.n - a.n),
    stays: bucket('st:'), loads: bucket('ld:'), fps: bucket('fps:'),
    fpsRoom: Array.from({ length: 5 }, (_, k) => ({ k, n: s(`fr:${k}:n`), avg: avg(`fr:${k}:fs`, `fr:${k}:n`), slow: s(`fr:${k}:sl`) })).filter(r => r.n),
    fpsBy: keys('fb:').filter(k => k.endsWith(':n')).map(k => { const d = k.slice(3, -2); return { k: d, n: s(k), avg: avg(`fb:${d}:fs`, k) }; }).sort((a, b) => b.n - a.n),
    quality: keys('q:').map(k => ({ k: +k.slice(2), n: s(k) })).sort((a, b) => a.k - b.k),
    rooms: one('SELECT COUNT(*) rooms, SUM(max_players >= 2) together, SUM(races) races, SUM(bots > 0) with_ai, MAX(max_players) biggest FROM rooms WHERE created_at >= ?', since),
  };
}
