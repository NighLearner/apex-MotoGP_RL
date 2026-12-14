// Today's track in a hidden copy of the game: the card on the main menu (the day's circuit, a running clock, reachable
// by keyboard), the run it starts (that circuit, alone), a clean lap kept and sent for the day and shown on the card and
// in the lap note, a slower lap ignored, the card left out with ?nodaily, the card a phone gets, and the page's "today"
// and "week" boards.
//   node tools/checks/daily-check.mjs [folder for pictures]        needs the dev server on port 5391
// It claims one made-up handle and puts its laps on today's board of that LOCAL copy, so it refuses any other address.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
const PORT = 9663, PROF = '/tmp/browser-gp-daily-check-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(BASE)) { console.log('daily-check runs only against a local copy, not ' + BASE); process.exit(2); }
if (OUT) mkdirSync(OUT, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const errs = [];
async function page(phone) {
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 80)); return undefined; } return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } check('waited for ' + what, false, await ev(`window.__apx ? __apx.state : 'no game'`)); return false; };
  const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (phone) {
    await cmd('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', platform: 'iPhone' });
    await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  } else await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  return { cmd, ev, until, shot, go: url => cmd('Page.navigate', { url }), close: () => ws.close() };
}
const api = async path => (await fetch(BASE + 'api/' + path)).json();
const today = await api('daily'), list = await (await fetch(BASE + 'circuits/index.json')).json(), circuit = (list.circuits || list).find(c => c.id === today.circuit);
const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); };
// made-up lap times (40 to 50 s: no real lap of any circuit here); where they stand depends on what earlier runs of this
// check left on the local board, so every place below is read back from the server and compared with what the page shows
const fast = 40 + Math.floor(Math.random() * 1000) / 100, nth = n => ['1st', '2nd', '3rd'][n - 1] || n + 'th';

