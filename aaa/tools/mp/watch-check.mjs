// The end of a room's race from one real copy of the game (hidden Chrome) with two scripted players beside it:
// the finish shot, watching the cars still racing, retiring from the pause menu, the clock, "did not finish", the award
// ceremony, the result.
//   node tools/mp/watch-check.mjs [folder for pictures]      needs the dev server on port 5391; takes about 2 minutes
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { buildTrack, fitRunoff } from '../../src/track.js';
const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', OUT = process.argv[2];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8')), T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11);

// a scripted player: joins the room and, while "driving", reports a car running along the middle of the road at a steady speed
function player(name, room, speed) {
  const ws = new WebSocket(`${WS}?name=${name}&team=mclaren&room=${room}`), p = { ws, got: [], id: 0, name, s: 0, laps: 1, driving: false };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t !== 'pose' && m.t !== 'pong') p.got.push(m); if (m.t === 'start' && m.warm) ws.send(JSON.stringify({ t: 'ready' })); if (m.t === 'hello') { p.id = m.id; res(p); } }; });
  p.send = m => ws.send(JSON.stringify(m)); p.seen = t => p.got.filter(m => m.t === t);
  p.go = from => { p.s = from; p.laps = 1; p.driving = true; }; p.stop = () => { p.driving = false; };
  let last = Date.now();
  p.timer = setInterval(() => { const now = Date.now(), dt = (now - last) / 1000; last = now; if (!p.driving || ws.readyState !== 1) return;
    p.s += speed * dt; if (p.s >= T.len) { p.s -= T.len; p.laps++; }
    const i = Math.round(p.s / T.ds) % T.N, h = T.th[i];
    p.send({ t: 'pose', p: [+T.x[i].toFixed(2), +(T.y[i] + 0.33).toFixed(3), +T.z[i].toFixed(2), +h.toFixed(4), 0, 0, speed, 0, +p.s.toFixed(1), p.laps, +(Math.sin(h) * speed).toFixed(2), +(Math.cos(h) * speed).toFixed(2), 0, now, 0] }); }, 33);
  return p;
}

