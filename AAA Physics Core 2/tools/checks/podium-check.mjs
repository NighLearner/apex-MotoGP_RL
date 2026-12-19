// The award ceremony after a single-player race, in a hidden copy of the game: it starts after the finish shot, the
// first three cars stand in front of the podium, the cards name third, second, first, then the result; Enter skips.
// The race is cut short with the test hook __apx.finish(). Saves a picture of each shot.
//   node tools/checks/podium-check.mjs [folder for pictures] [circuit]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9657, PROF = '/tmp/browser-gp-podium-chrome', OUT = process.argv[2], CIRCUIT = process.argv[3] || 'monza', BASE = process.env.BASE || 'http://localhost:5391/';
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
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&all&circuit=' + CIRCUIT });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
const race = async () => {
  await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
  await ev(`__apx.renderer.setAnimationLoop(null); __apx.auto(true); __apx.startGrid(); 1`);
  for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
  await ev('__apx.frames(600); 1'); // ten seconds of racing
};
const step = async secs => { await ev(`__apx.frames(${Math.round(secs * 60)}); 1`); };
await ev(`document.getElementById('startRace').click(); 1`); await race();
await ev('__apx.finish(); __apx.frames(2); 1'); await step(5.6);
// the ceremony is made as soon as the finish shot ends; the driver's file may take a moment
for (let k = 0; k < 40 && await ev(`__apx.state`) !== 'podium'; k++) { await sleep(150); await ev('__apx.frames(1); 1'); }
check('after the finish shot the ceremony starts', await ev(`__apx.state === 'podium' && !!__apx.podium`), await ev('__apx.state'));
check('three drivers and three cars', await ev(`__apx.podium.top.length === 3 && __apx.podium.set.spots.length === 3`), await ev(`__apx.podium && __apx.podium.top.length`));
const place = await ev(`(() => { const P = __apx.podium, T = __apx.S.T, out = []; for (let k = 0; k < 3; k++) { const r = P.top[k].view.root.position, s = P.set.spots[k]; let best = 1e9; for (let i = 0; i < T.N; i += 2) best = Math.min(best, Math.hypot(T.x[i] - r.x, T.z[i] - r.z)); out.push({ off: +Math.hypot(r.x - s.x, r.z - s.z).toFixed(2), fromMiddle: +best.toFixed(2) }); } return { cars: out, halfW: T.halfW }; })()`);
check('each of the three cars is on its mark, on the road', place && place.cars.every(c => c.off < 0.3 && c.fromMiddle < place.halfW - 0.9), place);
check('the seated drivers are out of those cars', await ev(`__apx.podium.seated.length >= 3 && __apx.podium.seated.every(o => !o.visible)`), await ev(`__apx.podium.seated.length`));
check('the hint says Enter skips', /skip/i.test(await ev(`document.getElementById('hints').textContent`) || ''), await ev(`document.getElementById('hints').textContent`));
await step(1.2); await shot('podium-1-wide-start'); await step(2.0); await shot('podium-2-wide');
const card = () => ev(`document.getElementById('podiumCard').classList.contains('hidden') ? '' : document.getElementById('podiumCard').innerText.replace(/\\s+/g, ' ')`);
check('no card during the wide shot', (await card()) === '', await card());
await step(1.8); const c3 = await card(); await shot('podium-3-third'); check('then third place, with a card', /^3 /.test(c3 || ''), c3);
await step(2.9); const c2 = await card(); await shot('podium-4-second'); check('then second place', /^2 /.test(c2 || ''), c2);
await step(2.9); const c1 = await card(); await shot('podium-5-winner'); check('then the winner, with the race time', /^1 .*\d:\d\d\.\d{3}/.test(c1 || ''), c1);
await step(3.6); await shot('podium-6-all'); check('then everyone together, no card, paper falling', (await card()) === '' && await ev(`__apx.S.world.scene.getObjectByName('podium').children.some(o => o.isInstancedMesh && o.visible)`), await card());
await step(3.5);
check('then the result, with the podium behind it', await ev(`__apx.state === 'results' && !!__apx.podium`), await ev('__apx.state'));
await step(1); await shot('podium-7-result');
await ev(`document.querySelector('[data-result=again]').click(); 1`); await race();
check('a new race clears it: no podium in the world, drivers back in their cars', await ev(`!__apx.podium && !__apx.S.world.scene.getObjectByName('podium') && !!__apx.view.root.getObjectByName('driver') && __apx.view.root.getObjectByName('driver').visible`), await ev(`!!__apx.podium`));
await ev('__apx.finish(); __apx.frames(2); 1'); await step(5.6);
for (let k = 0; k < 40 && await ev(`__apx.state`) !== 'podium'; k++) { await sleep(150); await ev('__apx.frames(1); 1'); }
await step(1); await ev(`__apx.press('Enter'); __apx.frames(2); 1`);
check('Enter skips the ceremony: the result is on screen', await ev(`__apx.state === 'results'`), await ev('__apx.state'));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