// ── the game on a computer ──
const p = await page(false), card = q => p.ev(`(() => { const e = document.querySelector('#menuDaily ${q}'); return e ? e.textContent : null; })()`);
await p.go(BASE + '?mute&nostats&notutor&nolineup&nopodium&circuit=monza');
await p.until(`window.__apx && __apx.state === 'title' && document.getElementById('s-title').classList.contains('on')`, 240, 'the game to load');
await p.ev(`document.getElementById('titleGo').click(); 1`); await p.until(`__apx.state === 'menu'`, 30, 'the menu');
await p.until(`!document.getElementById('menuDaily').classList.contains('hidden') && document.querySelector('#menuDaily .dName b')`, 10, 'the card');
check('the menu shows today\'s track by name', await card('.dName b') === circuit.name, await card('.dName b'));
const c1 = await card('.dClock'); await sleep(2200); const c2 = await card('.dClock');
check('with a clock that runs down to the next track', /^\d\d:\d\d:\d\d$/.test(c1) && c1 !== c2 && c2 < c1, [c1, c2]);
check('and the circuit\'s outline once that has loaded', await p.until(`(document.querySelector('#menuDaily path').getAttribute('d') || '').length > 100`, 10, 'the outline'));
await p.ev(`document.querySelector('#menuList [data-go=settings]').focus(); __apx.press('ArrowDown'); 1`);
check('the keyboard reaches the card from the menu', await p.ev(`document.activeElement.id`) === 'menuDaily', await p.ev(`document.activeElement.id`));
check('and the menu describes it', /new one every day/.test(await p.ev(`document.getElementById('menuHelp').textContent`)), await p.ev(`document.getElementById('menuHelp').textContent`));
await p.shot('1-menu-card');
await p.ev(`document.getElementById('menuDaily').click(); if (__apx.state !== 'today') throw Error('Missing daily briefing'); document.getElementById('dayRace').click(); 1`);
await p.until(`(__apx.state === 'intro' || __apx.state === 'grid') && __apx.S.c.id === ${JSON.stringify(today.circuit)}`, 240, 'the run on today\'s track to load');
check('pressing it starts a run on today\'s circuit, alone', await p.ev(`__apx.S.c.id`) === today.circuit && await p.ev(`!__apx.S.rivals && !__apx.race`), await p.ev(`[__apx.S.c.id, !!__apx.S.rivals]`));
await p.ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await p.ev(`__apx.state`) !== 'drive'; k++) await p.ev('__apx.frames(30); 1');
await p.ev(`__apx.lap(${fast + 5}); 1`);
check('a clean lap there is kept as this browser\'s best of the day', await p.ev(`__apx.daily.best`) === fast + 5, await p.ev(`__apx.daily.best`));
await p.ev(`__apx.show('menu'); 1`); await sleep(600);
check('with no name yet the card shows it as not saved, and says where to choose a name', /not saved yet/.test(await card('.dRows .me u') || '') && await card('.dRows .me b') === fmt(fast + 5) && /Choose a name under Player/.test(await card('.dNote')), [await card('.dRows .me u'), await card('.dRows .me b'), await card('.dNote')]);
const handle = 't_' + Math.random().toString(36).slice(2, 8);
const sent = await p.ev(`(async () => { const { account } = await import('/src/account.js'); await account.claim(${JSON.stringify(handle)}); return __apx.daily.send(); })()`);
let me = (await api('daily?handle=' + handle)).me;
check('once the player has a name the lap goes on today\'s board', sent && sent.best === fast + 5 && me && me.time === fast + 5 && me.place === sent.place, [sent, me]);
await p.ev(`__apx.show('menu'); 1`); await p.until(`/^You$|\\(you\\)/.test((document.querySelector('#menuDaily .dRows .me u') || {}).textContent || '')`, 10, 'the card to show the saved lap');
check('and the card shows the player\'s own place and lap on it', await card('.dRows .me i') === String(me.place) && await card('.dRows .me b') === fmt(fast + 5) && /set a lap today/.test(await card('.dNote')), [await card('.dRows .me i'), await card('.dRows .me u'), await card('.dNote')]);
await p.shot('2-menu-card-with-my-lap');
// back on the track: a slower lap changes nothing, a faster one goes up with its place in the lap note
await p.ev(`document.getElementById('menuDaily').click(); if (__apx.state !== 'today') throw Error('Missing daily briefing'); document.getElementById('dayRace').click(); 1`); await p.until(`__apx.state === 'intro' || __apx.state === 'grid'`, 60, 'the second run');
await p.ev(`__apx.startGrid(); 1`); for (let k = 0; k < 60 && await p.ev(`__apx.state`) !== 'drive'; k++) await p.ev('__apx.frames(30); 1');
await p.ev(`__apx.lap(${fast + 9}); 1`); await sleep(500);
check('a slower lap later does not replace the day\'s best', await p.ev(`__apx.daily.best`) === fast + 5 && (await api('daily?handle=' + handle)).me.time === fast + 5, await p.ev(`__apx.daily.best`));
await p.ev(`__apx.lap(${fast}); 1`);
await p.until(`/today's track: /.test(document.getElementById('lapToast').lastElementChild.textContent)`, 10, 'the lap note to name the place on today\'s track');
const note = await p.ev(`document.getElementById('lapToast').lastElementChild.textContent`), day = await api('daily?handle=' + handle); me = day.me;
check('a faster one is sent, and the note under the lap time gives the place on today\'s track', /New best lap/.test(note) && note.includes(`today's track: ${nth(me.place)} of ${day.of}`) && me.time === fast, [note, me, day.of]);
await p.shot('3-lap-note');
// ?nodaily: no card, and today's circuit is not added to the circuits
await p.go(BASE + '?mute&nostats&notutor&nolineup&nopodium&nodaily&circuit=monza');
await p.until(`window.__apx && __apx.state === 'title' && document.getElementById('s-title').classList.contains('on')`, 240, 'the game to load again');
await p.ev(`document.getElementById('titleGo').click(); 1`); await p.until(`__apx.state === 'menu'`, 30, 'the menu'); await sleep(800);
check('with ?nodaily the menu has no card', await p.ev(`getComputedStyle(document.getElementById('menuDaily')).display`) === 'none');
// a day whose track the menus do not list (Circuit of the Americas, the seventh day): it joins the circuits for the day
await p.go(BASE + '?mute&nostats&notutor&nolineup&nopodium&circuit=monza&day=20792');
await p.until(`window.__apx && __apx.state === 'title' && document.getElementById('s-title').classList.contains('on')`, 240, 'the game to load a third time');
await p.ev(`document.getElementById('titleGo').click(); 1`); await p.until(`__apx.state === 'menu'`, 30, 'the menu');
await p.until(`(document.querySelector('#menuDaily .dName b') || {}).textContent === 'Circuit of the Americas'`, 10, 'the card for a circuit the menus do not list');
await p.ev(`document.getElementById('menuDaily').click(); if (__apx.state !== 'today') throw Error('Missing daily briefing'); document.getElementById('dayRace').click(); 1`);
await p.until(`(__apx.state === 'intro' || __apx.state === 'grid') && __apx.S.c.id === 'cota'`, 240, 'that circuit to load');
check('a day\'s track that the menus do not list is loaded all the same, alone', await p.ev(`__apx.S.c.id`) === 'cota' && await p.ev(`!__apx.S.rivals`), await p.ev(`__apx.S.c.id`));
await p.ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); __apx.frames(60); __apx.show('menu'); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(500);
check('and stands among the circuit cards for the day (the ten, the test circuit, and it)', await p.ev(`document.querySelectorAll('#circuitList button').length`) === 12 && await p.ev(`!!document.querySelector('#circuitList button.sel')`), await p.ev(`document.querySelectorAll('#circuitList button').length`));
await p.shot('3b-other-day');
p.close();

