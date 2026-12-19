// Makes the pictures a link to the game shows elsewhere, from the game itself:
//   public/og.jpg                 1200 x 630, the title screen with one line about the game (the card on X, WhatsApp, Slack...)
//   public/icon-512.png           the logo: "GP" in the game's own lettering on its loading-screen red streaks
//   public/apple-touch-icon.png (180), public/icon-192.png, public/favicon.png (48): the same, smaller (made with sips)
// Needs the built game on port 5392 (npm run build; npx vite preview --port 5392).
//   node tools/brand/make.mjs [seconds to let the title camera turn before the picture, default 6]
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUB = resolve(dirname(fileURLToPath(import.meta.url)), '../../public'), TURN = +(process.argv[2] || 6), PORT = 9637, PROF = '/tmp/browser-gp-brand-chrome';
const LINE = 'Race 23 real circuits in your browser. Free, nothing to install.';
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1200,630', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
const shot = async (file, format, clip) => { const r = await cmd('Page.captureScreenshot', { format, quality: 90, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); writeFileSync(file, Buffer.from(r.result.data, 'base64')); };
await cmd('Runtime.enable'); await cmd('Page.enable');

// the link picture: the title screen, its "press Enter" line swapped for one line about the game
await cmd('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: 'http://localhost:5392/?mute&nostats&notutor' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the title screen');
await ev(`(() => { const b = document.getElementById('titleGo'); b.textContent = ${JSON.stringify(LINE)}; b.style.animation = 'none'; b.style.opacity = 1; b.style.fontSize = '25px'; b.style.borderBottom = '0'; document.querySelector('#s-title .mark.big').style.fontSize = '100px'; })()`);  // a smaller name than on the real screen, so the car shows
await sleep(TURN * 1000);
await shot(PUB + '/og.jpg', 'jpeg');

// the logo, drawn with the game's own font and colours
const logo = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:ital,wdth,wght@1,125,900&display=block"><style>
html,body{margin:0;width:512px;height:512px;overflow:hidden;background:
 radial-gradient(ellipse 80% 9% at 70% 22%,rgba(255,60,90,.5),transparent 70%),
 radial-gradient(ellipse 90% 11% at 92% 80%,rgba(232,17,45,.55),transparent 70%),
 radial-gradient(ellipse 95% 80% at 85% 50%,rgba(150,8,30,.4),transparent 72%),#0a0b12}
b{position:absolute;left:0;right:0;top:118px;text-align:center;font:italic 900 252px/1 Archivo;font-stretch:125%;letter-spacing:-.04em;color:#f4f3ef;text-indent:-14px}
i{position:absolute;left:92px;top:372px;width:328px;height:30px;background:#e8112d;transform:skewX(-14deg)}
</style><b>GP</b><i></i>`;
await cmd('Emulation.setDeviceMetricsOverride', { width: 512, height: 512, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(logo) });
await until(`document.readyState === 'complete' && document.fonts.status === 'loaded' && document.fonts.check('italic 900 100px Archivo')`, 30, 'the font');
await sleep(400);
await shot(PUB + '/icon-512.png', 'png');
ws.close(); chrome.kill();
for (const [name, px] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['favicon.png', 48]]) execFileSync('sips', ['-z', String(px), String(px), PUB + '/icon-512.png', '--out', PUB + '/' + name], { stdio: 'ignore' });
console.log('made og.jpg, icon-512.png, apple-touch-icon.png, icon-192.png, favicon.png in', PUB);
process.exit(0);
