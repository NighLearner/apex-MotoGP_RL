// Race replays in a hidden copy of the game: a race is recorded while it is driven, the result offers it, the replay puts
// every car where it really was, the cameras and the seek bar work, watching changes nothing of the race, Share gives
// a link, and the link opens the same race in a fresh copy of the game. A broken link says so on the title screen.
// Save clip gives a video file that plays (recorded at 1x, stopped by Stop or at the replay's end), Photo a PNG at the
// screen's drawing size, and the bar still fits a phone's screen.
//   node tools/checks/replay-check.mjs [folder for pictures and the saved files] [circuit]   needs the dev server on 5391 (BASE=)
//   LONG=1 drives a longer race and records a whole 30-second clip
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = +process.env.CDP_PORT || 9661, PROF = '/tmp/browser-gp-replay-chrome-' + PORT, OUT = process.argv[2], CIRCUIT = process.argv[3] || 'monza', BASE = process.env.BASE || 'http://localhost:5391/';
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
if (process.env.LONG) for (let k = 0; k < 6; k++) await ev('__apx.frames(400); 1'); // a race long enough for a 30-second clip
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
// the Director camera: never inside anything, and the car it shows in view (not behind a stand, building, fence or
// tree) nearly all the time; 25 s of the race judged every 0.1 s
{
  await ev(`(() => { const p = __apx.play; p.cam = 'dir'; p.t = ${marks[0].t}; p.on = true; p.speed = 1; p.snap = true; p.spot = null; return 1; })()`);
  const rows = []; for (let f = 0; f < 250; f++) rows.push(await ev(`(() => { __apx.frames(6); const p = __apx.play, q = p.cars[p.k].q, s = p.spot; if (!s || p.t >= p.len) return null; return [s.roof || __apx.sees(s, q.x, q.y + 0.8, q.z) ? 1 : 0, s.roof || __apx.sightGrid.tallest(s.x, s.z, 2) < s.y - 1 ? 1 : 0]; })()`));
  const ok = rows.filter(Boolean), hid = ok.filter(r => !r[0]).length, inside = ok.filter(r => !r[1]).length; let run = 0, longest = 0; for (const r of ok) { run = r[0] ? 0 : run + 1; longest = Math.max(longest, run); }
  check('the Director camera is never inside a stand, building, fence or tree', ok.length > 50 && inside === 0, { moments: ok.length, inside });
  check('the Director camera sees the car it shows (hidden under 8% of the time, never over 0.6 s)', ok.length > 50 && hid / ok.length < 0.08 && longest <= 6, { moments: ok.length, hidden: hid, longest: longest / 10 + ' s' });
}
await ev(`(() => { const p = __apx.play; p.t = ${marks[1].t}; p.on = true; p.snap = true; return 1; })()`); await ev('__apx.frames(20); 1'); await shot('replay-2-tv');
const camsSeen = [];
for (let k = 0; k < 4; k++) { await ev(`__apx.press('KeyC'); __apx.frames(20); 1`); camsSeen.push(await ev(`__apx.play.cam`)); await shot('replay-3-cam-' + camsSeen.at(-1)); }
check('C changes the camera', new Set(camsSeen).size === 4, camsSeen);
const before = await ev(`__apx.play.k`); await ev(`__apx.press('ArrowDown'); __apx.frames(10); 1`);
check('down arrow follows another car, its name in the bar', await ev(`__apx.play.k !== ${before} && document.getElementById('rpName').textContent === __apx.play.cars[__apx.play.k].name`), await ev(`__apx.play.k`));
await shot('replay-4-other-car');
await ev(`(() => { const s = document.getElementById('rpSeek'), r = s.getBoundingClientRect(), o = { clientX: r.left - 5, clientY: r.top + r.height / 2, button: 0, pointerId: 7, bubbles: true }; s.dispatchEvent(new PointerEvent('pointerdown', o)); __apx.frames(1); s.dispatchEvent(new PointerEvent('pointerup', o)); __apx.frames(2); return 1; })()`);
check('the seek bar goes back to the grid: every car standing still', await ev(`__apx.play.t < 0.1 && __apx.play.cars.every(c => Math.abs(c.q.vx) < 0.5)`), await ev(`[__apx.play.t, __apx.play.cars.map(c => c.q.vx.toFixed(1)).join()]`));
await ev(`document.getElementById('rpSpeed').click(); 1`);
check('the speed button steps the speed', await ev(`__apx.play.speed === 2 && document.getElementById('rpSpeed').textContent === '2×'`), await ev(`__apx.play.speed`));
check('watching changed nothing of the race: lap clock as it was', await ev(`JSON.stringify(__apx.lapClock)`) === lapClock, [await ev(`JSON.stringify(__apx.lapClock)`), lapClock]);
await ev(`document.getElementById('rpShare').click(); 1`);
await until(`/\\?replay=[a-z0-9]{10}$/.test(document.getElementById('rpUrl').value) || /could not|Try again|limit/i.test(document.getElementById('rpMsg').textContent)`, 30, 'the share link');
const url = await ev(`document.getElementById('rpUrl').value`);
check('Share gives a link', /\?replay=[a-z0-9]{10}$/.test(url), await ev(`document.getElementById('rpMsg').textContent`));
await shot('replay-5-share');
// Save clip and Photo: files saved on this computer, nothing sent anywhere
await cmd('Page.setDownloadBehavior', OUT ? { behavior: 'allow', downloadPath: OUT } : { behavior: 'deny' });
const step = n => ev(`(async () => { for (let i = 0; i < ${n}; i++) { __apx.frames(1); await new Promise(r => setTimeout(r, 6)); } return 1; })()`);
const lastFile = re => ev(`(async () => { const f = __apx.saved.findLast(f => ${re}.test(f.name)); if (!f) return null; const b = new Uint8Array(await f.blob.slice(0, 24).arrayBuffer()), dv = new DataView(b.buffer);
  const o = { name: f.name, type: f.type, size: f.size, magic: String.fromCharCode(...b.slice(4, 8)), ebml: b[0] === 0x1a && b[1] === 0x45, sig: [...b.slice(0, 8)].join(), w: dv.getUint32(16), h: dv.getUint32(20) };
  if (/^video/.test(f.type)) { const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(f.blob);
    await new Promise((r, j) => { v.onloadedmetadata = r; v.onerror = () => j(new Error('the video does not open: ' + (v.error && v.error.message))); });
    v.currentTime = Math.min(v.duration, 1e3) / 2; await new Promise(r => v.onseeked = r); Object.assign(o, { dur: v.duration, vw: v.videoWidth, vh: v.videoHeight }); }
  return o; })()`);
