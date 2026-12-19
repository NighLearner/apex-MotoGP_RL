// The two dashes (Settings, Dash: Classic and Round) in a hidden copy of the game: the tile switches the dash at once,
// from the main menu's Settings and from the pause menu's; the choice is kept over a reload; Round shows the gear, speed,
// rpm and the ring's number, and they move while driving; the gear number rolls and the shift lights fill in both dashes;
// and with the longest values in (329 km/h, 18880 rpm, 100%, Slipstream) nothing spills out of its part of the dash or
// off the screen at 1280x720 and 1024x640 (PHONE=1: a phone, where the dash must also keep clear of the touch buttons).
//   node tools/checks/dash-check.mjs [folder for pictures]      needs the game on port 5391 (or BASE=...); about two minutes
//   CANARY=1: the Round speed number drawn too big, to prove the test still catches a spill (it must then fail)
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
const PHONE = !!process.env.PHONE, PORT = PHONE ? 9781 : 9780, PROF = '/tmp/dash-round-check-chrome' + (PHONE ? '-phone' : ''), OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
const SIZES = PHONE ? [[844, 390], [740, 360], [932, 430]] : [[1280, 720], [1024, 640]];
if (OUT) mkdirSync(OUT, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', `--window-size=${SIZES[0][0]},${SIZES[0][1]}`, 'about:blank'], { stdio: 'ignore' });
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
const size = async (w, h) => { await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: PHONE ? 2 : 1, mobile: PHONE, ...(PHONE ? { screenWidth: w, screenHeight: h, screenOrientation: { type: 'landscapePrimary', angle: 90 } } : {}) }); await ev(`dispatchEvent(new Event('resize')); 1`); await sleep(300); };
// a picture of the dash with some road round it (the page's own units, scaled to the screen's)
const shot = async name => {
  if (!OUT) return; await sleep(500);
  const r = await ev(`(() => { const b = document.getElementById('dial').getBoundingClientRect(), k = visualViewport.scale; return { x: Math.max(0, b.left - 40) * k, y: Math.max(0, b.top - 40) * k, width: (b.width + 80) * k, height: (b.height + 52) * k }; })()`);
  const p = await cmd('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 1 } }); if (!p.result) { console.log('     no picture: ' + JSON.stringify(p.error || r)); return; } writeFileSync(`${OUT}/${name}.png`, Buffer.from(p.result.data, 'base64'));
};
const whole = async name => { if (!OUT) return; await sleep(500); const p = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(p.result.data, 'base64')); };

await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
if (PHONE) { await cmd('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', platform: 'Linux armv81' }); await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); }
await size(...SIZES[0]);
const open = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&circuit=monza' }); await until("window.__apx && window.__apx.state === 'title'", 180, 'the game to load'); };
const tile = () => ev(`document.querySelector('#settingsTiles [data-tile=dash] em').textContent`);
const round = () => ev(`document.documentElement.classList.contains('rdash')`);
const press = () => ev(`document.querySelector('#settingsTiles [data-tile=dash]').click(); 1`);

const openSettings = async () => {
  await ev("document.getElementById('titleGo').click(); 1"); await sleep(400);
  await ev(`document.querySelector('#menuList [data-go=settings]').click(); 1`); await until(`__apx.state === 'settings'`, 5, 'Settings');
};
const savedDash = () => ev(`localStorage.getItem('apex.set.dash')`);
await open();
check('a first visit has the Round dash', await ev('__apx.dash') === 'round' && await round(), await ev('__apx.dash'));
await openSettings();
check('Settings has a Dash tile showing Round', await tile() === 'Round', await tile());
await press();
check('pressing it: Classic at once, and kept', await tile() === 'Classic' && !await round() && await savedDash() === '"classic"', [await tile(), await round(), await savedDash()]);
await open();
check('a saved Classic choice survives a reload', !await round() && await ev('__apx.dash') === 'classic', await ev('__apx.dash'));
await openSettings();
await press();
check('pressing it again: Round at once, and kept', await tile() === 'Round' && await round() && await savedDash() === '"round"', [await tile(), await round(), await savedDash()]);
await open();
check('after a reload the dash is still Round', await round() && await ev('__apx.dash') === 'round', [await round(), await ev('__apx.dash')]);

