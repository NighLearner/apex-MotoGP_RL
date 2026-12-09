// The name field on the Multiplayer screen, in a hidden copy of the game with one scripted player beside it:
// typing a name, making a room with it, changing it in the lobby, and the name being kept for the next visit.
//   node tools/mp/name-ui-check.mjs [folder for pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', OUT = process.argv[2];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const prof = `${tmpdir()}/browser-gp-name`; fs.rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9659', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9659/json/new?about:blank', { method: 'PUT' })).json(); } catch { await sleep(500); } }
const cdp = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => cdp.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
cdp.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 70) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } check('waited for ' + what, false, await ev('__apx.state')); return false; };
const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); fs.writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const type = text => ev(`(() => { const i = document.getElementById('mpName'); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
const open = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza&pr=0.6&relay' }); await sleep(500); await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load'); await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=multi]').click(); 1`); await sleep(400); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await open();
check('the Multiplayer screen has an empty name field that says Player', await ev(`(() => { const i = document.getElementById('mpName'); return i.offsetParent !== null && i.value === '' && i.placeholder === 'Player'; })()`), await ev(`document.getElementById('mpName').value`));
await type('Gourav <3 !!'); await shot('name-typed');
await ev(`document.getElementById('mpCreate').click(); 1`); await until(`__apx.mp && __apx.mp.room`, 20, 'a room');
const code = await ev('__apx.mp.room'), me = await ev('__apx.mp.id');
const names = () => ev(`[...document.querySelectorAll('#mpPlayers > div:not(.open)')].map(d => d.querySelector('p > b').firstChild.textContent.trim()).join('|')`);
check('the room is made with the typed name, symbols taken out', (await names()) === 'Gourav 3', await names());
// a scripted friend joins and sees it
const bob = { last: null }; bob.ws = new WebSocket(`${WS}?name=Bob&team=mclaren&room=${code}`); bob.ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hello' || m.t === 'room') bob.last = m; };
await until(`__apx.mp.players.length === 2`, 20, 'the second player'); await sleep(300);
check('a friend who joins sees that name', bob.last && bob.last.players.find(p => p.id === me).name === 'Gourav 3', bob.last && bob.last.players);
check('the name field is still there in the lobby', await ev(`document.getElementById('mpName').offsetParent !== null`), 0);
await type('Gourav Dev'); await sleep(900); await shot('name-lobby');
check('changing it in the lobby changes the list here', (await names()) === 'Gourav Dev|Bob', await names());
check('and for the friend, without leaving the room', bob.last.players.find(p => p.id === me).name === 'Gourav Dev', bob.last.players);
// it is used in a race: the player's own row in the tower
bob.ws.send(JSON.stringify({ t: 'pose', p: [] })); await ev(`document.getElementById('mpStart').click(); 1`); await until(`__apx.state === 'drive' && !__apx.warm`, 90, 'the lights'); await sleep(800);
check('in the race the tower shows the player under that name', /GOURAV DEV/.test(await ev(`document.querySelector('#towerRows li.me').innerText`) || ''), await ev(`document.getElementById('towerRows').innerText`));
bob.ws.close();
// the name is kept for next time
await open();
check('on the next visit the field already holds the name', (await ev(`document.getElementById('mpName').value`)) === 'Gourav Dev', await ev(`document.getElementById('mpName').value`));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); cdp.close(); chrome.kill(); process.exit(bad ? 1 : 0);
