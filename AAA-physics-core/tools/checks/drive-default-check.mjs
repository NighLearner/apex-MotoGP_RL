// All-wheel drive is the car everyone gets unless they choose rear-wheel drive (Gourav, 13 Dec 2026). A new player is asked
// once over the main menu, with all-wheel drive marked Recommended and picked if they just press Enter; a player who
// chose rear-wheel drive keeps it.
//   node tools/checks/drive-default-check.mjs [folder for a picture]        BASE=http://localhost:5391/
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', sleep = ms => new Promise(r => setTimeout(r, ms));
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.log('local copies only'); process.exit(1); }
const prof = `${tmpdir()}/browser-gp-drive-default`; fs.rmSync(prof, { recursive: true, force: true });
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9683', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1600,900', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => ch.kill()); await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9683/json/new?about:blank', { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let id = 0; const w = new Map(), errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; w.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async x => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(x.slice(0, 80) + ' ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
const until = async (x, s) => { for (let i = 0; i < s * 5; i++) { if (await ev(x)) return true; await sleep(200); } return false; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
const load = async q => { await cmd('Page.navigate', { url: BASE + q }); return until(`window.__apx && __apx.state === 'title'`, 240); };
if (!await load('?mute&nostats&notutor')) { console.log('FAIL the game did not load'); process.exit(1); }
check('2026 car launches on the saved Monza tune', await ev(`__apx.S.tc.libre && __apx.opts.awd===0 && __apx.S.tc.tune.values.power===120 && !__apx.S.tc.tune.pending && __apx.S.tc.tune.live.grip===1.15 && __apx.S.tc.tune.live.brakeNm===8060 && __apx.S.tc.tune.values.wingF===-20 && __apx.S.tc.tune.values.wingR===-20`));
await ev(`localStorage.clear(); localStorage.setItem('apex.set.tutored', 'true'); 1`);
if (!await load('?phys=live&mute&nostats&nonews')) { console.log('FAIL the game did not load'); process.exit(1); }
check('a new player gets all-wheel drive', await ev(`__apx.opts.awd === 1`), await ev(`__apx.opts.awd`));
await ev(`__apx.press('Enter'); 1`);
const asked = await until(`!document.getElementById('driveAsk').classList.contains('hidden')`, 20);
check('a new player is asked which drive, over the main menu', asked, await ev(`__apx.state`));
if (process.argv[2]) { await sleep(500); fs.writeFileSync(process.argv[2] + '/drive-question.jpg', Buffer.from((await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 })).result.data, 'base64')); }
const box = await ev(`(() => { const a = document.activeElement, u = document.querySelector('#driveAsk [data-awd="1"] u'); return { focused: a && a.dataset.awd, tag: u && u.checkVisibility() ? u.textContent : null }; })()`);
check('all-wheel drive is the one picked unless the player moves', box.focused === '1', box);
check('all-wheel drive is marked Recommended', box.tag === 'Recommended', box);
await ev(`__apx.press('Enter'); 1`); await sleep(600);
check('Enter takes all-wheel drive and keeps it', await ev(`localStorage.getItem('apex.set.awd') === '1' && __apx.opts.awd === 1 && document.getElementById('driveAsk').classList.contains('hidden')`), await ev(`[localStorage.getItem('apex.set.awd'), __apx.opts.awd]`));
await ev(`localStorage.setItem('apex.set.awd', '0'); 1`);
await load('?phys=live&mute&nostats&nonews'); await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'menu'`, 20); await sleep(1200);
check('a player who chose rear-wheel drive keeps it, and is not asked again', await ev(`__apx.opts.awd === 0 && document.getElementById('driveAsk').classList.contains('hidden')`), await ev(`[__apx.opts.awd, __apx.state]`));
check('no errors on the page', !errors.length, errors);
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
