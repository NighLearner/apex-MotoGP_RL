// Shared race replays on the game's own server (vite.config.js mounts it at /api/replay). The rules and the two calls are
// in server/replays.mjs; this keeps the files in a folder on this computer.
import fs from 'node:fs';
import path from 'node:path';
import { MAX_BYTES, checkReplay, capOf, utcDay, newCode, CODE_RE, DAY_CAP, SENDER_CAP } from './replays.mjs';

// Files in dir/<code>.bgpr, the day's counts in dir/counts.json. Mounted at /api/replay, so
// req.url is what follows it. caps = { day, sender } (tests lower them through REPLAY_DAY_CAP / REPLAY_SENDER_CAP).
export function makeReplays(dir, caps = {}) {
  const countsFile = path.join(dir, 'counts.json');
  let counts = { day: 0, total: 0, by: {} };
  try { counts = JSON.parse(fs.readFileSync(countsFile, 'utf8')); } catch { /* first run: none */ }
  const send = (res, status, data) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(data)); };
  const body = req => new Promise((ok, bad) => { const parts = []; let size = 0, over = false;
    req.on('data', c => { if (over) return; size += c.length; if (size > MAX_BYTES) { over = true; ok(null); req.resume(); } else parts.push(c); });
    req.on('end', () => { if (!over) ok(new Uint8Array(Buffer.concat(parts))); }); req.on('error', bad); });

  return async function replays(req, res) {
    const url = new URL(req.url, 'http://local'), p = url.pathname;
    try {
      if (req.method === 'GET' && p.startsWith('/') && p.length > 1) {
        const code = p.slice(1); if (!CODE_RE.test(code)) return send(res, 404, { error: 'No such replay.' });
        let bytes; try { bytes = fs.readFileSync(path.join(dir, code + '.bgpr')); } catch { return send(res, 404, { error: 'No such replay.' }); }
        res.statusCode = 200; res.setHeader('content-type', 'application/octet-stream'); res.setHeader('cache-control', 'public, max-age=31536000, immutable'); return res.end(bytes);
      }
      if (req.method !== 'POST' || (p !== '/' && p !== '')) return send(res, 404, { error: 'Not found' });
      if (+req.headers['content-length'] > MAX_BYTES) { res.setHeader('connection', 'close'); return send(res, 413, { error: 'That replay is too big.' }); }
      const bytes = await body(req); if (!bytes) { res.setHeader('connection', 'close'); return send(res, 413, { error: 'That replay is too big.' }); }
      const ok = await checkReplay(bytes); if (!ok.ok) return send(res, bytes.length > MAX_BYTES ? 413 : 400, { error: ok.error });
      const day = utcDay(), sender = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
      if (counts.day !== day) counts = { day, total: 0, by: {} };
      const mine = counts.by[sender] || 0;
      if (counts.total >= capOf(caps.day, DAY_CAP) || mine >= capOf(caps.sender, SENDER_CAP)) return send(res, 429, { error: 'Too many replays shared today. Try again tomorrow.' });
      counts.total++; counts.by[sender] = mine + 1;
      fs.mkdirSync(dir, { recursive: true });
      let code; do code = newCode(); while (fs.existsSync(path.join(dir, code + '.bgpr')));
      fs.writeFileSync(path.join(dir, code + '.bgpr'), bytes);
      fs.writeFileSync(countsFile + '.tmp', JSON.stringify(counts)); fs.renameSync(countsFile + '.tmp', countsFile);
      return send(res, 201, { code });
    } catch { return send(res, 400, { error: 'That request could not be read.' }); }
  };
}
