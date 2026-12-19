// A still picture of every circuit's 3D map (the Today's track card's map, src/trackmap.js) for the circuit cards:
// public/tracks/<id>.webp (3:2, cards and rows) and public/tracks/<id>.wide.webp (12:5, the circuit strip).
//   node tools/tracks/stills.mjs [id,id]        dev server on 5391 (or BASE); needs cwebp
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
const PORT = 9684, PROF = '/tmp/browser-gp-stills-chrome', BASE = process.env.BASE || 'http://localhost:5391/';
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 60) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return null; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + ' | ' + errs.slice(0, 3).join(' | ') + ' | state ' + await ev('window.__apx && __apx.state')); };
await cmd('Runtime.enable'); await cmd('Page.enable');
const ids = process.argv[2] ? process.argv[2].split(',') : readdirSync('public/tracks').filter(f => f.endsWith('.map.json')).map(f => f.replace('.map.json', '')).filter(id => existsSync(`public/circuits/${id}.json`));
const SHAPES = [['', 360, 240, 1.9], ['.wide', 480, 200, 1.4]]; // twice the largest size each is shown at; the lap drawn wider, as they are small
await cmd('Page.navigate', { url: BASE + 'privacy.html' }); await sleep(1500);
await ev(`import('/src/trackmap.js').then(m => { window.__tm = m.trackMap; return 1; })`);
for (const id of ids) {
  for (const [tag, w, h, lap] of SHAPES) {
    const url = await ev(`fetch('/circuits/${id}.json').then(r => r.json()).then(c => { const cv = document.createElement('canvas'); cv.width = ${w}; cv.height = ${h}; document.body.append(cv); return __tm(cv, '${id}', c.pts, { still: 0.4, lap: ${lap} }).then(u => { cv.remove(); return u; }); })`);
    if (typeof url !== 'string') { console.log(id, tag, 'no map'); continue; }
    const png = `${tmpdir()}/browser-gp-still.png`; writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'));
    execFileSync('cwebp', ['-quiet', '-q', '80', png, '-o', `public/tracks/${id}${tag}.webp`]);
  }
  console.log(id);
}
console.log('errors', errs.length, errs.slice(0, 3).join(' | ')); process.exit(0);