// a race on auto drive, the game stepped by hand
await ev('__apx.startGrid(); __apx.auto(true); __apx.renderer.setAnimationLoop(null); 1');
for (let k = 0; k < 120 && await ev('__apx.state') !== 'drive'; k++) await ev('__apx.frames(30); 1');
check('the race is under way', await ev('__apx.state') === 'drive', await ev('__apx.state'));
const read = () => ev(`({ gear: document.getElementById('gear').textContent, roll: document.getElementById('gearWin').className, lights: +document.getElementById('shift').dataset.n || 0, kmh: +document.querySelector('#speed b').textContent, rpm: +document.getElementById('rpmT').textContent, ring: document.getElementById('rdRev').textContent, tach: parseFloat(document.querySelector('#rdBack .rimR').getAttribute('stroke-dasharray')), arc: parseFloat(document.querySelector('#rdBack .fb').getAttribute('stroke-dasharray')), thr: parseFloat(document.getElementById('rdThr').style.width) || 0 })`);
const drive = async n => { const seen = []; for (let k = 0; k < n; k++) { await ev('__apx.frames(4); 1'); seen.push(await read()); } return seen; };
const rolled = seen => { const gears = new Set(seen.map(s => s.gear)), ups = seen.filter((s, i) => i && s.gear !== seen[i - 1].gear && /up/.test(s.roll)).length, rolls = seen.filter((s, i) => i && s.gear !== seen[i - 1].gear && /up|down/.test(s.roll)).length; return { gears: [...gears], ups, rolls, lights: Math.max(...seen.map(s => s.lights)), litSome: seen.some(s => s.lights > 0 && s.lights < 7) }; };
const R1 = await drive(90), r1 = rolled(R1), last = R1[R1.length - 1];
check(`Round shows the speed (${last.kmh} km/h), rpm (${last.rpm}) and the ring's number (${last.ring})`, last.kmh > 40 && last.rpm > 3000 && /^\d{1,3}%$/.test(last.ring) && last.arc > 0, last);
check('the ring and the throttle bar move with the car', new Set(R1.map(s => s.ring)).size > 3 && R1.some(s => s.thr > 5), R1.slice(-5));
check('Round: the right rim follows the revs through the shifts', R1.every(s => s.tach === s.arc) && R1.some((s, i) => i && s.tach < R1[i - 1].tach - 10), R1.slice(-5));
check(`Round: the gear number rolls up on each upshift (gears ${r1.gears.join(' ')}, ${r1.ups} rolls)`, r1.gears.length >= 3 && r1.ups >= 2, r1);
check(`Round: the shift lights fill in and reach all seven (most ${r1.lights})`, r1.litSome && r1.lights === 7, r1);
const vis = () => ev(`({ ring: getComputedStyle(document.getElementById('rdBack')).display !== 'none', bar: getComputedStyle(document.getElementById('revs')).display !== 'none', gearIn: !!document.getElementById('gearWin').closest('#gearBox') })`);
check('Round: the ring is drawn and the Classic bar of revs is not', JSON.stringify(await vis()) === JSON.stringify({ ring: true, bar: false, gearIn: true }), await vis());
await shot('round-driving' + (PHONE ? '-phone' : ''));
await whole('round-screen' + (PHONE ? '-phone' : ''));