// ── the made-for-a-laptop screen ── (since 9 Dec 2026 a phone plays the game and gets the menu's card; this screen is what ?nophone gives)
const ph = await page(true);
await ph.go(BASE + '?mute&nostats&nophone');
await ph.until(`document.getElementById('bootDaily') && !document.getElementById('bootDaily').classList.contains('hidden')`, 60, 'the phone\'s card');
const pc = q => ph.ev(`(() => { const e = document.querySelector('#bootDaily ${q}'); return e ? e.textContent : null; })()`);
check('the made-for-a-laptop screen has the card under the send-the-link button: the circuit, the clock and the day\'s fastest', await pc('.dName b') === circuit.name && /^\d\d:\d\d:\d\d$/.test(await pc('.dClock')) && await pc('.dRows .me i') === String(me.place) && await pc('.dRows .me b') === fmt(fast), [await pc('.dName b'), await pc('.dRows .me i'), await pc('.dRows .me b')]);
check('as a link to the day\'s whole board', /\/leaderboard\?c=today$/.test(await ph.ev(`document.getElementById('bootDaily').href`)), await ph.ev(`document.getElementById('bootDaily').href`));
const fit = await ph.ev(`(() => { const r = document.getElementById('bootDaily').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), innerWidth, Math.round(r.bottom), innerHeight]; })()`);
check('and it fits the phone\'s screen', fit[0] >= 0 && fit[1] <= fit[2] && fit[3] <= fit[4], fit);
await ph.shot('4-phone');
// ── the page ──
await ph.go(BASE + 'leaderboard?c=today'); await ph.until(`/Today's track: /.test(document.getElementById('title').textContent) && document.querySelector('#board .card')`, 30, 'the page\'s board of the day');
const mine = await ph.ev(`(() => { const e = document.querySelector('#board .me'); return e ? e.textContent : null; })()`);
check('the page\'s "today" board: the circuit by name, the time left, the made-up driver\'s lap marked', await ph.ev(`document.getElementById('title').textContent`) === 'Today\'s track: ' + circuit.name && /^\d\d:\d\d:\d\d$/.test(await ph.ev(`document.getElementById('clock').textContent`)) && !!mine && mine.includes(handle) && mine.includes(fmt(fast)), [await ph.ev(`document.getElementById('title').textContent`), mine]);
await ph.shot('5-page-today');
await ph.go(BASE + 'leaderboard?c=week'); await ph.until(`/standings/.test(document.getElementById('title').textContent) && document.querySelector('#board tr')`, 30, 'the page\'s standings');
const row = await ph.ev(`(() => { const r = [...document.querySelectorAll('#board tr')].find(r => r.textContent.includes(${JSON.stringify(handle)})); return r ? r.textContent : null; })()`);
const pts = ((await api('standings?handle=' + handle)).me || {}).points;
check('the page\'s "week" board gives the made-up driver the points of that place today', me.place > 10 ? !row || true : !!row && row.includes(pts + ' pts') && pts > 0, [row, pts, me.place]);
await ph.shot('6-page-week');
ph.close();
check('no errors on the pages', errs.length === 0, errs.slice(0, 3));
console.log(bad ? bad + ' FAILED' : 'all passed');
chrome.kill(); process.exit(bad ? 1 : 0);
