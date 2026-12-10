// What the player sees of a slipstream (src/tow.js), in a hidden copy of the game: nothing when driving alone; in a race
// from the back of the grid, the streaks and the Slipstream tag come on exactly while the car is in another's wake; and
// they are gone behind the pause menu. Last, what the streaks cost to draw (on and off in turn).
//   node tools/checks/tow-check.mjs [folder for a picture]      needs the dev server on port 5391 (or BASE=...); about a minute
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
const PORT = 9688, PROF = '/tmp/browser-gp-tow-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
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
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
const look = "({ air: +(__apx.S.tc.sim.simu.towK || 1).toFixed(3), kmh: Math.round(__apx.car.vx * 3.6) || 0, tag: document.getElementById('towTag').classList.contains('on'), streaks: !!__apx.view.root.getObjectByName('slipstream') && __apx.view.root.getObjectByName('slipstream').visible })";
// drive flat out for `secs`, the game stepped by hand; returns what was seen every tenth of a second
const drive = async secs => { const seen = []; await ev("__apx.key('ArrowUp', true); 1"); for (let k = 0; k < secs * 10; k++) { await ev('__apx.frames(6); 1'); seen.push(await ev(look)); } await ev("__apx.key('ArrowUp', false); 1"); return seen; };
const load = async rivals => {
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('apex.set.rivals', '${rivals}'); localStorage.setItem('apex.set.drive', '"pro"'); } catch {}` });
  await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&circuit=monza' });
  await until("window.__apx && window.__apx.state === 'title'", 180, 'the game to load');
  await ev("document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1"); await sleep(400);
  await ev("document.getElementById('toSetup').click(); 1"); await sleep(500); await ev("document.getElementById('startRace').click(); 1");
  await until("['intro', 'grid'].includes(__apx.state)", 90, 'the race to load'); await ev("__apx.press('Enter'); 1"); await until("__apx.state === 'grid'", 10, 'the grid');
  await ev('__apx.renderer.setAnimationLoop(null); 1'); for (let k = 0; k < 80 && await ev('__apx.state') !== 'drive'; k++) await ev('__apx.frames(30); 1');
};

await load(0);
const alone = await drive(2); // not for long: nobody is steering, and after about 6 s flat out from the grid the car runs off the straight
check('driving alone, flat out to ' + Math.max(...alone.map(s => s.kmh)) + ' km/h: clean air, no streaks, no tag', alone.every(s => s.air === 1 && !s.tag && !s.streaks) && Math.max(...alone.map(s => s.kmh)) > 60, alone.filter(s => s.tag || s.streaks || s.air !== 1).slice(0, 3));

// a car put 15 m ahead, going the same way at the same speed (a stand-in the aero is told of, kept there step by step)
await ev("window.__lead = { DynGCg: { pos: { x: 0, y: 0, az: 0 } }, DynGC: { vel: { x: 0 } }, aero: { Cd: __apx.S.tc.sim.simu.aero.Cd } }; window.__keep = () => { const g = __apx.S.tc.sim.simu, P = g.DynGCg.pos, L = window.__lead; L.DynGCg.pos.x = P.x + Math.cos(P.az) * 15; L.DynGCg.pos.y = P.y + Math.sin(P.az) * 15; L.DynGCg.pos.az = P.az; L.DynGC.vel.x = g.DynGC.vel.x; }; __apx.S.tc.sim.simu.wake = [window.__lead]; 1");
await ev("__apx.key('ArrowUp', true); 1"); // still flat out
const behind = []; for (let k = 0; k < 32; k++) { await ev('window.__keep(); __apx.frames(6); 1'); behind.push(await ev(look)); }
// the tow comes with speed (torcs/aero.js): none below 110 km/h, the whole of it from 170 km/h
const slow = behind.filter(s => s.kmh < 108), fast = behind.filter(s => s.kmh > 175);
console.log('     15 m behind a car at ' + behind[behind.length - 1].kmh + ' km/h: air ' + behind[behind.length - 1].air);
check('15 m behind another car below 110 km/h: still clean air, no streaks, no tag', slow.length > 0 && slow.every(s => s.air === 1 && !s.tag), slow.filter(s => s.air !== 1 || s.tag).slice(0, 3));
check('and above 175 km/h the car is in its wake', fast.length >= 2 && fast.every(s => s.air < 0.6), behind.map(s => s.kmh + ':' + s.air).join(' '));
check('with the tag and the streaks on', fast.slice(1).every(s => s.tag && s.streaks), fast.filter(s => !(s.tag && s.streaks)).slice(0, 3));
if (OUT) { await sleep(600); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/slipstream-real.jpg`, Buffer.from(r.result.data, 'base64')); }
await ev("__apx.S.tc.sim.simu.wake = []; __apx.key('ArrowUp', false); 1");
const after = []; for (let k = 0; k < 20; k++) { await ev('__apx.frames(6); 1'); after.push(await ev(look)); }
check('the car ahead gone: clean air, and within a second the tag is off', after.every(s => s.air === 1) && after.slice(10).every(s => !s.tag), after.slice(10).filter(s => s.tag).slice(0, 3));
await ev('__apx.tow(1); __apx.frames(40); 1');
if (OUT) { await sleep(600); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/slipstream.jpg`, Buffer.from(r.result.data, 'base64')); }
await ev("__apx.press('Escape'); 1"); await sleep(300);
const p = await ev(look);
check('paused: no streaks and no tag behind the pause menu', await ev('__apx.state') === 'pause' && !p.tag && !p.streaks, p);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
