// The tuning chat of the ?phys=libre trial (src/tune.js): a tester on the test copy moves the car's numbers and writes
// to Claude, Claude answers and can send numbers back. Only on the test copy (TEST_COPY), and only for a session code
// made with the admin key and handed out in the link (&tune=CODE). The thread lives in the Board store.
const CODE = /^[a-z0-9]{8}$/, TEXT_MAX = 600, BODY_MAX = 64 * 1024, GAP_MS = 1500, PER_CODE = 400, NUM_GAP_MS = 800, NUM_PER_CODE = 5000;
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const board = env => env.BOARD.get(env.BOARD.idFromName('board'));

function tables(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS tune_sessions (code TEXT PRIMARY KEY, note TEXT, at INTEGER NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS tune_msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, at INTEGER NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL, data TEXT)');
  sql.exec('CREATE INDEX IF NOT EXISTS tune_msgs_code ON tune_msgs (code, id)');
  // the numbers the tester drives with, a row each time they change (the panel sends them a moment after a slider stops)
  sql.exec('CREATE TABLE IF NOT EXISTS tune_numbers (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, at INTEGER NOT NULL, numbers TEXT NOT NULL)');
  sql.exec('CREATE INDEX IF NOT EXISTS tune_numbers_code ON tune_numbers (code, id)');
}

