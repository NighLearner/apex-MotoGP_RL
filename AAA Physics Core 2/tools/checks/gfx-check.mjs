// Settings > Graphics and the graphics steps (STEPS in src/main.js).
//   node tools/checks/gfx-check.mjs [folder for pictures]      BASE=http://localhost:5391/
// The tile goes Auto > Low > High > Auto and is kept; Low starts on the last step (no edge smoothing, no shadows);
// High never goes past the sharpness steps; with the processor slowed six times Auto steps itself down in a race.
import { spawn } from 'node:child_process'; import { rmSync, writeFileSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', OUT = process.argv[2], port = 9475;
if (OUT) mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)), prof = `${tmpdir()}/apex-gfx-check`; rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1366,768', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = []; ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error'); return null; } return r.result?.result?.value; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const load = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza' }); for (let i = 0; i < 900 && !(await ev(`!!(window.__apx && __apx.state === 'title')`)); i++) await sleep(200); };
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await load();
const q = () => ev(`(() => { const x = __apx.quality; return { gfx: x.gfx, level: x.level, n: x.steps.length, sharp: x.levels.length, aa: __apx.composer.renderTarget2.samples, sun: __apx.S.world.sun.castShadow, tile: document.querySelector('[data-tile=gfx] em').textContent }; })()`);
await ev(`__apx.open('settings'); 1`); await sleep(400);
let a = await q(); check('a new player starts on Auto, top step, edge smoothing and shadows on', a.gfx === 'auto' && a.level === 0 && a.aa === 4 && a.sun && a.tile === 'Auto', a);
await ev(`document.querySelector('[data-tile=gfx]').click(); 1`); await sleep(300); a = await q();
check('one press: Low, on the last step, no edge smoothing, no sun shadow', a.gfx === 'low' && a.level === a.n - 1 && a.aa === 0 && !a.sun && a.tile === 'Low', a);
await load(); a = await q(); check('Low is kept after a reload and starts on the last step', a.gfx === 'low' && a.level === a.n - 1 && !a.sun, a);
await ev(`__apx.open('settings'); 1`); await sleep(300); await ev(`document.querySelector('[data-tile=gfx]').click(); 1`); await sleep(300); a = await q();
check('next press: High, back within the sharpness steps, shadows on', a.gfx === 'high' && a.level <= a.sharp - 1 && a.sun && a.aa === 4 && a.tile === 'High', a);
await ev(`document.querySelector('[data-tile=gfx]').click(); 1`); await sleep(300); a = await q(); check('next press: Auto again', a.gfx === 'auto' && a.tile === 'Auto', a);
// a race on a processor slowed six times: Auto must step itself down
await ev(`localStorage.setItem('apex.set.rivals', '10'); __apx.open('menu'); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await sleep(400); await ev(`document.getElementById('startRace').click(); 1`);
for (let i = 0; i < 900 && !(await ev(`__apx.state === 'grid' || __apx.state === 'drive'`)); i++) { await ev(`__apx.press && __apx.press('Enter'); 1`); await sleep(300); }
await ev(`__apx.auto(true); __apx.lightsOut(); 1`); await sleep(2000); await shot('race-top-step');
await cmd('Emulation.setCPUThrottlingRate', { rate: 6 });
const t0 = Date.now(); let lv = 0; while (Date.now() - t0 < 60000) { await sleep(2000); lv = await ev(`__apx.quality.level`); if (lv >= 4) break; }
await cmd('Emulation.setCPUThrottlingRate', { rate: 1 });
check(`Auto stepped down on a slow processor (to step ${lv} in ${Math.round((Date.now() - t0) / 1000)} s)`, lv >= 4, lv);
await ev(`__apx.step(__apx.quality.steps.length - 1); 1`); await sleep(1500); await shot('race-last-step');
const whole = await ev(`(async () => { __apx.open('menu'); await new Promise(r => setTimeout(r, 400)); let hidden = 0; for (const r of __apx.S.rivals ? __apx.S.rivals.list : []) r.view.body.traverse(o => { if (o.isMesh && !o.visible) hidden++; }); return hidden; })()`);
check('back on the menu, no car keeps its pieces hidden', whole !== null && whole < 60, whole);
check('no page errors', !errs.length, errs.slice(0, 3));
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
