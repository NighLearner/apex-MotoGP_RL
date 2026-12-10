// Race replays in a hidden copy of the game: a race is recorded while it is driven, the result offers it, the replay puts
// every car where it really was, the cameras and the seek bar work, watching changes nothing of the race, Share gives
// a link, and the link opens the same race in a fresh copy of the game. A broken link says so on the title screen.
//   node tools/checks/replay-check.mjs [folder for pictures] [circuit]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9661, PROF = '/tmp/browser-gp-replay-chrome', OUT = process.argv[2], CIRCUIT = process.argv[3] || 'monza', BASE = process.env.BASE || 'http://localhost:5391/';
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
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local copies only: Share would put a file on the real server'); process.exit(1); }
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&all&circuit=' + CIRCUIT });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.auto(true); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.frames(600); 1');
const n = await ev(`__apx.S.rivals.list.length + 1`);
check('a race is being recorded, every car in it', await ev(`!!__apx.tape && __apx.tape.head.cars.length === ${n} && __apx.tape.n > 100`), await ev(`__apx.tape && [__apx.tape.head.cars.length, __apx.tape.n]`));
// where the player's car and the first AI car are at known moments of the tape: the replay must put them there
const marks = [];
for (let k = 0; k < 3; k++) { await ev('__apx.frames(150); 1'); marks.push(await ev(`(() => { const r = __apx.S.rivals.list[0].car; return { t: __apx.tapeT, me: [__apx.S.car.x, __apx.S.car.z], ai: [r.x, r.z] }; })()`)); }
const lapClock = await ev(`JSON.stringify(__apx.lapClock)`);
await ev('__apx.finish(); __apx.frames(2); 1'); await ev('__apx.frames(340); 1');
for (let k = 0; k < 40 && !['podium', 'results'].includes(await ev(`__apx.state`)); k++) { await sleep(150); await ev('__apx.frames(1); 1'); }
if (await ev(`__apx.state`) === 'podium') await ev(`__apx.press('Enter'); __apx.frames(2); 1`);
check('the result offers the replay', await ev(`__apx.state === 'results' && !document.querySelector('[data-result=replay]').classList.contains('hidden')`), await ev('__apx.state'));
await shot('replay-0-result');
await ev(`document.querySelector('[data-result=replay]').click(); 1`);
await until(`__apx.state === 'replay' && !!__apx.play`, 20, 'the replay to open');
check('it starts a few seconds before the lights go out, playing', await ev(`__apx.play.on && __apx.play.t > 0.5 && Math.abs(__apx.play.t - (__apx.play.tp.head.lights - 3)) < 0.5`), await ev(`[__apx.play.t, __apx.play.tp.head.lights]`));
check('every car of the race is in it', await ev(`__apx.play.cars.length === ${n}`), await ev(`__apx.play.cars.length`));
await ev('__apx.frames(40); 1'); await shot('replay-1-start-tv');
let worst = 0;
for (const m of marks) {
  const got = await ev(`(() => { const p = __apx.play; p.on = false; p.t = ${m.t}; p.snap = true; __apx.frames(1); return { me: [p.cars[0].q.x, p.cars[0].q.z], ai: [p.cars[1].q.x, p.cars[1].q.z] }; })()`);
  worst = Math.max(worst, Math.hypot(got.me[0] - m.me[0], got.me[1] - m.me[1]), Math.hypot(got.ai[0] - m.ai[0], got.ai[1] - m.ai[1]));
}
check('the replay puts the cars where they really were (within 30 cm)', worst < 0.3, worst.toFixed(3) + ' m');
await ev(`(() => { const p = __apx.play; p.t = ${marks[1].t}; p.on = true; p.snap = true; return 1; })()`); await ev('__apx.frames(20); 1'); await shot('replay-2-tv');
const camsSeen = [];
for (let k = 0; k < 4; k++) { await ev(`__apx.press('KeyC'); __apx.frames(20); 1`); camsSeen.push(await ev(`__apx.play.cam`)); await shot('replay-3-cam-' + camsSeen.at(-1)); }
check('C changes the camera', new Set(camsSeen).size === 4, camsSeen);
const before = await ev(`__apx.play.k`); await ev(`__apx.press('ArrowDown'); __apx.frames(10); 1`);
check('down arrow follows another car, its name in the bar', await ev(`__apx.play.k !== ${before} && document.getElementById('rpWho').textContent === __apx.play.cars[__apx.play.k].name`), await ev(`__apx.play.k`));
await shot('replay-4-other-car');
await ev(`(() => { const s = document.getElementById('rpSeek'); s.value = 0; s.dispatchEvent(new Event('input')); __apx.frames(2); return 1; })()`);
check('the seek bar goes back to the grid: every car standing still', await ev(`__apx.play.t < 0.1 && __apx.play.cars.every(c => Math.abs(c.q.vx) < 0.5)`), await ev(`[__apx.play.t, __apx.play.cars.map(c => c.q.vx.toFixed(1)).join()]`));
await ev(`document.getElementById('rpSpeed').click(); 1`);
check('the speed button steps the speed', await ev(`__apx.play.speed === 2 && document.getElementById('rpSpeed').textContent === '2×'`), await ev(`__apx.play.speed`));
check('watching changed nothing of the race: lap clock as it was', await ev(`JSON.stringify(__apx.lapClock)`) === lapClock, [await ev(`JSON.stringify(__apx.lapClock)`), lapClock]);
await ev(`document.getElementById('rpShare').click(); 1`);
await until(`/\\?replay=[a-z0-9]{10}$/.test(document.getElementById('rpUrl').value) || /could not|Try again|limit/i.test(document.getElementById('rpMsg').textContent)`, 30, 'the share link');
const url = await ev(`document.getElementById('rpUrl').value`);
check('Share gives a link', /\?replay=[a-z0-9]{10}$/.test(url), await ev(`document.getElementById('rpMsg').textContent`));
await shot('replay-5-share');
const keepT = marks[2].t, here = await ev(`(() => { const p = __apx.play; p.on = false; p.t = ${keepT}; __apx.frames(1); return p.cars.map(c => [c.q.x, c.q.z]); })()`);
await ev(`__apx.press('Escape'); __apx.frames(2); 1`);
check('Esc goes back to the result', await ev(`__apx.state === 'results' && !__apx.play`), await ev('__apx.state'));
check('the player\'s car is back where the race left it', await ev(`Math.hypot(__apx.view.root.position.x - __apx.S.car.x, __apx.view.root.position.z - __apx.S.car.z) < 0.05`), 0);
if (/\?replay=/.test(url)) {
  await cmd('Runtime.evaluate', { expression: 'localStorage.clear(); 1' });
  await cmd('Page.navigate', { url: url.replace(/^https?:\/\/[^/]+\//, BASE) + '&mute&nostats' });
  await until(`window.__apx && __apx.state === 'replay' && !!__apx.play`, 180, 'the link to open the replay');
  check('the link opens the replay in a fresh copy, every car there', await ev(`__apx.play.cars.length === ${n}`), await ev(`__apx.play.cars.length`));
  const there = await ev(`(() => { const p = __apx.play; p.on = false; p.t = ${keepT}; __apx.frames(1); return p.cars.map(c => [c.q.x, c.q.z]); })()`);
  const diff = Math.max(...here.map((p, k) => Math.hypot(p[0] - there[k][0], p[1] - there[k][1])));
  check('the shared replay is the same race (every car within 1 cm)', diff < 0.01, diff);
  await ev(`(() => { const p = __apx.play; p.on = true; return 1; })()`); await ev('__apx.frames(30); 1'); await shot('replay-6-from-link');
}
await cmd('Page.navigate', { url: BASE + '?mute&nostats&replay=zzzzzzzzzz' });
await until(`window.__apx && __apx.state === 'title' && !document.getElementById('replayNote').classList.contains('hidden')`, 180, 'the broken link note');
check('a link to a replay that is not there says so on the title screen', /no longer here|could not/.test(await ev(`document.getElementById('replayNote').textContent`)), await ev(`document.getElementById('replayNote').textContent`));
await shot('replay-7-bad-link');
check('no errors on the page', !errs.length, errs);
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
