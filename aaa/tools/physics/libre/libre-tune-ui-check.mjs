// The tuning panel (src/tune.js) in a hidden copy of the game, against a Worker with the tuning chat (worker/tune.js):
// the panel opens with the link, a slider changes the car, a message reaches Claude's side with the numbers and the
// driving, Claude's numbers arrive with an Apply button that sets them, engine power waits for R, and a slider gives
// the keys back to the car. Never against the live site: it makes a session and writes to it.
//   BASE=http://localhost:8791/ KEY=local-test-key node tools/physics/libre/libre-tune-ui-check.mjs [folder for pictures]
// (a local Worker: npm run build && npx wrangler@4 dev --port 8791 --var ADMIN_KEY:local-test-key --var TEST_COPY:1)
import { spawn } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
const LIVE = process.env.PHYS === 'live', PORT = 9673, PROF = '/tmp/browser-gp-tune-chrome', BASE = process.env.BASE || 'http://localhost:8791/', OUT = process.argv[2];
const KEY = process.env.KEYFILE ? readFileSync(process.env.KEYFILE, 'utf8').trim() : process.env.KEY || 'local-test-key';
if (/browsergp\.com|honkpop\.com/.test(BASE)) { console.error('not against the live site'); process.exit(2); }
if (OUT) mkdirSync(OUT, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const admin = async (path, body) => (await fetch(BASE + 'admin/api/' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();
const { code } = await admin('tune/new', { note: 'libre-tune-ui-check' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error'); return null; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } throw new Error('timed out waiting for ' + what); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (got !== undefined ? '  (' + JSON.stringify(got) + ')' : '')); if (!ok) bad++; };
const VK = { ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, KeyR: 82 };
const key = (code, down) => cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code === 'KeyR' ? 'r' : code, windowsVirtualKeyCode: VK[code] || 0 });
const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };

await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'navigator.getGamepads = () => [];' });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 810, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: `${BASE}?${LIVE ? '' : 'phys=libre&'}tune=${code}&circuit=monza&mute&nostats&notutor&nonews&nopodium` });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await until(`!!document.getElementById('tunePanel')`, 20, 'the panel');
check('the panel opens with the tuning link', true);
await ev(`localStorage.setItem('apex.libre.set.rivals', '0'); localStorage.setItem('apex.set.rivals', '0'); 1`);
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the grid');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
for (let k = 0; k < 80 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
await until(`document.querySelectorAll('#tuneKnobs input[type=range]').length === ${LIVE ? 15 : 17}`, 10, 'the sliders');
check((LIVE ? 15 : 17) + ' sliders, all at stock', await ev(`[...document.querySelectorAll('#tuneKnobs em')].every(e => /stock/.test(e.textContent))`));
const yaw0 = await ev(`(() => { const c = __apx.S.car, T = __apx.S.T, a = c.h - T.th[c.idx]; return { yaw: Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 57.3), idx: c.idx, h: c.h, th: T.th && T.th[c.idx] }; })()`);
check('the car points along the road at the start (the driving data\'s angle is measured from the road)', yaw0 && Math.abs(yaw0.yaw) < 5, yaw0);

await ev(`(() => { const s = document.querySelector('#tuneKnobs input[data-k=grip]'); s.value = 92; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })(); 1`);
if (LIVE) await ev('__apx.frames(30); 1');
const gripNow = await ev(LIVE ? `__apx.S.tc.tune.live.mu[0]` : `__apx.S.tc.raw.vehicle.trackEvolution.gripMultiplier`);
check('a slider changes the car at once', LIVE ? Math.abs(gripNow - 1.6 * 0.92) < 0.005 : gripNow === 0.92, gripNow);
check('the slider gives the keyboard back to the car', await ev(`document.activeElement === document.body || !document.activeElement || document.activeElement.type !== 'range'`));
await key('ArrowUp', true); for (let k = 0; k < 15; k++) { await ev('__apx.frames(12); 1'); await sleep(100); } await key('ArrowUp', false);
const kmh = await ev('Math.round(__apx.car.vx * 3.6)');
check('the keys still drive the car with the panel open', kmh > 60, kmh);
await shot('1-panel-driving');

await ev(`document.getElementById('tuneText').value = 'it slides on the way out of the first chicane'; document.getElementById('tuneSend').requestSubmit(); 1`);
await until(`[...document.querySelectorAll('#tuneChat .m.me')].length === 1`, 10, 'the message in the chat');
const thread = await admin('tune?code=' + code);
const m = thread.msgs && thread.msgs[0];
check('Claude\'s side gets the message, the numbers and the driving', m && m.who === 'friend' && m.data.setup.grip.v === 92 && m.data.setup.grip.d === 100 && m.data.drive.rows.length > 5 && m.data.where.circuit === 'monza',
  m && { text: m.text, grip: m.data.setup.grip, rows: m.data.drive.rows.length, where: m.data.where });
const summary = spawn('node', ['tools/physics/libre/tune-watch.mjs', code], { env: { ...process.env, BASE: BASE.replace(/\/$/, ''), KEY, ONCE: '1', ALL: '1', STATE: '/tmp/browser-gp-tune-watch' } });
let sumOut = ''; summary.stdout.on('data', d => sumOut += d); await new Promise(r => summary.on('close', r));
check('the watcher prints a short summary of it', /libre-tune-ui-check \(\w+\) message \d+ at/.test(sumOut) && /tyre grip % 92 \(stock 100\)/.test(sumOut) && /driving: /.test(sumOut), sumOut.split('\n').slice(0, 4));

await sleep(3500);
const nums = await admin('tune?code=' + code + '&numbers=1');
check('every set of numbers is kept on Claude\'s side without a message', nums.rows && nums.rows.some(r => r.numbers.grip === 92), nums.rows && nums.rows.map(r => r.numbers.grip));
const rec = readFileSync('/tmp/browser-gp-tune-watch/tuning-record.md', 'utf8');
check('the record file lists the tester\'s change', /tyre grip % 100 → 92/.test(rec) && /Numbers now: tyre grip % 92/.test(rec), rec.split('\n').slice(3, 8));
if (LIVE) {
  await admin('tune?code=' + code, { text: 'Try more front brake and more rear wing.', numbers: { bias: 52, wingR: 14, nonsense: 3 } });
  await until(`!!document.querySelector('#tuneChat .m:not(.me) button')`, 10, 'Claude\'s answer with its Apply button');
  check('the Apply button names only real numbers', await ev(`document.querySelector('#tuneChat .m:not(.me) button').textContent`) === 'Apply: Brake balance (front) 52, Rear wing 14', await ev(`document.querySelector('#tuneChat .m:not(.me) button').textContent`));
  const kmh0 = await ev('__apx.car.vx'); await ev(`document.querySelector('#tuneChat .m:not(.me) button').click(); __apx.frames(30); 1`);
  check('Apply makes the car again from the changed file, where it was', await ev(`__apx.S.tc.tune.live.file && __apx.S.tc.tune.values.wingR === 14 && __apx.S.tc.tune.values.bias === 52`), await ev(`({ live: __apx.S.tc.tune.live, v: __apx.S.tc.tune.values })`));
  check('the numbers are kept for the next car', await ev(`JSON.parse(localStorage.getItem('apex.libre.tune.${code}')).wingR`) === 14);
  check('no script errors', errs.length === 0, errs.slice(0, 3));
  console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
}
await admin('tune?code=' + code, { text: 'Try more front brake and less power.', numbers: { bias: 60, power: 80, nonsense: 3 } });
await until(`!!document.querySelector('#tuneChat .m:not(.me) button')`, 10, 'Claude\'s answer with its Apply button');
check('the Apply button names only real numbers', await ev(`document.querySelector('#tuneChat .m:not(.me) button').textContent`) === 'Apply: Brake balance (front) 60, Engine power 80', await ev(`document.querySelector('#tuneChat .m:not(.me) button').textContent`));
await ev(`document.querySelector('#tuneChat .m:not(.me) button').click(); 1`);
const after = await ev(`({ bias: +__apx.S.tc.tune.live.bias.toFixed(3), pending: __apx.S.tc.tune.pending })`);
check('Apply sets brake balance now and holds engine power for R', after.bias === 0.6 && after.pending === true, after);
await shot('2-claude-answer');
await key('KeyR', true); await key('KeyR', false); await ev('__apx.frames(5); 1');
check('R makes the car again with the new power', await ev(`!__apx.S.tc.tune.pending && __apx.S.tc.tune.values.power === 80 && __apx.S.tc.tune.live.bias > 0.599`), await ev(`({ pending: __apx.S.tc.tune.pending, values: __apx.S.tc.tune.values })`));
check('the numbers are kept for the next car', await ev(`JSON.parse(localStorage.getItem('apex.libre.tune.${code}')).power`) === 80);
check('no script errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