// Sample both digits halfway through a shift with the car stopped. Reversing the shift reverses
// both the travel and the size change. Checking only the class misses a broken CSS animation.
const roll = direction => ev(`(() => {
  const win = document.getElementById('gearWin'), digit = document.getElementById('gear'), old = document.getElementById('gearOld');
  win.className = ''; void win.offsetWidth; win.className = '${direction}';
  const animations = win.getAnimations({ subtree: true });
  for (const a of animations) { a.pause(); a.currentTime = 160; }
  const readDigit = el => {
    const style = getComputedStyle(el), m = new DOMMatrix(style.transform);
    return { alpha: +style.opacity, scale: m.a, y: m.f };
  };
  const result = { incoming: readDigit(digit), outgoing: readDigit(old), count: animations.length };
  win.className = '';
  return result;
})()`);
const reduced = await ev("matchMedia('(prefers-reduced-motion: reduce)').matches");
for (const direction of ['up', 'down']) {
  const sample = await roll(direction), { incoming: a, outgoing: b, count } = sample, sign = direction === 'up' ? 1 : -1;
  const crosses = count === 2 && Math.abs(a.alpha - .5) < .05 && Math.abs(b.alpha - .5) < .05;
  check('Round: ' + direction + (reduced ? 'shift respects reduced motion' : 'shift crosses at 160 ms with both digits moving'),
    reduced ? count === 0 : crosses && sign * (a.y - b.y) > 15 && sign * (b.scale - a.scale) > .1, sample);
}

// Trigger the actual slipstream signal with the game clock stopped, then allow the CSS to settle.
const glow = async amount => {
  await ev(`__apx.tow(${amount}); __apx.frames(36); 1`);
  await sleep(120);
  return ev(`({ lit: +getComputedStyle(document.querySelector('#rdBack .boost')).opacity, label: document.getElementById('rdState').classList.contains('on') })`);
};
const inTow = await glow(1);
check('Round: slipstream illuminates the dial', inTow.lit === 1 && inTow.label, inTow);
await shot('round-slipstream' + (PHONE ? '-phone' : ''));
const clear = await glow(0);
check('Round: the light clears in clean air', clear.lit === 0 && !clear.label, clear);
await ev('__apx.tow(-1); 1');

// the pause menu's Settings switches it too, at once
await ev("__apx.press('Escape'); 1"); await sleep(300);
await ev(`document.querySelector('[data-pause=settings]').click(); 1`); await until(`__apx.state === 'settings'`, 5, 'Settings from the pause menu');
await press();
check('from the pause menu: Classic at once', !await round() && await tile() === 'Classic', [await round(), await tile()]);
check('Classic: the bar of revs is drawn and the ring is not', JSON.stringify(await vis()) === JSON.stringify({ ring: false, bar: true, gearIn: true }), await vis());
await ev(`__apx.press('Escape'); 1`); await sleep(300);
if (await ev('__apx.state') === 'pause') { await ev(`document.querySelector('[data-pause=resume]').click(); 1`); await sleep(300); }
check('back to the race', await ev('__apx.state') === 'drive', await ev('__apx.state'));
const R2 = await drive(240), r2 = rolled(R2);
check(`Classic: the gear still rolls (gears ${r2.gears.join(' ')}, ${r2.rolls} rolls) and the shift lights still fill (most ${r2.lights})`, r2.rolls >= 1 && r2.lights >= 5, r2);
await shot('classic-driving' + (PHONE ? '-phone' : ''));

