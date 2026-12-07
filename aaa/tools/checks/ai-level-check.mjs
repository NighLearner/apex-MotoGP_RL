// The Opponents' level in a race against AI, in a hidden copy of the game: the tile steps through the four levels; a race
// at Pro has every opponent on the practised plan, with a close field; the quickest of them laps as its practice file
// says (the game stepped by hand, the player's car on Auto drive); and changing the level mid-race takes effect at once.
//   node tools/checks/ai-level-check.mjs [circuit=monza]      needs the dev server on port 5391 (or BASE=...); about three minutes
import { spawn } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
const PORT = 9691, PROF = '/tmp/browser-gp-ai-level-chrome', CIRCUIT = process.argv[2] || 'monza', BASE = process.env.BASE || 'http://localhost:5391/';
const file = JSON.parse(readFileSync(new URL('../../public/circuits/pro/' + CIRCUIT + '.json', import.meta.url), 'utf8'));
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
const fmt = s => Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0');
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('apex.set.rivals', '5'); localStorage.setItem('apex.set.level', '"hard"'); localStorage.setItem('apex.set.laps', '5'); } catch {}` });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&nodaily&pr=0.5&circuit=' + CIRCUIT });
await until("window.__apx && window.__apx.state === 'title'", 180, 'the game to load');
await ev("document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1"); await sleep(400);
await ev("document.getElementById('toSetup').click(); 1"); await sleep(500);
const tile = () => ev("document.querySelector('#setupTiles [data-tile=level] em').textContent"), next = async () => { await ev("document.querySelector('#setupTiles [data-tile=level]').click(); 1"); await sleep(150); return tile(); };
const seen = [await tile()]; for (let k = 0; k < 4; k++) seen.push(await next());
check('the tile steps Hard, Pro, Easy, Normal, Hard', seen.join() === 'Hard,Pro,Easy,Normal,Hard', seen);
check('and the Start tile names the level', /Hard/.test(await ev("document.getElementById('startSub').textContent")), 0);
await next(); // Pro
await ev("document.getElementById('startRace').click(); 1");
await until("['intro', 'grid'].includes(__apx.state)", 120, 'the race to load'); await ev("__apx.press('Enter'); 1"); await until("__apx.state === 'grid'", 10, 'the grid');
const field = "__apx.S.rivals.list.map(r => ({ pro: r.pro, pace: +r.pace.toFixed(3) }))";
let f = await ev(field);
check('at Pro every opponent drives the practised plan', await ev('!!__apx.S.rivals.pro && __apx.S.rivals.level === 1') && f.every(r => r.pro), f);
const top = a => Math.max(...a.map(r => r.pace)), low = a => Math.min(...a.map(r => r.pace)), q = f.findIndex(r => r.pace === 1);
check('and the field is close, with the quick cars spread through the grid: the quickest at full pace, the slowest 5% off it, no two alike', top(f) === 1 && low(f) === 0.95 && new Set(f.map(r => r.pace)).size === f.length, f.map(r => r.pace));
// the help the circuit's file gives its Pro cars (lighter, more grip, less drag), and nobody else
const H = file.help || {}, cars = "({ ai: __apx.S.rivals.list.map(r => { const g = r.tc.sim.simu; return [+g.fuel.toFixed(1), +g.wheel[0].mu.toFixed(3), +g.aero.SCx2.toFixed(4)]; }), me: (() => { const g = __apx.S.tc.sim.simu; return [+g.fuel.toFixed(1), +g.wheel[0].mu.toFixed(3), +g.aero.SCx2.toFixed(4)]; })() })";
let c = await ev(cars); const plainCar = c.me, helped = [H.fuel !== undefined ? H.fuel : plainCar[0], +(plainCar[1] * (H.grip || 1)).toFixed(3), +(plainCar[2] * (H.drag || 1)).toFixed(4)];
check(`at Pro every AI car has the help this circuit's file gives (${JSON.stringify(file.help || 'none')}): fuel, tyre grip, drag = ${helped.join(', ')}`, c.ai.every(a => a.join() === helped.join()), c.ai[0]);
check('and the player\'s car is the plain car: 100 l, tyre grip 1.6', plainCar[0] === 100 && plainCar[1] === 1.6, plainCar);
// the race, stepped by hand: 2 s of it at a time, until the quickest opponent has done two flying laps
await ev('__apx.renderer.setAnimationLoop(null); 1'); for (let k = 0; k < 80 && await ev('__apx.state') !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.auto(true); 1');
const laps = []; let crossings = 1, last = 0, off = 0;
for (let k = 0; k < 220 && laps.length < 2; k++) {
  await ev('__apx.frames(120); 1');
  const r = await ev(`(() => { const r = __apx.S.rivals.list[${q}]; return { c: r.crossings, at: r.lastCross, off: __apx.S.rivals.list.filter(x => x.car.grassWheels === 4).length }; })()`);
  off += r.off; if (r.c > crossings) { if (crossings >= 2) laps.push(r.at - last); last = r.at; crossings = r.c; }
}
check(`the quickest opponent (${q + 1} on the grid) laps in the game (${laps.map(fmt).join(', ')}) within 3 s of its practice (${fmt(file.lap)}); it is in traffic and no driver is at his best all race`, laps.length === 2 && Math.min(...laps) - file.lap < 3 && Math.min(...laps) - file.lap > -1.5, laps);
check('opponents with all four wheels off the road, looked at every 2 s: ' + off + ' sightings (3 at most)', off <= 3, off);
await next(); await sleep(300); f = await ev(field); c = await ev(cars); // Easy, mid-race
check('changed to Easy: the AI cars are the plain car again, and the player\'s car is as it was', c.ai.every(a => a.join() === plainCar.join()) && c.me.join() === plainCar.join(), [c.ai[0], c.me]);
check('changed to Easy in the middle of the race: the usual driving at four fifths of its pace, at once', await ev('!__apx.S.rivals.pro && __apx.S.rivals.level === 0.8') && f.every(r => !r.pro) && top(f) === 0.985, [await ev('__apx.S.rivals.level'), f]);
await next(); await next(); await next(); await sleep(600); f = await ev(field); // Normal, Hard, Pro
c = await ev(cars);
check('and back to Pro: the practised plan again, with its help', await ev('!!__apx.S.rivals.pro') && f.every(r => r.pro) && top(f) === 1 && c.ai.every(a => a.join() === helped.join()) && c.me.join() === plainCar.join(), [f, c.ai[0], c.me]);
await ev('__apx.frames(600); 1');
check('ten more seconds of racing after the changes: every car still pointing the right way and moving', await ev("__apx.S.rivals.list.every(r => r.car.vx > 5 && Number.isFinite(r.car.x))"), await ev("__apx.S.rivals.list.map(r => Math.round(r.car.vx))"));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
