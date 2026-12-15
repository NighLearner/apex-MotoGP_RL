// Names over the other cars in a room's race: one real copy of the game (hidden Chrome) as the host with three AI cars,
// and two scripted players beside it. A tag shows a player's room name (an AI car: its driver's), sits over its car,
// fades with distance, and is not shown for a car behind the camera, far away, or out of the race.
//   node tools/mp/name-tags-check.mjs [folder for pictures]      needs the dev server on port 5391; takes about a minute
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { buildTrack, fitRunoff } from '../../src/track.js';
const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', OUT = process.argv[2];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const c = JSON.parse(fs.readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8')), T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11);

// a scripted player: joins the room and, while "driving", reports a car running along the middle of the road at a steady speed
function player(name, room, speed, team) {
  const ws = new WebSocket(`${WS}?name=${name}&team=${team}&room=${room}`), p = { ws, got: [], id: 0, name, s: 0, laps: 1, driving: false };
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
const prof = `${tmpdir()}/browser-gp-name-tags`; fs.rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9656', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9656/json/new?about:blank', { method: 'PUT' })).json(); } catch { await sleep(500); } }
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
const code = await ev('__apx.mp.room');
const bob = await player('Bob', code, 0.5, 'mclaren').ready, cy = await player('Cy', code, 55, 'mercedes').ready;
await until(`__apx.mp.players.length === 3`, 20, 'three players');
await ev(`document.getElementById('mpBots').click(); 1`); await until(`__apx.mp.bots === 3`, 10, 'three AI cars'); await sleep(1500);
// every tag on screen: its words, colour, how see-through, where its bottom middle is, and where the car under it is drawn
const tags = () => ev(`(() => { const cars = [...[...__apx.mp.remotes.values()].map(r => [r.name || r.team.driver, r]), ...(__apx.S.rivals ? __apx.S.rivals.list.map(r => [r.team.driver, r]) : [])];
  __apx.camera.updateMatrixWorld();
  return [...document.querySelectorAll('#tags i')].filter(e => getComputedStyle(e).display !== 'none').map(e => { const b = e.getBoundingClientRect(), c = cars.find(c => c[0] === e.firstChild.textContent), q = c && c[1].view.root.position.clone().project(__apx.camera);
    return { name: e.firstChild.textContent, m: parseInt(e.lastChild.textContent) || 0, colour: getComputedStyle(e).borderLeftColor, team: c ? c[1].team.colour : '', opacity: +getComputedStyle(e).opacity, x: Math.round(b.left + b.width / 2), bottom: Math.round(b.bottom), carX: q ? Math.round((q.x + 1) * 640) : -1, carY: q ? Math.round((1 - q.y) * 360) : -1, known: !!c }; }); })()`);
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
const over = t => t.bottom < t.carY && t.carY - t.bottom < 420 && Math.abs(t.x - t.carX) <= Math.max(12, 0.1 * (t.carY - t.bottom)); // a car right beside the camera: the tag is many pixels above it, and a little to one side
// every arrow on screen: whose it is, the distance it gives, which way it points (0 = straight down, behind; -90 = to the right) and how near it is marked
const arrows = () => ev(`[...document.querySelectorAll('#prox i')].filter(e => getComputedStyle(e).display !== 'none' && getComputedStyle(document.getElementById('prox')).display !== 'none').map(e => { const b = e.getBoundingClientRect(); return { name: e.querySelector('b').textContent, m: parseInt(e.querySelector('em').textContent), turn: +(/rotate\\((-?\\d+)deg/.exec(e.firstChild.style.transform) || [0, 999])[1], mark: e.className, x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })`);
const gap = name => ev(`(() => { const r = [...__apx.mp.remotes.values()].find(r => r.name === '${name}'); return r ? Math.hypot(r.view.root.position.x - __apx.car.x, r.view.root.position.z - __apx.car.z) : -1; })()`);
const far = name => ev(`(() => { const r = [...__apx.mp.remotes.values()].find(r => r.name === '${name}'); return r ? r.view.root.position.distanceTo(__apx.camera.position) : -1; })()`);

