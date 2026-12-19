// The single-player circuit screen, in a hidden copy of the game: a card for every circuit with its outline, the facts and
// the country name following the card that has the keyboard, nothing overlapping on a 1280 x 720 window, Enter and
// Continue leading on to the race settings, View leaderboard opening that circuit's board and Esc coming back.
//   node tools/checks/circuit-screen-check.mjs [folder for a picture]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9669, PROF = '/tmp/browser-gp-circuit-screen-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 60)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const text = id => ev(`document.getElementById('${id}').textContent`), press = code => ev(`__apx.press('${code}'); 1`);
const on = () => ev(`(() => { const b = document.activeElement; return b ? (b.id || b.textContent.replace(/\\s+/g, ' ').slice(0, 40)) : ''; })()`);
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&pr=0.5&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`__apx.renderer.setAnimationLoop(null); document.getElementById('titleGo').click(); 1`); await sleep(300);
await ev(`document.querySelector('#menuList [data-go=single]').click(); 1`); await until(`__apx.state === 'single'`, 10, 'the circuit screen');
await until(`[...document.querySelectorAll('#circuitList button path')].every(p => (p.getAttribute('d') || '').length > 20)`, 15, 'the outlines');
const cards = await ev(`[...document.querySelectorAll('#circuitList button')].map(b => b.textContent)`), tabs = () => ev(`[...document.querySelectorAll('#circuitListTabs button')].map(t => t.textContent + (t.classList.contains('on') ? '*' : ''))`);
check('a card for every circuit (27 and the test circuit), each with a country, a name and an outline', (cards || []).length === 28 && /^ItalyMonza/.test(cards[0]) && cards.some(c => c === 'SpeedwaySpeed Oval') && cards.some(c => c === 'TestHarbor Ring') && cards.some(c => c === 'BahrainBahrain'), cards);
check('five tabs, opened on Famous (Monza\'s group): All 28, Famous 10, Europe & Americas 7, Asia & Middle East 6, Speedways 5', JSON.stringify(await tabs()) === JSON.stringify(['All28', 'Famous10*', 'Europe & Americas7', 'Asia & Middle East6', 'Speedways5']), await tabs());
const showing = () => ev(`(() => { const s = document.getElementById('circuitList'), r = s.getBoundingClientRect(), v = [...s.children].filter(b => !b.hidden); return { n: v.length, whole: v.filter(b => { const q = b.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1; }).length, first: v[0] && v[0].textContent }; })()`);
let sh = await showing(); check('Famous shows its 10 cards, all whole', sh.n === 10 && sh.whole === 10, sh);
await ev(`document.querySelectorAll('#circuitListTabs button')[3].click(); 1`); await sleep(300); sh = await showing();
check('Asia & Middle East shows Bahrain first, 6 cards, all whole', sh.n === 6 && sh.whole === 6 && sh.first === 'BahrainBahrain', sh);
await ev(`document.querySelectorAll('#circuitListTabs button')[0].click(); 1`); await sleep(300); sh = await showing();
check('All shows all 28 cards', sh.n === 28, sh);
await ev(`document.querySelectorAll('#circuitListTabs button')[1].click(); document.querySelector('#circuitList button.sel').focus(); 1`); await sleep(300);
check('the keyboard starts on the current circuit\'s card', /Monza/.test(await on() || ''), await on());
check('its facts and country are shown', await text('cName') === 'Autodromo Nazionale Monza' && await text('pickCountry') === 'Italy' && /Turns11/.test(await text('cFacts') || '') && /5\.793 km \/ 3\.600 mi/.test(await text('cFacts') || ''), await text('cFacts'));
await until(`document.getElementById('cTop').textContent !== '…'`, 8, 'the leaderboard best');
check('the leaderboard\'s best lap is filled in', /^(\d+:\d\d\.\d{3} · \S+|No lap yet)$/.test(await text('cTop') || ''), await text('cTop'));
const box = await ev(`(() => { const R = id => document.getElementById(id).getBoundingClientRect(), c = R('circuitCard'), g = R('pickGo'), s = R('circuitList'), n = R('pickCountry'), last = document.querySelector('#circuitList button.sel').getBoundingClientRect(); return { cardEnd: c.bottom, goEnd: g.bottom, strip: s.top, stripEnd: s.bottom, countryStart: n.left, cardRight: c.right, lastRight: last.right, wide: document.documentElement.scrollWidth > innerWidth, h: innerHeight, w: innerWidth }; })()`);
check('on 1280 x 720 nothing overlaps or runs off: facts above the strip, buttons above the strip, the chosen card on screen (the strip scrolls sideways when it holds more cards than fit)', box && box.cardEnd <= box.strip && box.goEnd <= box.strip && box.stripEnd <= box.h && box.countryStart >= box.cardRight && box.lastRight <= box.w && !box.wide, box);
if (OUT) { await ev('__apx.frames(4); 1'); await sleep(800); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); writeFileSync(`${OUT}/circuit-screen.jpg`, Buffer.from(r.result.data, 'base64')); }
await press('ArrowRight'); await sleep(300);
check('right moves to the next card and the facts follow', /Spa/.test(await on() || '') && await text('pickCountry') === 'Belgium' && /Spa-Francorchamps/.test(await text('cName') || ''), [await on(), await text('pickCountry')]);
check('only that card is marked as chosen', await ev(`[...document.querySelectorAll('#circuitList button.sel')].map(b => b.textContent).join('|')`).then(v => /Spa/.test(v || '') && !/\|/.test(v || '')), 0);
await press('ArrowLeft'); await sleep(300);
check('left moves back', /Monza/.test(await on() || '') && await text('pickCountry') === 'Italy', await on());
await press('Enter'); await sleep(200);
check('Enter on a card moves the keyboard to Continue', await on() === 'toSetup', await on());
await press('ArrowDown'); await sleep(200);
check('down from the buttons returns to the chosen card, not the one under them', /Monza/.test(await on() || '') && await text('pickCountry') === 'Italy', await on());
await press('ArrowUp'); await sleep(200);
check('up from a card goes to Continue', await on() === 'toSetup', await on());
await ev(`document.getElementById('toBoard').click(); 1`); await until(`__apx.state === 'board'`, 8, 'the leaderboard');
check('View leaderboard opens the board on the chosen circuit', /Monza/.test(await ev(`document.querySelector('#boardCircuits button.sel').textContent`) || ''), 0);
await press('Escape'); await sleep(300);
check('Esc on that board comes back to the circuit screen, same circuit', await ev('__apx.state') === 'single' && await text('pickCountry') === 'Italy', await ev('__apx.state'));
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 10, 'the race settings');
check('Continue leads to the race settings for that circuit', /Monza/.test(await text('setupWhere') || ''), await text('setupWhere'));
await press('Escape'); await sleep(300); await press('Escape'); await sleep(300);
check('Esc twice goes back through the circuit screen to the main menu', await ev('__apx.state') === 'menu', await ev('__apx.state'));
await ev(`document.querySelector('[data-go=board]').click(); 1`); await until(`__apx.state === 'board'`, 8, 'the leaderboard'); await press('Escape'); await sleep(300);
check('the leaderboard opened from GP World goes back to GP World', await ev('__apx.state') === 'world', await ev('__apx.state'));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