// the longest values, set by hand with the game stood still
const worst = (g, on) => ev(`(() => { document.querySelector('#speed b').textContent = '329'; document.getElementById('rpmT').textContent = '18880'; document.getElementById('rdRev').textContent = '100%'; document.getElementById('gear').textContent = '${g}'; document.getElementById('gearWin').className = ''; document.getElementById('rdState').classList.toggle('on', ${on}); for (const i of document.getElementById('shift').children) i.classList.add('on'); return 1; })()`);
// every piece of text inside its part (the ring's disc, the gauge's disc, the middle), none on another, the dash on the
// screen, and on a phone clear of the touch buttons
const fits = round => ev(`(() => {
  const out = [], R = e => e.getBoundingClientRect(), ink = e => { const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(), b = R(e); return { left: t.left, right: t.right, top: b.top, bottom: b.bottom }; }; // the text's own width; its height from the element, whose line height is set to the font size
  const d = R(document.getElementById('dial'));
  if (d.left < 0 || d.right > innerWidth || d.top < 0 || d.bottom > innerHeight) out.push('dash off the screen ' + [d.left, d.top, d.right, d.bottom].map(Math.round));
  const texts = ${round} ? { ringLabel: '#rdRing span', ringValue: '#rdRev', gear: '#gear', state: '#rdState', speed: '#speed b', speedLabel: '#speed span', rpm: '#rpmT', rpmLabel: '#rpm span' } : { speed: '#speed b', speedLabel: '#speed span', gear: '#gear', rpm: '#rpmT', rpmLabel: '#rpm span' };
  const box = {}; for (const [k, s] of Object.entries(texts)) box[k] = ink(document.querySelector(s));
  const inDisc = (b, c, name) => { const r = R(c), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, rad = r.width / 2 - 2; for (const [x, y] of [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]]) if (Math.hypot(x - cx, y - cy) > rad) { out.push(name + ' spills out of its circle (' + Math.round(Math.hypot(x - cx, y - cy)) + ' from the middle, radius ' + Math.round(rad) + ')'); return; } };
  const outDisc = (b, c, name) => { const r = R(c), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, rad = r.width / 2; for (const [x, y] of [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]]) if (Math.hypot(x - cx, y - cy) < rad) { out.push(name + ' runs under a circle'); return; } };
  if (${round}) {
    const [L, Rd] = document.querySelectorAll('#rdBack .disc');
    inDisc(box.ringLabel, L, 'ring label'); inDisc(box.ringValue, L, 'ring number');
    for (const k of ['speed', 'speedLabel', 'rpm', 'rpmLabel']) inDisc(box[k], Rd, k);
    for (const k of ['gear', 'state']) { outDisc(box[k], L, k); outDisc(box[k], Rd, k); }
    const sl = R(document.querySelector('#rdBack .slab')); for (const k of ['gear', 'state']) if (box[k].left < sl.left || box[k].right > sl.right || box[k].bottom > sl.bottom) out.push(k + ' spills out of the middle');
    const sh = R(document.getElementById('shift')); box.shift = sh; outDisc(sh, L, 'shift lights'); outDisc(sh, Rd, 'shift lights');
    const pd = R(document.getElementById('rdPed')); outDisc(pd, L, 'pedal bar'); outDisc(pd, Rd, 'pedal bar'); box.pedals = pd;
  } else {
    for (const k of ['speed', 'speedLabel']) { const b = R(document.getElementById('speed')); if (box[k].left < b.left - 1 || box[k].right > b.right + 1) out.push(k + ' spills out'); }
    for (const k of ['rpm', 'rpmLabel']) { const b = R(document.getElementById('rpm')); if (box[k].left < b.left - 1 || box[k].right > b.right + 1) out.push(k + ' spills out'); }
  }
  const ks = Object.keys(box); for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const a = box[ks[i]], b = box[ks[j]]; if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.push(ks[i] + ' on ' + ks[j]); }
  const tc = document.getElementById('touch');
  if (tc && getComputedStyle(tc).display !== 'none') for (const g of tc.querySelectorAll('.tGroup, .tTop')) { const b = R(g); if (b.width && d.left < b.right && b.left < d.right && d.top < b.bottom && b.top < d.bottom) out.push('dash under the touch buttons ' + (g.className || g.id)); }
  return out;
})()`);
if (process.env.CANARY) await ev(`document.head.insertAdjacentHTML('beforeend', '<style>:root.rdash #speed b{font-size:64px!important;line-height:64px!important}</style>'); 1`); // CANARY=1: a speed number too big for its gauge, which the test must catch
for (const [w, h] of SIZES) {
  for (const kind of ['round', 'classic']) {
    if ((kind === 'round') !== await round()) await ev(`document.documentElement.classList.toggle('rdash')`);
    await size(w, h);
    for (const [g, on] of [['8', true], ['N', true], ['R', false]]) { await worst(g, on); const f = await fits(kind === 'round'); check(`${w}x${h} ${kind}, gear ${g}${on ? ', Slipstream' : ''}: nothing spills out or overlaps`, f && f.length === 0, f); }
    await shot(`${kind}-longest-${w}x${h}`);
  }
}
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