// Board store methods (called over RPC from the routes below)
export const tuneStore = {
  tuneNew(sql, note) {
    tables(sql);
    const code = [...crypto.getRandomValues(new Uint8Array(8))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
    sql.exec('INSERT INTO tune_sessions (code, note, at) VALUES (?, ?, ?)', code, String(note || '').slice(0, 120), Date.now());
    return { code };
  },
  tuneList(sql) { tables(sql); return { rows: sql.exec('SELECT s.code, s.note, s.at, (SELECT COUNT(*) FROM tune_msgs m WHERE m.code = s.code) AS n FROM tune_sessions s ORDER BY s.at DESC LIMIT 50').toArray() }; },
  // full: the tester's own driving data too (Claude's side); the tester's page gets only what it shows
  tuneRead(sql, code, after, full) {
    tables(sql);
    if (!sql.exec('SELECT 1 FROM tune_sessions WHERE code = ?', code).toArray().length) return null;
    const rows = sql.exec('SELECT id, at, who, text, data FROM tune_msgs WHERE code = ? AND id > ? ORDER BY id LIMIT 200', code, after | 0).toArray();
    return { msgs: rows.map(r => ({ id: r.id, at: r.at, who: r.who, text: r.text, data: r.data && (full || r.who === 'claude') ? JSON.parse(r.data) : undefined })) };
  },
  tuneNumbers(sql, code, numbers) {
    tables(sql);
    if (!sql.exec('SELECT 1 FROM tune_sessions WHERE code = ?', code).toArray().length) return { status: 404 };
    const [last] = sql.exec('SELECT at, numbers FROM tune_numbers WHERE code = ? ORDER BY id DESC LIMIT 1', code).toArray(), text = JSON.stringify(numbers);
    if (last && last.numbers === text) return { status: 200 };
    if (last && Date.now() - last.at < NUM_GAP_MS) return { status: 429 };
    if (sql.exec('SELECT COUNT(*) AS n FROM tune_numbers WHERE code = ?', code).one().n >= NUM_PER_CODE) return { status: 429 };
    sql.exec('INSERT INTO tune_numbers (code, at, numbers) VALUES (?, ?, ?)', code, Date.now(), text);
    return { status: 200 };
  },
  tuneNumbersRead(sql, code, after) {
    tables(sql);
    return { rows: sql.exec('SELECT id, at, numbers FROM tune_numbers WHERE code = ? AND id > ? ORDER BY id LIMIT 1000', code, after | 0).toArray().map(r => ({ id: r.id, at: r.at, numbers: JSON.parse(r.numbers) })) };
  },
  tuneSay(sql, code, who, text, data) {
    tables(sql);
    if (!sql.exec('SELECT 1 FROM tune_sessions WHERE code = ?', code).toArray().length) return { status: 404 };
    if (who === 'friend') {
      const [last] = sql.exec("SELECT at FROM tune_msgs WHERE code = ? AND who = 'friend' ORDER BY id DESC LIMIT 1", code).toArray();
      if (last && Date.now() - last.at < GAP_MS) return { status: 429 };
      if (sql.exec('SELECT COUNT(*) AS n FROM tune_msgs WHERE code = ?', code).one().n >= PER_CODE) return { status: 429 };
    }
    sql.exec('INSERT INTO tune_msgs (code, at, who, text, data) VALUES (?, ?, ?, ?, ?)', code, Date.now(), who, text, data ? JSON.stringify(data) : null);
    return { status: 200, id: sql.exec('SELECT last_insert_rowid() AS id').one().id };
  },
};

async function body(req) {
  const t = await req.text(); if (t.length > BODY_MAX) return null;
  try { const b = JSON.parse(t); return b && typeof b === 'object' ? b : null; } catch { return null; }
}

// /api/tune?code=…[&after=id]: the tester's page
export async function tune(req, env, url) {
  if (!env.TEST_COPY) return json(404, { error: 'Not here.' });
  const code = url.searchParams.get('code') || '';
  if (!CODE.test(code)) return json(404, { error: 'No such tuning session.' });
  if (req.method === 'GET') { const r = await board(env).tuneRead(code, +url.searchParams.get('after') || 0, false); return r ? json(200, r) : json(404, { error: 'No such tuning session.' }); }
  if (req.method !== 'POST') return json(405, { error: 'GET or POST' });
  const b = await body(req); if (!b) return json(400, { error: 'That message could not be read.' });
  if (url.searchParams.get('kind') === 'numbers') {
    const n = b.numbers, ok = n && typeof n === 'object' && Object.keys(n).length <= 30 && Object.entries(n).every(([k, v]) => /^[a-zA-Z]{1,12}$/.test(k) && typeof v === 'number' && Number.isFinite(v));
    if (!ok) return json(400, { error: 'Those numbers could not be read.' });
    const r = await board(env).tuneNumbers(code, n); return r.status === 200 ? json(200, { ok: true }) : json(r.status, { error: r.status === 429 ? 'Too fast.' : 'No such tuning session.' });
  }
  const text = String(b.text || '').trim().slice(0, TEXT_MAX); if (!text) return json(400, { error: 'Empty message.' });
  const r = await board(env).tuneSay(code, 'friend', text, { setup: b.setup || null, drive: b.drive || null, where: b.where || null });
  return r.status === 200 ? json(200, { id: r.id }) : json(r.status, { error: r.status === 429 ? 'Too fast: wait a moment.' : 'No such tuning session.' });
}

// /admin/api/tune…: Claude's side, with the admin key (worker/stats.js checks it first)
//   POST tune/new {note} → { code };  GET tune → sessions;  GET tune?code&after → the thread with driving data;
//   POST tune?code {text, numbers} → a reply, with numbers the tester can apply;  GET tune?code&numbers[&after] → every set of numbers driven with
export async function tuneAdmin(req, env, url, api) {
  if (!env.TEST_COPY) return json(404, { error: 'Only on the test copy.' });
  if (api === 'tune/new' && req.method === 'POST') { const b = await body(req) || {}; return json(200, await board(env).tuneNew(b.note)); }
  const code = url.searchParams.get('code') || '';
  if (!code && req.method === 'GET') return json(200, await board(env).tuneList());
  if (!CODE.test(code)) return json(404, { error: 'No such tuning session.' });
  if (req.method === 'GET' && url.searchParams.has('numbers')) return json(200, await board(env).tuneNumbersRead(code, +url.searchParams.get('after') || 0));
  if (req.method === 'GET') { const r = await board(env).tuneRead(code, +url.searchParams.get('after') || 0, true); return r ? json(200, r) : json(404, { error: 'No such tuning session.' }); }
  const b = await body(req); if (!b) return json(400, { error: 'That message could not be read.' });
  const text = String(b.text || '').trim().slice(0, 2000);
  const r = await board(env).tuneSay(code, 'claude', text, b.numbers && typeof b.numbers === 'object' ? { numbers: b.numbers } : null);
  return r.status === 200 ? json(200, { id: r.id }) : json(r.status, { error: 'No such tuning session.' });
}
