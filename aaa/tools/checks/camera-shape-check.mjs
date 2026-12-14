// The race must be drawn with the window's own shape. The menu's garage frames the shared camera onto part of its picture
// (studio.js); leaving the menu by loading a circuit (the Today's track card) once kept that framing, so the race was
// drawn shifted and stretched sideways (13 Dec 2026). Goes menu -> Today's track -> race, resizes the window, goes back to
// the menu and out again, and checks the camera at each step.
//   node tools/checks/camera-shape-check.mjs        BASE=http://localhost:5391/
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', sleep = ms => new Promise(r => setTimeout(r, ms));
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.log('local copies only'); process.exit(1); }
const prof = `${tmpdir()}/browser-gp-camera-shape`; fs.rmSync(prof, { recursive: true, force: true });
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9682', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1600,900', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => ch.kill()); await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9682/json/new?about:blank', { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let id = 0; const w = new Map(), errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; w.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async x => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(x.slice(0, 80) + ' ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
const until = async (x, s) => { for (let i = 0; i < s * 5; i++) { if (await ev(x)) return true; await sleep(200); } return false; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor' });
if (!await until(`window.__apx && __apx.state === 'title'`, 240)) { console.log('FAIL the game did not load'); process.exit(1); }
const cam = `(() => { const c = __apx.camera; return { state: __apx.state, offset: !!(c.view && c.view.enabled), aspect: +c.aspect.toFixed(3), window: +(innerWidth / innerHeight).toFixed(3) }; })()`;
const whole = g => !g.offset && Math.abs(g.aspect - g.window) < 0.002;
const toMenu = async () => { await until(`__apx.state === 'drive'`, 40); await ev(`__apx.press('Escape'); 1`); await until(`__apx.state === 'pause'`, 10); await ev(`document.querySelector('[data-pause=quit]').click(); 1`); await until(`__apx.state === 'menu'`, 20); await sleep(3000); };
await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'menu'`, 20); await sleep(4000);
let g = await ev(cam); check('the menu frames the camera on the garage picture', g.offset, g);
await ev(`document.getElementById('menuDaily').click(); 1`);
check("Today's Track opens the guide", await until(`__apx.state === 'today'`, 5));
await ev(`document.getElementById('dayRace').click(); 1`);
check('Race now starts a session', await until(`['intro', 'grid', 'drive', 'lineup', 'ready'].includes(__apx.state)`, 60));
await sleep(2500);
g = await ev(cam); check(`Today's track from the menu: the race has the whole window, its own shape`, whole(g), g);
await cmd('Emulation.setDeviceMetricsOverride', { width: 1300, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(1000);
g = await ev(cam); check('after the window changes size: still the whole window, its new shape', whole(g), g);
await cmd('Emulation.clearDeviceMetricsOverride'); await sleep(800);
await toMenu(); g = await ev(cam); check('back in the menu the garage framing returns', g.state === 'menu' && g.offset, g);
await ev(`document.getElementById('menuDaily').click(); 1`);
check("Today's Track opens the guide", await until(`__apx.state === 'today'`, 5));
await ev(`document.getElementById('dayRace').click(); 1`);
check('Race now starts a session', await until(`['intro', 'grid', 'drive', 'lineup', 'ready'].includes(__apx.state)`, 60));
await sleep(2500);
g = await ev(cam); check(`Today's track a second time: the whole window again`, whole(g), g);
check('no errors on the page', !errors.length, errors);
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