// the real game
const prof = `${tmpdir()}/browser-gp-watch`; fs.rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9655', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9655/json/new?about:blank', { method: 'PUT' })).json(); } catch { await sleep(500); } }
const cdp = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => cdp.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
cdp.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 70) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } check('waited for ' + what, false, await ev('__apx.state')); return false; };
const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); fs.writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza&pr=0.6&relay' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=multi]').click(); 1`); await sleep(300);
await ev(`document.getElementById('mpCreate').click(); 1`); await until(`__apx.mp && __apx.mp.room`, 20, 'a room');
const code = await ev('__apx.mp.room'), me = await ev('__apx.mp.id');
const bob = await player('Bob', code, 52).ready, cy = await player('Cy', code, 44).ready;
await until(`__apx.mp.players.length === 3`, 20, 'three players'); await sleep(1500);
const start = async () => { bob.got.length = cy.got.length = 0; bob.stop(); cy.stop(); await ev(`document.getElementById('mpStart').click(); 1`); await until(`__apx.state === 'drive' && !__apx.warm`, 90, 'the lights'); bob.go(400); cy.go(250); await sleep(1500); };
const disp = id => ev(`getComputedStyle(document.getElementById('${id}')).display`);
const rows = () => ev(`[...document.querySelectorAll('#resultsTable tr')].slice(1).map(r => r.innerText.replace(/\\s+/g, ' '))`);
// when a room's race is over the award ceremony plays first: how many stand on the podium, a picture, then Enter to skip to the result
const ceremony = async (n, pic) => { const ok = await until(`__apx.state === 'podium'`, 8, 'the ceremony'); check(`the ceremony plays, with ${n} on the podium`, ok && await ev(`__apx.podium.top.length`) === n, await ev(`__apx.state`)); await sleep(2600); await shot(pic); await ev(`__apx.press('Enter'); 1`); await sleep(400); };
const camTo = name => ev(`(() => { const r = [...__apx.mp.remotes.values()].find(r => r.name === '${name}'), p = __apx.camera.position; return r ? Math.hypot(p.x - r.car.x, p.z - r.car.z) : -1; })()`);

// ── race 1: the game finishes first, watches, and the others end the race ──
await start();
check('both other cars are in the race and moving', await ev(`[...__apx.mp.remotes.values()].every(r => r.last && r.car.vx > 30)`), await ev(`[...__apx.mp.remotes.values()].map(r => r.car.vx)`));
await ev(`__apx.finish(); 1`); await sleep(700);
check('the others are told the game\'s car finished, and a clock starts', bob.seen('finish').some(m => m.id === me) && bob.seen('clock').length === 1, bob.got.map(m => m.t));
check('the finish shot plays (card shown, driving screen)', await ev(`__apx.state === 'drive' && __apx.after.why === 'finish'`) && await disp('finishCard') === 'block', await ev('__apx.state'));
await shot('room-finish-shot'); await sleep(6000);
check('then the game is watching: the bar names the car ahead (Bob)', await disp('watchBar') === 'block' && (await ev(`document.getElementById('watchName').textContent`)) === 'Bob', await ev(`document.getElementById('watchName').textContent`));
const d1 = await camTo('Bob'); check('the camera is behind Bob\'s car', d1 > 2 && d1 < 25, d1);
check('the clock counts down on screen', /^Race ends in 0:[0-3]\d$/.test(await ev(`document.getElementById('raceClock').textContent`) || '') && await disp('raceClock') === 'block', await ev(`document.getElementById('raceClock').textContent`));
check('dials are hidden, the tower stays', await disp('dial') === 'none' && await disp('tower') !== 'none', [await disp('dial'), await disp('tower')]);
check('the tower marks the game\'s own car as finished', /finished/.test(await ev(`document.querySelector('#towerRows li.me').innerText`) || ''), await ev(`document.getElementById('towerRows').innerText`));
await shot('room-watching');
await ev(`__apx.press('ArrowRight'); 1`); await sleep(600);
check('right arrow moves to the next car (Cy)', (await ev(`document.getElementById('watchName').textContent`)) === 'Cy', await ev(`document.getElementById('watchName').textContent`));
const d2 = await camTo('Cy'); check('and the camera goes to Cy\'s car', d2 > 2 && d2 < 25, d2);
const poseBefore = bob.got.length; cy.send({ t: 'retire' }); cy.stop(); await sleep(700);
check('Cy retires: its car is taken off the track', await ev(`(() => { const r = [...__apx.mp.remotes.values()].find(r => r.name === 'Cy'); return r.out === 'retire' && r.view.root.visible === false; })()`), 0);
check('the game moves on to a car still racing (Bob)', (await ev(`document.getElementById('watchName').textContent`)) === 'Bob', await ev(`document.getElementById('watchName').textContent`));
await ev(`__apx.press('Enter'); 1`); await sleep(500);
let R = await rows();
check('Enter opens the result while the race goes on', await ev(`__apx.state === 'results'`) && R.some(r => /Bob.*Still racing/.test(r)) && R.some(r => /Cy.*Retired/.test(r)), R);
check('with a button to go back to watching', await ev(`!document.querySelector('[data-result=watch]').classList.contains('hidden') && document.activeElement.dataset.result === 'watch'`), await ev(`document.activeElement && document.activeElement.dataset.result`));
const t1 = await ev('__apx.after.t'); await sleep(1000); const t2 = await ev('__apx.after.t');
check('the race keeps running behind the result', t2 - t1 > 0.7, [t1, t2]);
await shot('room-result-live');
await ev(`document.querySelector('[data-result=watch]').click(); 1`); await sleep(400);
check('Watch the race goes back to the cars', await ev(`__apx.state === 'drive'`) && await disp('watchBar') === 'block', await ev('__apx.state'));
bob.send({ t: 'finish', time: 250.5 }); await sleep(900); await ceremony(2, 'room-podium-two');
R = await rows();
check('Bob finishes: the race is over and the result is final', await ev(`__apx.state === 'results' && __apx.mp.over === true`) && /Player|\(you\)/.test(R[0] || '') && R.some(r => /Bob.*\+\d/.test(r)) && R.some(r => /Cy.*Retired/.test(r)), R);
check('no Watch button and no clock once it is over', await ev(`document.querySelector('[data-result=watch]').classList.contains('hidden') && document.getElementById('resultsClock').textContent === ''`), await ev(`document.getElementById('resultsClock').textContent`));
await shot('room-result-final');
await ev(`document.querySelector('[data-result=room]').click(); 1`); await sleep(800);
check('Back to the room returns everyone to the lobby', await ev(`__apx.state === 'multi' && !__apx.after`) && bob.got.some(m => m.t === 'room' && m.state === 'lobby'), await ev('__apx.state'));

// ── race 2: the game retires from the pause menu ──
await start();
await ev(`__apx.press('Escape'); 1`); await sleep(300);
check('the pause menu offers Retire and watch in a room race', await ev(`__apx.state === 'pause' && !document.getElementById('pauseRetire').classList.contains('hidden')`), await ev('__apx.state'));
await ev(`document.getElementById('pauseRetire').click(); 1`); await sleep(900);
check('the others are told, and the game\'s car is off the track', bob.seen('retire').some(m => m.id === me) && await ev(`__apx.after.why === 'retire' && __apx.view.root.visible === false && __apx.state === 'drive'`), bob.got.map(m => m.t));
check('the game is watching the leader straight away, with no finish card', await disp('watchBar') === 'block' && await disp('finishCard') === 'none' && (await ev(`document.getElementById('watchName').textContent`)) === 'Bob', await ev(`document.getElementById('watchName').textContent`));
await ev(`__apx.press('Escape'); 1`); await sleep(300);
check('once retired, the pause menu no longer offers it', await ev(`document.getElementById('pauseRetire').classList.contains('hidden')`), 0);
await ev(`document.querySelector('[data-pause=resume]').click(); 1`); await sleep(300);
bob.send({ t: 'finish', time: 200 }); cy.send({ t: 'finish', time: 204.25 }); await sleep(900); await ceremony(2, 'room-podium-others');
R = await rows();
check('when the others finish, the result says the game retired', await ev(`__apx.state === 'results'`) && /retired/i.test(await ev(`document.getElementById('resultsLine').textContent`) || '') && /Bob.*3:20\.000/.test(R[0] || '') && /Cy.*\+4\.250/.test(R[1] || '') && /you.*Retired/.test(R[2] || ''), [await ev(`document.getElementById('resultsLine').textContent`), R]);
await ev(`document.querySelector('[data-result=room]').click(); 1`); await sleep(800);

// ── race 3: the game is still driving when the clock runs out ──
await start();
check('a new race starts clean: own car back, dials back', await ev(`!__apx.after && __apx.view.root.visible === true`) && await disp('dial') !== 'none' && await disp('raceClock') === 'none', await ev(`document.getElementById('hud').className`));
bob.send({ t: 'finish', time: 190 }); cy.send({ t: 'retire' }); cy.stop(); await sleep(1500);
check('while still driving, the game shows the clock', /^Race ends in 0:4\d$/.test(await ev(`document.getElementById('raceClock').textContent`) || '') && await ev(`__apx.state === 'drive' && !__apx.after`), await ev(`document.getElementById('raceClock').textContent`));
await shot('room-clock-driving');
console.log('     (waiting for the 45 s clock)'); await sleep(44500); await ceremony(1, 'room-podium-one');
R = await rows();
check('the clock runs out: the game did not finish', await ev(`__apx.state === 'results' && __apx.after.why === 'dnf'`) && /did not finish/i.test(await ev(`document.getElementById('resultsLine').textContent`) || '') && R.some(r => /you.*Did not finish/.test(r)) && /Bob.*3:10\.000/.test(R[0] || ''), [await ev('__apx.state'), R]);
await shot('room-result-dnf');
check('no page errors', errs.length === 0, errs.slice(0, 4));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); clearInterval(bob.timer); clearInterval(cy.timer); bob.ws.close(); cy.ws.close(); cdp.close(); chrome.kill(); process.exit(bad ? 1 : 0);
