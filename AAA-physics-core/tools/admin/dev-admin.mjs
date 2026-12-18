// Shows worker/admin.html from disk with the LIVE admin numbers behind it, so the page can be designed on real data.
//   node tools/admin/dev-admin.mjs [port=5410]
// The key is read from aaa/ADMIN_KEY.txt here and added to each call; the page never sees it and nothing prints it.
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const KEY = readFileSync(process.env.ADMIN_KEY_FILE || '/Users/gourav/Documents/repos/apex-gp/aaa/ADMIN_KEY.txt', 'utf8').trim();
const PORT = +(process.argv[2] || 5410);
const HOST = 'browsergp.com', IP = process.env.LIVE_IP || '172.67.205.17';

http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/admin') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(readFileSync(join(here, '../../worker/admin.html')));
  }
  if (!req.url.startsWith('/admin/api/')) { res.writeHead(404); return res.end(); }
  // the live server does not have the paging calls until this page is deployed: answer them from /live so the page can be looked at on real numbers
  const call = req.url.slice('/admin/api/'.length).split('?')[0];
  if (call === 'events' || call === 'rooms') {
    return https.get({ host: IP, servername: HOST, port: 443, path: '/admin/api/live', headers: { host: HOST, authorization: 'Bearer ' + KEY } }, r => {
      let b = ''; r.on('data', c => b += c); r.on('end', () => { let d = {}; try { d = JSON.parse(b); } catch {} const q = new URL(req.url, 'http://x').searchParams, type = q.get('type');
        const rows = call === 'rooms' ? (q.get('before') ? [] : d.recentRooms || []) : q.get('before') ? [] : (d.feed || []).map((e, i) => ({ ...e, id: 1e9 - i })).filter(e => !type || e.type === type);
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ rows })); });
    }).on('error', e => { res.writeHead(502); res.end(JSON.stringify({ error: String(e.message) })); });
  }
  const up = https.request({ host: IP, servername: HOST, port: 443, path: req.url, method: req.method,
    headers: { host: HOST, authorization: 'Bearer ' + KEY, 'content-type': req.headers['content-type'] || 'application/json' } }, r => {
    res.writeHead(r.statusCode, { 'content-type': r.headers['content-type'] || 'application/json', 'cache-control': 'no-store' });
    r.pipe(res);
  });
  up.on('error', e => { res.writeHead(502); res.end(JSON.stringify({ error: String(e.message) })); });
  req.pipe(up);
}).listen(PORT, '127.0.0.1', () => console.log('admin page on http://127.0.0.1:' + PORT + '/admin'));