await ev(`document.getElementById('mpStart').click(); 1`); await until(`__apx.state === 'grid'`, 90, 'the grid'); await sleep(2800);
let G = await tags();
check('on the grid: a tag only for a car in view ahead (none at all from pole), each a name the game knows', G.every(t => t.known) && await ev(`__apx.mp.remotes.size`) === 2, G); // the local room server puts the host on pole; the live one need not
check('each tag sits just above its own car', G.every(over), G.filter(t => !over(t)));
check('each tag carries its team\'s colour', G.every(t => t.colour === rgb(t.team)), G.map(t => [t.name, t.colour, t.team]));
const mine = await ev(`__apx.mp.players.find(p => p.id === __apx.mp.id).name`);
check('the player\'s own car has no tag', !!mine && !G.some(t => t.name === mine), [mine, G.map(t => t.name)]);
await shot('tags-grid');
const drivers0 = await ev(`__apx.S.rivals.list.map(r => r.team.driver)`);
await until(`__apx.state === 'drive' && !__apx.warm`, 30, 'the lights');
// the game's car stands still, so the AI cars that started behind it come past
const drivers = await ev(`__apx.S.rivals.list.map(r => r.team.driver)`), seen = new Set(G.filter(t => drivers0.includes(t.name) && over(t)).map(t => t.name)), wrong = []; // the grid is drawn: an AI car that started ahead was seen there, and may never come past
for (let i = 0; i < 160 && seen.size < 3; i++) { await sleep(150); for (const t of await tags()) if (drivers.includes(t.name)) { if (over(t) && t.colour === rgb(t.team)) seen.add(t.name); else wrong.push(t); } if (seen.size === 2 && OUT && !fs.existsSync(`${OUT}/tags-ai-cars.jpg`)) await shot('tags-ai-cars'); }
check('the three AI cars pass: each with its driver\'s name over it, in its team\'s colour', drivers.length === 3 && seen.size === 3 && wrong.length === 0, [drivers, [...seen], wrong.slice(0, 2)]);
await until(`__apx.S.rivals.list.every(r => r.view.root.position.distanceTo(__apx.camera.position) > 150)`, 30, 'the AI cars to drive off'); // a nearer car\'s name would be shown in place of one behind it
const s0 = await ev(`__apx.car.idx * __apx.S.T.ds`); // read now: the standing car has been nudged along by the cars that passed
bob.go(s0 + 22); cy.go(s0 + 45); await sleep(1300);
G = await tags(); const B = G.find(t => t.name === 'Bob');
check('Bob, 22 m ahead: his name over his car, fully shown, in McLaren\'s colour', !!B && over(B) && B.opacity === 1 && B.colour === rgb(B.team), [B, await far('Bob')]);
const wk = await ev(`(() => { const w = __apx.S.tc.sim.simu.wake, r = [...__apx.mp.remotes.values()].find(r => r.name === 'Bob'); return { n: w.length, off: Math.hypot(r.wake.DynGCg.pos.x - r.view.root.position.z, r.wake.DynGCg.pos.y - r.view.root.position.x), mine: w.includes(r.wake) }; })()`);
check('slipstream: the game\'s car is told of all five others (three AI cars, two players), and Bob\'s stand-in is where his car is drawn', wk.n === 5 && wk.mine && wk.off < 0.5, wk);
const gB = await gap('Bob'); check('and the distance to him on the tag, to the metre', !!B && Math.abs(B.m - gB) <= 2 && B.m > 10 && B.m < 40, [B && B.m, gB]);
check('a car in view has no arrow', !(await arrows()).some(a => a.name === 'Bob'), await arrows());
await shot('tags-bob-ahead');
bob.go(s0 - 80 + (s0 < 80 ? T.len : 0)); cy.go(s0 + 45); await sleep(600); // Bob out of the way: a nearer car's name is shown in place of one that would lie under it
let faded = false, gone = false, dGone = 0;
for (let i = 0; i < 60 && !gone; i++) { await sleep(120); const t = (await tags()).find(t => t.name === 'Cy'), d = await far('Cy'); if (t && t.opacity < 1 && t.opacity > 0) faded = true; if (!t && d > 100) { gone = true; dGone = d; } }
check('Cy drives away: the tag fades, then goes at about 140 m', faded && gone && dGone > 135 && dGone < 175, [faded, gone, dGone]);
bob.go(s0 - 25 + (s0 < 25 ? T.len : 0)); await sleep(1300);
check('Bob behind the camera: no tag', !(await tags()).some(t => t.name === 'Bob'), await tags());
// Bob is put behind the game's car at three distances, each measured from where that car is now
const band = g => g < 6 ? 'near' : g < 15 ? 'mid' : '', seenBands = new Set(), behind = async m => { const s = await ev(`__apx.car.idx * __apx.S.T.ds`); bob.go((s - m + T.len) % T.len); await sleep(1300); return { A: (await arrows()).find(a => a.name === 'Bob'), g: await gap('Bob') }; };
let R = await behind(24);
check('but an arrow near the bottom of the screen, pointing down, with his name and the distance', !!R.A && Math.abs(R.A.m - R.g) <= 2 && Math.abs(R.A.turn) < 40 && R.A.y > 440 && R.A.y < 620 && R.A.mark === band(R.g), R);
if (R.A) seenBands.add(R.A.mark); await shot('arrow-behind');
R = await behind(10);
check('Bob closes to about 10 m: the arrow gives the new distance and is marked as close', !!R.A && Math.abs(R.A.m - R.g) <= 2 && R.A.mark === band(R.g), R);
if (R.A) seenBands.add(R.A.mark);
R = await behind(2);
const inView = (await tags()).some(t => t.name === 'Bob'); // the camera sits behind the game's car: a car on its tail is in the picture, and then has its name over it and no arrow
check('Bob on the car\'s tail: an arrow marked by how near he is, or, if he is in the picture, his name over him', R.A ? Math.abs(R.A.m - R.g) <= 2 && R.A.mark === band(R.g) && !inView : inView, [R, inView]);
if (R.A) seenBands.add(R.A.mark); await shot('arrow-close');
check('the three distances were shown in at least two different ways (plain, close, very close)', seenBands.size >= 2, [...seenBands]);
cy.go(s0 + 400); bob.go(s0 - 60 + (s0 < 60 ? T.len : 0)); await sleep(1300);
check('Bob 60 m behind: too far for an arrow', !(await arrows()).some(a => a.name === 'Bob'), [await arrows(), await gap('Bob')]);
bob.go(s0 + 22); await sleep(1300);
check('Bob ahead again: the tag is back', (await tags()).some(t => t.name === 'Bob'), await tags());
bob.send({ t: 'retire' }); bob.stop(); await sleep(800);
check('Bob retires: his tag goes with his car', !(await tags()).some(t => t.name === 'Bob'), await tags());
await ev(`__apx.press('Escape'); 1`); await sleep(500);
check('paused: no tags over the pause menu', await ev(`__apx.state`) === 'pause' && await ev(`getComputedStyle(document.getElementById('tags')).display`) === 'none', [await ev('__apx.state')]);
await shot('tags-paused'); await ev(`__apx.press('Escape'); 1`); await sleep(500);
check('back in the race: the tags are back', await ev(`__apx.state`) === 'drive' && await ev(`getComputedStyle(document.getElementById('tags')).display`) !== 'none', [await ev('__apx.state')]);
await ev(`__apx.press('Escape'); 1`); await sleep(400); await ev(`document.querySelector('[data-pause=settings]').click(); 1`); await sleep(300);
await ev(`document.querySelector('#settingsTiles [data-tile=more]').click(); 1`); await sleep(300);
check('More settings has Names over cars, switched on', /On/.test(await ev(`document.querySelector('#moreTiles [data-tile=tags]').innerText`) || ''), await ev(`document.querySelector('#moreTiles').innerText`));
await ev(`document.querySelector('#moreTiles [data-tile=tags]').click(); 1`); await sleep(200);
await ev(`__apx.press('Escape'); __apx.press('Escape'); 1`); await sleep(300); await ev(`__apx.press('Escape'); 1`); await sleep(500);
cy.go(s0 + 30); await sleep(1300);
check('switched off: back in the race, a car 30 m ahead has no name', await ev(`__apx.state`) === 'drive' && (await tags()).length === 0 && await ev(`localStorage.getItem('apex.set.tags')`) === 'false', [await ev('__apx.state'), await tags()]);
cy.go(s0 - 12 + (s0 < 12 ? T.len : 0)); await sleep(1300);
check('and a car 12 m behind has no arrow', (await arrows()).length === 0, await arrows());
check('no page errors', errs.length === 0, errs.slice(0, 4));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); clearInterval(bob.timer); clearInterval(cy.timer); bob.ws.close(); cy.ws.close(); cdp.close(); chrome.kill(); process.exit(bad ? 1 : 0);