const clipOf = async (from, frames, stop) => {
  await ev(`(() => { const p = __apx.play; p.on = true; p.speed = 2; p.t = ${from}; p.snap = true; p.spot = null; __apx.frames(1); document.getElementById('rpClip').click(); return 1; })()`);
  await until(`!!(__apx.clip && __apx.clip.r)`, 20, 'the clip to start');
  const state = await ev(`({ on: __apx.play.on, speed: __apx.play.speed, rec: document.getElementById('s-replay').classList.contains('rec'), seek: document.getElementById('rpSeek').checkVisibility() ? 'shown' : 'none' })`);
  await step(frames);
  const shown = await ev(`parseFloat(document.getElementById('rpRecT').textContent)`);
  if (stop) await ev(`document.getElementById('rpStop').click(); 1`);
  await until(`!__apx.clip && !document.getElementById('s-replay').classList.contains('rec')`, 30, 'the clip to be saved');
  return { state, shown, file: await lastFile('/-replay\\.(mp4|webm)$/') };
};
const gl = await ev(`[__apx.renderer.domElement.width, __apx.renderer.domElement.height]`), clipWH = [2 * Math.floor(Math.min(1, 1920 / gl[0], 1080 / gl[1]) * gl[0] / 2), 2 * Math.floor(Math.min(1, 1920 / gl[0], 1080 / gl[1]) * gl[1] / 2)];
const savedN = await ev(`__apx.saved.length`);
const a = await clipOf(5, 180, true);
check('Save clip plays the replay at 1x while it records, the seek bar hidden', a.state.on && a.state.speed === 1 && a.state.rec && a.state.seek === 'none', a.state);
check('the bar counts the seconds recorded', Math.abs(a.shown - 3) < 0.15, a.shown);
const f = a.file;
check('Stop saves a video file named after the circuit', !!f && f.size > 50000 && (f.type === 'video/mp4' ? f.magic === 'ftyp' && /\.mp4$/.test(f.name) : f.ebml && /\.webm$/.test(f.name)) && f.name.startsWith(`browser-gp-${CIRCUIT}-replay.`) && await ev(`__apx.saved.length`) > savedN, f);
check('the clip opens and plays: 3 s long, the screen\'s shape', !!f && Math.abs(f.dur - 3) < 0.2 && f.vw === clipWH[0] && f.vh === clipWH[1], f && [f.dur, f.vw, f.vh, clipWH]);
console.log('     clip: ' + (f && [f.type, (f.size / 1e6).toFixed(2) + ' MB', f.dur.toFixed(2) + ' s', f.vw + 'x' + f.vh].join(', ')));
const len = await ev(`__apx.play.len`), b = await clipOf(len - 1.5, 150, false);
check('a clip stops by itself at the end of the replay', !!b.file && Math.abs(b.file.dur - 1.5) < 0.2 && b.file.name.startsWith(`browser-gp-${CIRCUIT}-replay.`), b.file && b.file.dur);
if (process.env.LONG) {
  const c = await clipOf(1, 1900, false);
  check('a clip stops by itself at 30 seconds', !!c.file && Math.abs(c.file.dur - 30) < 0.2, c.file && c.file.dur);
  console.log('     30 s clip: ' + (c.file && [(c.file.size / 1e6).toFixed(2) + ' MB', c.file.dur.toFixed(2) + ' s', c.file.vw + 'x' + c.file.vh].join(', ')));
}
await ev(`(() => { const p = __apx.play; p.on = true; p.speed = 1; p.t = 9; p.snap = true; p.spot = null; __apx.frames(20); return 1; })()`);
await shot('replay-6-bar');
await ev(`document.getElementById('rpClip').click(); 1`); await until(`!!(__apx.clip && __apx.clip.r)`, 20, 'the clip to start'); await step(40); await shot('replay-7-recording');
await ev(`document.getElementById('rpStop').click(); 1`); await until(`!__apx.clip`, 30, 'the clip to be saved');
await ev(`(() => { __apx.frames(2); document.getElementById('rpPhoto').click(); return 1; })()`); await step(3);
await until(`__apx.saved.some(f => /-photo\\.png$/.test(f.name))`, 20, 'the photo');
const ph = await lastFile('/-photo\\.png$/'), glNow = await ev(`[__apx.renderer.domElement.width, __apx.renderer.domElement.height]`);
check('Photo saves a PNG at the screen\'s full drawing size', ph && ph.type === 'image/png' && ph.sig === '137,80,78,71,13,10,26,10' && ph.w === glNow[0] && ph.h === glNow[1] && ph.name === `browser-gp-${CIRCUIT}-photo.png`, [ph, glNow]);
const look = await ev(`(async () => { const f = __apx.saved.findLast(f => /-photo\\.png$/.test(f.name)), im = await createImageBitmap(f.blob), c = new OffscreenCanvas(64, 36), x = c.getContext('2d'); x.drawImage(im, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let s = 0, s2 = 0; for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; s += l; s2 += l * l; } const n = d.length / 4, m = s / n; return { mean: m, sd: Math.sqrt(s2 / n - m * m) }; })()`);
check('the photo holds a picture (not one flat colour)', look && look.sd > 12 && look.mean > 20, look);
const hidden = await ev(`['rpBar', 'rpTower', 'rpTop'].every(id => getComputedStyle(document.getElementById(id)).display === 'none') && document.getElementById('s-replay').classList.contains('photo') && !__apx.play.on`);
check('Photo stops the replay and hides the screen\'s buttons', hidden, hidden);
const camAt = () => ev(`(() => { const q = __apx.play.cars[__apx.play.k].q, c = __apx.camera.position; return [c.x, c.y, c.z, Math.hypot(c.x - q.x, c.y - q.y - 0.6, c.z - q.z), c.y - q.y]; })()`);
const c0 = await camAt();
await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: 500, y: 300, button: 'left', buttons: 1, clickCount: 1 });
for (let x = 520; x <= 760; x += 40) await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 300, button: 'left', buttons: 1 });
await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 760, y: 300, button: 'left', buttons: 0, clickCount: 1 });
await ev('__apx.frames(2); 1'); const c1 = await camAt();
check('in Photo a drag turns the camera round the car', Math.hypot(c1[0] - c0[0], c1[2] - c0[2]) > 1 && Math.abs(c1[3] - c0[3]) < 0.05 && c1[4] > 0.3, [c0, c1]);
await shot('replay-8-photo');
await ev(`__apx.press('Escape'); __apx.frames(2); 1`);
check('Esc leaves Photo, the bar comes back, still in the replay', await ev(`__apx.state === 'replay' && !__apx.play.photo && getComputedStyle(document.getElementById('rpBar')).display !== 'none'`), await ev('__apx.state'));
// the bar on a phone's screen (the game lays a phone out 1040 wide)
await cmd('Emulation.setDeviceMetricsOverride', { width: 1040, height: 460, deviceScaleFactor: 1, mobile: false });
await ev(`document.documentElement.classList.add('phone'); document.getElementById('hints').classList.add('hidden'); dispatchEvent(new Event('resize')); __apx.frames(3); 1`);
const fits = await ev(`[...document.querySelectorAll('#rpBar > *')].filter(e => getComputedStyle(e).display !== 'none').every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })`);
check('on a phone\'s screen every button of the bar is on the screen', fits, fits);
await shot('replay-9-phone');
await ev(`document.documentElement.classList.remove('phone'); document.getElementById('hints').classList.remove('hidden'); 1`);
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }); await ev(`dispatchEvent(new Event('resize')); __apx.frames(2); 1`);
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
  await ev(`(() => { const p = __apx.play; p.on = true; return 1; })()`); await ev('__apx.frames(30); 1'); await shot('replay-10-from-link');
}
await cmd('Page.navigate', { url: BASE + '?mute&nostats&replay=zzzzzzzzzz' });
await until(`window.__apx && __apx.state === 'title' && !document.getElementById('replayNote').classList.contains('hidden')`, 180, 'the broken link note');
check('a link to a replay that is not there says so on the title screen', /no longer here|could not/.test(await ev(`document.getElementById('replayNote').textContent`)), await ev(`document.getElementById('replayNote').textContent`));
await shot('replay-11-bad-link');
check('no errors on the page', !errs.length, errs);
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
