// Friends and invites in two real copies of the game, each signed in as its own made-up player (localhost and
// 127.0.0.1 are two sites to a browser, so each keeps its own handle): A adds B from the Friends tab, B accepts, A
// makes a private room and invites B from its lobby, B gets the invite card and joins A's room with it.
// It claims two made-up t_ handles, so it runs on this computer's dev server only (or a local wrangler dev with BASE).
//   node tools/mp/friends-ui-check.mjs [picture folder]
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9668, PROF = '/tmp/browser-gp-friends-chrome', OUT = process.argv[2], PORTN = (process.env.BASE || 'http://localhost:5391').match(/:(\d+)/)[1];
const SITES = [`http://localhost:${PORTN}/`, `http://127.0.0.1:${PORTN}/`];
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
async function page(who) {
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errs = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(who + ': ' + expr.slice(0, 60) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return null; } return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } throw new Error(who + ': timed out waiting for ' + what + ' | ' + errs.slice(-2).join(' | ')); };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  const shot = async n => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); writeFileSync(`${OUT}/${n}.jpg`, Buffer.from(r.result.data, 'base64')); };
  return { cmd, ev, until, errs, shot };
}
const tag = Math.random().toString(36).slice(2, 7), names = [`t_fa${tag}`, `t_fb${tag}`], pages = [];
for (let k = 0; k < 2; k++) {
  const r = await (await fetch(SITES[0] + 'api/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ handle: names[k] }) })).json();
  const p = await page(k ? 'B' : 'A'); pages.push(p);
  await p.cmd('Page.navigate', { url: SITES[k] + 'move.js' }); await sleep(800);
  await p.ev(`localStorage.setItem('apex.account', ${JSON.stringify(JSON.stringify({ handle: r.handle, key: r.key }))}); 1`);
  await p.cmd('Page.navigate', { url: SITES[k] + '?mute&nostats&notutor' });
}
const [A, B] = pages;
for (const p of pages) { await p.until(`window.__apx && __apx.state === 'title'`, 180, 'the title'); await p.ev(`__apx.show('menu'); 1`); }
await A.ev(`__apx.open('hub'); 1`); await A.until(`__apx.state === 'hub'`, 5, 'the hub');
await A.ev(`document.getElementById('hubFr').click(); 1`); await A.until(`!document.getElementById('frBox').classList.contains('hidden')`, 5, 'the Friends tab');
await A.ev(`document.getElementById('frAdd').value = ${JSON.stringify(names[1])}; document.getElementById('frAddGo').click(); 1`);
await A.until(`/Request sent/.test(document.getElementById('frMsg').textContent)`, 10, 'the request to go');
check('A adds B by handle: "Request sent", B listed as waiting', await A.ev(`document.getElementById('frList').textContent.includes(${JSON.stringify(names[1])})`), 0);
await B.ev(`__apx.open('hub'); 1`); await B.until(`document.getElementById('hubFrN').textContent === '1' && !document.getElementById('hubFrN').classList.contains('hidden')`, 15, 'the request count on B\'s Friends tab');
check('B opens the hub: the Friends tab shows 1 request, the menu button a badge', await B.ev(`document.getElementById('hubBadge').textContent === '1'`), 0);
await B.ev(`document.getElementById('hubFr').click(); 1`); await B.until(`!!document.querySelector('#frList [data-add]')`, 10, 'the request in B\'s Friends tab');
await B.shot('b-request');
await B.ev(`document.querySelector('#frList [data-add]').click(); 1`); await B.until(`!!document.querySelector('#frList .dot')`, 10, 'A in B\'s friends');
check('B accepts: A is B\'s friend', await B.ev(`[...document.querySelectorAll('#frList .frName')].some(b => b.textContent === ${JSON.stringify(names[0])})`), 0);
await A.until(`!!document.querySelector('#frList .dot.on')`, 20, 'B online in A\'s friends');
check('A sees B online, on the menus', /On the menus/.test(await A.ev(`document.getElementById('frList').textContent`)), await A.ev(`document.getElementById('frList').textContent`));
await A.shot('a-friends');
await A.ev(`__apx.open('multi'); 1`); await A.until(`__apx.state === 'multi'`, 5, 'Multiplayer');
await A.ev(`document.getElementById('mpCreate').click(); 1`); await A.until(`!!(__apx.mp && __apx.mp.room)`, 20, 'A\'s room');
const room = await A.ev(`__apx.mp.room`);
await A.until(`!!document.querySelector('#mpFrList [data-inv]')`, 30, 'B in A\'s invite list');
check('A\'s lobby lists B under Invite friends', true, 0); await A.shot('a-lobby');
await A.ev(`document.querySelector('#mpFrList [data-inv]').click(); 1`); await A.until(`/Invited/.test(document.getElementById('mpFrList').textContent)`, 10, 'the invite to go');
check('A invites B: the button says Invited', true, 0);
await B.until(`!document.getElementById('invCard').classList.contains('hidden')`, 20, 'the invite card on B');
check('B gets the invite card naming A', (await B.ev(`document.getElementById('invText').textContent`)).includes(names[0]), await B.ev(`document.getElementById('invText').textContent`));
await B.shot('b-invite');
await B.ev(`document.getElementById('invJoin').click(); 1`); await B.until(`!!(__apx.mp && __apx.mp.room === ${JSON.stringify(room)} && __apx.mp.players && __apx.mp.players.length === 2)`, 20, 'B in A\'s room');
check('B presses Join: B is in A\'s room, two drivers', true, 0);
check('the invite card is gone', await B.ev(`document.getElementById('invCard').classList.contains('hidden')`), 0);
await A.shot('a-lobby-joined');
check('no page errors', !A.errs.length && !B.errs.length, [...A.errs, ...B.errs].slice(0, 4));
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
