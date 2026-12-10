// Checks the shared-replay calls (server/replays.mjs) on a server running on this computer: upload, download, refusals
// and the per-sender limit.
//   node tools/replay/server-check.mjs                                   the vite dev server on :5391 (its limit: 30)
//   BASE=http://localhost:8788 CAP=3 node tools/replay/server-check.mjs   npx wrangler@4 dev --port 8788 --var REPLAY_SENDER_CAP:3
// CAP = the server's uploads per sender per day. Every run uses a made-up sender address of its own.
import { makeTape, packTape, MAX_BYTES } from '../../src/replay.js';

const BASE = (process.env.BASE || 'http://localhost:5391').replace(/\/$/, ''), CAP = +(process.env.CAP || 30);
const host = new URL(BASE).hostname;
if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) { console.error('Refusing to run against ' + BASE + ': local servers only.'); process.exit(2); }

const ip = `10.${Math.random() * 256 | 0}.${Math.random() * 256 | 0}.${Math.random() * 256 | 0}`;
let pass = 0, fail = 0;
const check = (name, ok, more = '') => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); };
const post = (body, headers = {}) => fetch(BASE + '/api/replay', { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', 'cf-connecting-ip': ip, ...headers }, duplex: 'half' });
const gzip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const fake = async (head, tail = new Uint8Array(0)) => { const h = new TextEncoder().encode(JSON.stringify(head)), all = new Uint8Array(8 + h.length + tail.length); all.set([66, 71, 80, 82, 1], 0); new DataView(all.buffer).setUint16(5, h.length); all.set(h, 8); all.set(tail, 8 + h.length); return gzip(all); };

// a real small replay: two cars, 3 seconds
const tape = makeTape({ circuit: 'monza', shape: 'test.1', laps: 1, cars: [{ team: 'ferrari', name: 'One' }, { team: 'mclaren', name: 'Two' }] });
for (let i = 0; i < 60; i++) tape.add([0, 1].map(k => ({ x: i * 2 + k, y: 0, z: k * 3, h: 0.01 * i, v: 40, dist: i * 2, rpm: 9000, thr: 1, gear: 5 })));
const file = await packTape(tape);

let code = '';
{
  const r = await post(file), j = await r.json().catch(() => ({}));
  check('upload a real replay -> 201 with a code', r.status === 201 && /^[a-z0-9]{10}$/.test(j.code || ''), r.status + ' ' + JSON.stringify(j)); code = j.code || '';
}
if (code) {
  const r = await fetch(BASE + '/api/replay/' + code), back = new Uint8Array(await r.arrayBuffer());
  check('download it -> the same bytes', r.status === 200 && back.length === file.length && back.every((b, i) => b === file[i]), `${r.status}, ${back.length} of ${file.length} bytes`);
  check('download: content-type and cache-control', r.headers.get('content-type') === 'application/octet-stream' && /immutable/.test(r.headers.get('cache-control') || ''), r.headers.get('content-type') + ' / ' + r.headers.get('cache-control'));
}
{ const r = await post(new TextEncoder().encode('this is not a replay, just some words')); check('garbage -> 400', r.status === 400, String(r.status)); }
{ const raw = new Uint8Array(200); raw.set([66, 71, 80, 82, 1]); const r = await post(raw); check('not gzip -> 400', r.status === 400, String(r.status)); }
{ const r = await post(await gzip(new TextEncoder().encode('gzip, but not a replay inside'))); check('gzip of something else -> 400', r.status === 400, String(r.status)); }
{ const r = await post(await fake({ circuit: 'monza', n: 10, cars: [] })); check('header with no cars -> 400', r.status === 400, String(r.status)); }
{ const r = await post(await fake({ circuit: '../etc', n: 10, cars: [{}] })); check('header with a bad circuit -> 400', r.status === 400, String(r.status)); }
{ const r = await post(await fake({ circuit: 'monza', n: 10, cars: [{}] }, new Uint8Array(9 << 20))); check('small file that unpacks past 8 MiB -> 400', r.status === 400, String(r.status)); }
{ const big = new Uint8Array(MAX_BYTES + 100000); big[0] = 0x1f; big[1] = 0x8b; const r = await post(big); check('body over 1 MiB -> 413', r.status === 413, String(r.status)); }
{
  // over 1 MiB with no Content-Length (sent in pieces): refused by its real size
  const piece = new Uint8Array(65536); let sent = 0;
  const stream = new ReadableStream({ pull(c) { if (sent > MAX_BYTES + 65536) return c.close(); sent += piece.length; c.enqueue(piece); } });
  let status = 0; try { status = (await post(stream)).status; } catch (e) { status = 'error: ' + e.message; }
  check('body over 1 MiB without Content-Length -> 413', status === 413, String(status));
}
{ const r = await fetch(BASE + '/api/replay/zzzzzzzzz0'); check('unknown code -> 404', r.status === 404, String(r.status)); }
for (const bad of ['../x', '%2e%2e%2fboard', 'ABCDEFGHIJ', 'short', code + 'x']) {
  const r = await fetch(BASE + '/api/replay/' + bad); check(`malformed code ${JSON.stringify(bad)} -> 404`, r.status === 404, String(r.status));
}
{
  // this run's sender has uploaded one replay so far; it may upload CAP in all, and the next is refused
  let ok = code ? 1 : 0, status = 0;
  for (let i = 0; i < CAP + 3; i++) { const r = await post(file); status = r.status; await r.arrayBuffer(); if (status === 201) ok++; else break; }
  check(`sender limit: ${CAP} uploads, then 429`, ok === CAP && status === 429, `${ok} accepted, then ${status}`);
  const other = await post(file, { 'cf-connecting-ip': '10.255.' + (Math.random() * 256 | 0) + '.' + (Math.random() * 256 | 0) });
  check('another sender is still let in', other.status === 201, String(other.status));
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
