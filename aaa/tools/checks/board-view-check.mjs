// The leaderboards (src/boardview.js): the server's counts and "my place", the game's Leaderboards screen, and the page
// at /leaderboard on a computer and a phone. Nothing is written to the leaderboard: the player's name is put in this
// hidden browser only (with a key that proves nothing), so it is safe against the live site too.
//   node tools/checks/board-view-check.mjs [folder for pictures]      needs the dev server on port 5391 (or BASE=...); about a minute
// It needs a circuit with at least 4 laps on its board (CIRCUIT=monza by default).
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
const PORT = 9702, PROF = '/tmp/browser-gp-board-view-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/', C = process.env.CIRCUIT || 'monza';
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const api = async p => (await fetch(BASE + 'api/' + p)).json();

// ── the server ──
const all = await api('board?circuit=' + C), boards = (await api('boards')).boards;
if (!all.laps || all.laps.length < 4) { console.log(`the ${C} board has ${all.laps ? all.laps.length : 0} laps: this check needs 4 or more (set CIRCUIT=...)`); process.exit(1); }
const L = all.laps, last = L[L.length - 1], k = L.length - 1;
check(`counts: ${C} holds ${all.of} laps, fastest ${L[0].time}`, boards[C] && boards[C].of === all.of && boards[C].best === L[0].time, boards[C]);
check('counts: no circuit is listed with nothing on its board', Object.values(boards).every(b => b.of > 0 && b.best > 20), boards);
const mine = await api(`board?circuit=${C}&handle=${last.handle.toUpperCase()}`);
check(`my place: ${last.handle} is ${k + 1} of ${all.of}, whatever the letters' case`, mine.me && mine.me.place === k + 1 && mine.me.time === last.time && mine.me.handle === last.handle, mine.me);
check('my place: and the lap one place better comes with it', mine.ahead && mine.ahead.time === L[k - 1].time && mine.ahead.time <= last.time, mine.ahead);
const top = await api(`board?circuit=${C}&handle=${L[0].handle}`), none = await api(`board?circuit=${C}&handle=nobody_here_9`);
check('my place: first place has nobody ahead; an unknown name gets no place', top.me && top.me.place === 1 && !top.ahead && !none.me && !none.ahead && none.laps.length === L.length, [top.me, none.me]);

