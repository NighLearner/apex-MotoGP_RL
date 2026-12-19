// The move to browsergp.com: the old address's page (worker/index.js, MOVE_PAGE) hands the player's saved things to the
// new address, which stores them (public/move.js). localhost and 127.0.0.1 are two different sites to a browser, so they
// stand in for the old address and the new one.     node tools/checks/move-check.mjs        needs the dev server on 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9663, PROF = '/tmp/browser-gp-move-chrome', OUT = process.argv[2], CIRCUIT = process.argv[3] || 'monza', BASE = process.env.BASE || 'http://localhost:5391/';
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
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 60) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + ' | ' + errs.join(' | ')); };
const shot = async name => { if (!OUT) return; await sleep(700); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../worker/index.js', import.meta.url), 'utf8'), page = eval('`' + src.split('const MOVE_PAGE = `')[1].split('`;')[0] + '`');
const script = page.split('<script>')[1].split('</script>')[0].replace('__TO__', JSON.stringify('http://127.0.0.1:5391/?mute&nostats'));
check('the old address\'s page sends people to browsergp.com', /location\.replace\(to \+ tail\)/.test(script) && page.includes('https://browsergp.com/'), page.slice(0, 80));
await cmd('Page.navigate', { url: 'http://localhost:5391/move.js' }); await sleep(800);
const saved = { 'apex.account': JSON.stringify({ handle: 'move_test', code: 'ABC123' }), 'apex.laps.monza': JSON.stringify([{ t: 88.5 }]), 'apex.set.camera': '"cockpit"', 'apx.vid': 'v-test', 'other.key': 'x' };
await ev(`(() => { localStorage.clear(); const s = ${JSON.stringify(saved)}; for (const k in s) localStorage.setItem(k, s[k]); return 1; })()`);
await ev(script + '; 1');
await until(`location.host === '127.0.0.1:5391' && window.__apx && __apx.state === 'title'`, 180, 'the new address to load');
const got = await ev(`(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; })()`);
check('the name and its code arrived', got['apex.account'] === saved['apex.account'], got['apex.account']);
check('best laps, settings and the visitor id arrived', got['apex.laps.monza'] === saved['apex.laps.monza'] && got['apex.set.camera'] === saved['apex.set.camera'] && got['apx.vid'] === 'v-test', got);
check('nothing else was carried', !('other.key' in got), Object.keys(got));
check('the saved things are gone from the address', (await ev('location.hash')) === '', await ev('location.href'));
check('the game reads the carried name', await ev(`(window.__apx && JSON.parse(localStorage.getItem('apex.account')).handle) === 'move_test'`), 0);
// a second hand-over does not replace what is already kept at the new address
await ev(`localStorage.setItem('apex.set.camera', '"chase"'); 1`);
await cmd('Page.navigate', { url: 'http://localhost:5391/move.js' }); await sleep(600); await ev(script + '; 1');
await until(`location.host === '127.0.0.1:5391' && window.__apx && __apx.state === 'title'`, 180, 'the new address to load again');
check('a thing already kept at the new address is not replaced', (await ev(`localStorage.getItem('apex.set.camera')`)) === '"chase"', await ev(`localStorage.getItem('apex.set.camera')`));
check('no errors on the page', !errs.length, errs);
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
