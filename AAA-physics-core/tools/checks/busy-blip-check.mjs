// The "Full grid" notice must only show when the server really is out of its day's allowance, never for a moment's trouble.
// On 14 Dec 2026 a deploy made thousands of tabs reload at once; a few requests failed for a second, and every player who
// got one saw "Full grid" (and lost multiplayer and leaderboards) for the rest of their visit while the server was fine.
//   1. one refused answer (a server error with no x-bgp header, as Cloudflare gives it), the next ones fine: no notice
//   2. one answer the server itself marks full, the next ones fine: no notice
//   3. one refused film part (/media): no notice
//   4. every answer refused: the notice comes (after a second try, about 4 s)
//   5. the server answers again: the notice goes away by itself, without a reload
// Run against the Cloudflare copy: npm run build, then npx wrangler@4 dev --port 8790, then
//   BASE=http://localhost:8790/ node tools/checks/busy-blip-check.mjs
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:8790/';
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) throw new Error('local copies only: this check refuses the server on purpose');
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
let bad = 0, good = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (ok) good++; else bad++; };
const SERVER = /^\/(api\/|t$|hb$|media\/)/;

// a hidden Chrome whose answers from the server pass through rule(path, n): 'refuse' (503, no x-bgp: Cloudflare's own
// refusal), 'full' (the server's own x-bgp: full) or null (the real answer); n counts the server's requests so far
async function open(port, tag, rule) {
  const prof = `${tmpdir()}/browser-gp-blip-${tag}`; rmSync(prof, { recursive: true, force: true });
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' }); kids.push(chrome);
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0, n = 0; const waiting = new Map(), errors = [], st = { rule, hits: [] };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = e => {
    const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200));
    if (m.method === 'Fetch.requestPaused') {
      const path = new URL(m.params.request.url).pathname, what = SERVER.test(path) ? st.rule(path, n++) : null;
      if (what) st.hits.push(what + ' ' + path);
      if (what === 'refuse') cmd('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 503, responseHeaders: [{ name: 'content-type', value: 'text/plain' }], body: Buffer.from('error code: 1102').toString('base64') });
      else if (what === 'full') cmd('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 503, responseHeaders: [{ name: 'content-type', value: 'application/json' }, { name: 'x-bgp', value: 'full' }], body: Buffer.from('{"error":"full"}').toString('base64') });
      else cmd('Fetch.continueRequest', { requestId: m.params.requestId });
    }
  };
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
  const until = async (expr, secs) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } return false; };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await cmd('Page.navigate', { url: BASE + '?mute&stats&notutor' });
  if (!await until(`window.__apx && window.__apx.state === 'title'`, 240)) throw new Error(tag + ': the game did not load');
  return { ev, until, st, errors, close: () => { ws.close(); chrome.kill(); } };
}
const NOTICE = `(() => { const b = document.getElementById('busy'); return !!b && !b.hidden; })()`;

try {
  { // 1. one refused answer, the rest fine
    let hit = false; const A = await open(9671, 'one', p => (!hit && p.startsWith('/api/') ? (hit = true, 'refuse') : null));
    await A.ev(`fetch('/api/daily').then(() => 1, () => 1)`); await sleep(7000);
    check('one refused answer: no notice', hit && !(await A.ev(NOTICE)), A.st.hits);
    check('one refused answer: no page errors', A.errors.length === 0, A.errors); A.close();
  }
  { // 2. one answer the server marks full, the rest fine
    let hit = false; const A = await open(9672, 'full', p => (!hit && p.startsWith('/api/') ? (hit = true, 'full') : null));
    await A.ev(`fetch('/api/daily').then(() => 1, () => 1)`); await sleep(7000);
    check('one answer marked full: no notice', hit && !(await A.ev(NOTICE)), A.st.hits); A.close();
  }
  { // 3. the film refused once
    let hit = false; const A = await open(9673, 'film', p => (!hit && p.startsWith('/media/') ? (hit = true, 'refuse') : null));
    await A.ev(`fetch('/media/boot.mp4', { headers: { range: 'bytes=0-99' } }).then(() => 1, () => 1)`); await sleep(7000);
    check('the film refused once: no notice', !(await A.ev(NOTICE)), A.st.hits); A.close();
  }
  { // 4 + 5. really full, then back
    const A = await open(9674, 'down', () => 'refuse');
    await A.ev(`fetch('/api/daily').then(() => 1, () => 1)`);
    check('every answer refused: the notice comes within 10 s', await A.until(NOTICE, 10), A.st.hits.slice(0, 6));
    A.st.rule = () => null; await A.ev(`fetch('/api/daily').then(() => 1, () => 1)`); await sleep(800);
    check('the server answers again: the notice goes away by itself', !(await A.ev(NOTICE)), null); A.close();
  }
} catch (e) { console.log('FAIL ' + e.message); bad++; }
console.log(bad ? `FAILED: ${bad}` : `all ${good} passed`); process.exit(bad ? 1 : 0);