// ── a hidden browser ──
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 80)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
const shot = async name => { if (!OUT) return; await sleep(600); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const size = (w, h, mobile) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Browser.grantPermissions', { origin: new URL(BASE).origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
await size(1280, 720);
const loaded = "window.__apx && __apx.state === 'title' && __apx.S && document.getElementById('s-title').classList.contains('on')";

// ── the game's screen, as the driver in last place of the rows the server sends ──
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&pr=0.5&circuit=' + C }); await until(loaded, 180, 'the game to load');
await ev(`localStorage.setItem('apex.account', ${JSON.stringify(JSON.stringify({ handle: last.handle, key: 'check-only' }))}); localStorage.removeItem('apex.gp26.laps.${C}'); 1`);
await cmd('Page.reload'); await sleep(1500); await until(loaded, 180, 'the game to load again');
await ev(`__apx.renderer.setAnimationLoop(null); document.getElementById('titleGo').click(); 1`); await sleep(300);
await ev(`document.querySelector('[data-go=board]').click(); 1`);
await until(`__apx.state === 'board' && !/Loading/.test(document.getElementById('boardSub').textContent)`, 15, 'the leaderboard'); await sleep(900);
const g = await ev(`(() => { const q = s => [...document.querySelectorAll(s)], box = document.querySelector('#boardTable .rows'), me = document.querySelector('#boardTable tr.me'), b = box.getBoundingClientRect(), m = me && me.cells[0].getBoundingClientRect(), main = document.getElementById('boardMain').getBoundingClientRect();
  return { head: q('#boardTable th').map(e => e.textContent).join(' '), times: q('#boardTable tbody tr:not(.gapline) td.t').map(e => e.textContent), places: q('#boardTable tbody tr:not(.gapline) td.pos').map(e => +e.textContent.slice(1)), names: q('#boardTable tbody button.who').length,
    me: me && me.innerText.replace(/\\s+/g, ' '), meIn: !!m && m.top >= b.top - 1 && m.bottom <= b.bottom + 1, scrolled: box.scrollTop, taller: box.scrollHeight > box.clientHeight, fits: main.bottom <= innerHeight && main.right <= innerWidth,
    count: document.querySelector('#boardCircuits button.sel em').textContent, sel: document.querySelector('#boardCircuits button.sel').dataset.c, sub: document.getElementById('boardSub').textContent, foot: document.getElementById('boardFoot').innerText, title: document.getElementById('boardTitle').textContent }; })()`);
const secs = (g.times || []).map(v => { const [m, s] = v.split(':'); return +m * 60 + +s; });
check('game: one timing table (place, driver, lap, three sectors, gap, setup), every lap the server sent, quickest first, each name a button', g.head === 'PosDriverLapS1S2S3GapSetup'.replace(/(?=[A-Z])/g, ' ').trim() && g.times.length === L.length && g.places[0] === 1 && secs.every((v, i) => !i || v >= secs[i - 1]) && g.names === L.length, g);
check(`game: the circuit list says "${all.of} drivers" on the chosen circuit and the line under the name agrees`, g.sel === C && g.count === all.of + ' drivers' && g.sub.includes(all.of + ' drivers on this board'), [g.count, g.sub]);
check('game: the player\'s row is marked "(you)" with its place', !!g.me && g.me.startsWith('P' + (k + 1) + ' ') && g.me.includes(last.handle + ' (you)'), g.me);
check('game: that row is in view with the list at its top' + (g.taller ? ' (the list is longer than its box)' : ''), g.meIn && g.scrolled === 0, [g.meIn, g.scrolled]);
check(`game: under the board: "${g.foot}"`, g.foot.startsWith(`You are ${k + 1}th of ${all.of}.`) && / to take | place/.test(g.foot), g.foot);
check('game: the board fits the 1280 x 720 window', g.fits, g);
await shot('board-game');
await ev(`document.getElementById('boardLink').click(); 1`); await until(`document.getElementById('boardLink').textContent !== 'Copy link'`, 5, 'the link to be copied');
const link = await ev(`navigator.clipboard.readText().catch(e => 'no: ' + e.message)`);
check('game: Copy link gives the address of this board with the player\'s row marked', link === new URL(BASE).origin + `/leaderboard?c=${C}&d=${last.handle}` && await ev(`document.getElementById('boardLink').textContent`) === 'Link copied', link);
// another circuit, by the keyboard
await ev(`document.querySelectorAll('#boardCircuits button')[1].focus(); 1`); await until(`!/Loading/.test(document.getElementById('boardSub').textContent) && document.getElementById('boardTitle').textContent !== ${JSON.stringify(g.title)}`, 10, 'the second circuit');
const second = await ev(`document.querySelector('#boardCircuits button.sel').dataset.c`);
await ev(`__apx.press('Enter'); 1`); await sleep(200);
check('game: Enter on a circuit goes to Race here', await ev(`document.activeElement.id`) === 'boardRace', await ev(`document.activeElement.id`));
await ev(`__apx.press('Enter'); 1`); await sleep(500);
check(`game: Race here opens the circuit screen with that circuit (${second}) chosen`, await ev(`__apx.state`) === 'single' && second !== C && await ev(`(() => { const b = [...document.querySelectorAll('#circuitList button')], s = document.querySelector('#circuitList button.sel'); return b.indexOf(s); })()`) === 1, await ev(`__apx.state`));

// ── the page ──
await size(1280, 800); await cmd('Page.navigate', { url: BASE + `leaderboard?c=${C}&d=${L[3].handle}` }); await until(`document.querySelector('#board table') && !/Loading/.test(document.getElementById('sub').textContent)`, 30, 'the page');
const p = await ev(`(() => { const q = s => [...document.querySelectorAll(s)], me = document.querySelector('#board tr.me'); return { rows: q('#board tbody tr:not(.gapline)').length, me: me && me.innerText.replace(/\\s+/g, ' '), foot: document.getElementById('foot').innerText, play: document.getElementById('play').getAttribute('href'), title: document.title, game: !!window.__apx, canvas: !!document.querySelector('canvas'), count: (document.querySelector('#circuits a[aria-current] em') || {}).textContent }; })()`);
check('page: the same board without the game (no canvas, nothing of the game loaded)', p.rows === L.length && !p.game && !p.canvas && p.count === all.of + ' drivers', p);
check(`page: the driver the link names is marked, here the browser's own name too: "${p.foot}"`, !!p.me && p.me.startsWith('P4 ') && p.me.includes(L[3].handle) && p.foot.startsWith((L[3].handle === last.handle ? 'You are' : L[3].handle + ' is') + ' 4th of ' + all.of), [p.me, p.foot]);
check('page: Play goes to the game on this circuit', p.play === '/?circuit=' + C && p.title.includes('leaderboard'), [p.play, p.title]);
await shot('board-page');
await ev(`document.querySelector('#circuits a[data-c="${second}"]').click(); 1`); await until(`!/Loading/.test(document.getElementById('sub').textContent) && !location.search.includes('c=${C}')`, 10, 'the second circuit on the page'); // by name: the list now starts with today's track and the week's standings
check('page: another circuit changes the board and the address, and keeps the named driver', await ev(`location.search`) === `?c=${second}&d=${L[3].handle}` && await ev(`document.getElementById('play').getAttribute('href')`) === '/?circuit=' + second, await ev(`location.search`));
await size(390, 844, true); await cmd('Page.navigate', { url: BASE + `leaderboard?c=${C}` }); await until(`document.querySelector('#board table') && !/Loading/.test(document.getElementById('sub').textContent)`, 30, 'the page on a phone');
const ph = await ev(`(() => { const me = document.querySelector('#board .me'); return { wide: document.documentElement.scrollWidth, win: innerWidth, team: getComputedStyle(document.querySelector('#board td.s')).display, me: me && me.innerText.replace(/\\s+/g, ' '), meShown: !!me && (me.cells ? me.cells[0] : me).getBoundingClientRect().bottom <= innerHeight + 1, foot: document.getElementById('foot').innerText }; })()`);
check('page on a phone (390 wide): nothing runs off the side, the sector columns are left out', ph.wide <= ph.win && ph.team === 'none', ph);
check('page with no driver named: the name kept in this browser is marked as you, and stays on screen', !!ph.me && ph.me.includes(last.handle + ' (you)') && ph.meShown && ph.foot.startsWith('You are'), ph);
await shot('board-phone');
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
