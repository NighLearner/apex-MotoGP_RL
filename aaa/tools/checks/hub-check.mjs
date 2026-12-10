// The Player hub: every player with a handle by level, finding one by name, a profile, your own profile. Run with the
// dev server on 5391 (or BASE). Writes nothing.     node tools/checks/hub-check.mjs [picture folder]
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9664, PROF = '/tmp/browser-gp-hub-chrome', OUT = process.argv[2], CIRCUIT = process.argv[3] || 'monza', BASE = process.env.BASE || 'http://localhost:5391/';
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
await cmd('Page.navigate', { url: 'http://localhost:5391/?mute&nostats&notutor' });
await until(`window.__apx && __apx.state === 'title'`, 180, 'title');
await ev(`__apx.show('menu'); 1`); await sleep(1500);
await ev(`document.getElementById('menuHub').click(); 1`); await until(`__apx.state === 'hub'`, 8, 'hub');
await sleep(2500); await shot('hub');
const rows = await ev(`document.querySelectorAll('#hubList button[data-h]').length`), of = await ev(`document.getElementById('hubOf').textContent`); check('the hub lists the players with handles', rows > 0 && / players/.test(of), of);
await ev(`document.getElementById('hubFind').value = 'a'; document.getElementById('hubFind').dispatchEvent(new Event('input')); 1`); await sleep(1200);
const found = await ev(`document.getElementById('hubOf').textContent`); check('finding by part of a name narrows the list', / of /.test(found), found);
await ev(`document.getElementById('hubFind').value = ''; document.getElementById('hubFind').dispatchEvent(new Event('input')); 1`); await sleep(1200);
await ev(`document.querySelector('#hubList button[data-h]').click(); 1`); await until(`__apx.state === 'profile'`, 8, 'profile'); await sleep(2000); await shot('profile');
check('a row opens that player\'s profile with level and best laps', await ev(`document.getElementById('proLv').textContent.startsWith('Level ') && document.querySelectorAll('#proBig div').length === 4`), 0);
await ev(`document.getElementById('proBack').click(); 1`); await until(`__apx.state === 'hub'`, 8, 'back to hub');
await ev(`document.getElementById('hubMe').click(); 1`); await until(`__apx.state === 'account'`, 8, 'own'); await sleep(800);
check('Your profile opens the Player screen and Esc comes back to the hub', await ev(`document.getElementById('s-account').dataset.back`) === 'hub', 0);
check('no errors on the page', !errs.length, errs);
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
