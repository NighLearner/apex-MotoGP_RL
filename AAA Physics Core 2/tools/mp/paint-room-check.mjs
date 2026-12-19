// A player's own paint in a room: two real copies of the game, each in its own hidden Chrome, each with a different
// paint on a different car. Each must see the other's car in the other's paint: given when joining, changed in the
// lobby through Team Select, and refused by the room when it is not a paint at all.
//   node tools/mp/paint-room-check.mjs [folder for pictures]     BASE=http://localhost:5391/ (or http://localhost:8788/ for the Cloudflare version under wrangler dev)
// Local servers only: it makes a room.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', OUT = process.argv[2]; if (OUT) mkdirSync(OUT, { recursive: true });
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
async function open(port, tag, extra) {
  const prof = `${tmpdir()}/browser-gp-paint-room-${tag}`; rmSync(prof, { recursive: true, force: true });
  kids.push(spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' }));
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200)); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(tag + ': ' + expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error(tag + ': timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
  const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true }); await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&circuit=monza&pr=1' + extra });
  await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 240, 'the game to load');
  return { ev, until, errors, tag, shot };
}
const PA = '00a19b.101010.ff2d8d.0', PA2 = 'ffd400.101010.ff2d8d.0', PB = '1b4fd8.f5c400..1';
const seen = (P, id) => P.ev(`(__apx.mp.players.find(p => p.id === ${id}) || {}).paint`);
// both cars on the grid in one picture, from beside them
const picture = (P, name) => P.ev(`(() => { __apx.renderer.setAnimationLoop(null); const c = __apx.car, r = [...__apx.mp.remotes.values()][0].car, cam = __apx.camera, mx = (c.x + r.x) / 2, mz = (c.z + r.z) / 2, sh = Math.sin(c.h), ch = Math.cos(c.h);
  const st = document.createElement('style'); st.textContent = '#hud,#lights,#tags,#prox{display:none!important}'; document.head.append(st);
  cam.position.set(mx + ch * 7.5 + sh * 5, c.y + 2.6, mz - sh * 7.5 + ch * 5); cam.lookAt(mx, c.y + 0.3, mz); cam.updateMatrixWorld(); __apx.S.world.follow(mx, c.y, mz); __apx.composer.render(0); __apx.composer.render(0); return 1; })()`).then(() => P.shot(name));
try {
  const A = await open(9641, 'a', '&car=mclaren&paint=' + PA);
  await A.ev(`document.getElementById('mpCreate').click(); 1`); await A.until(`__apx.mp && __apx.mp.room`, 20, 'a room');
  const code = await A.ev(`__apx.mp.room`), ida = await A.ev('__apx.mp.id');
  const B = await open(9642, 'b', '&room=' + code + '&car=ferrari&paint=' + PB);
  await A.until(`__apx.mp.players.length === 2`, 20, 'the second player'); await sleep(1500);
  const idb = await B.ev('__apx.mp.id');
  check('each player\'s paint, given when joining, is in the room\'s list on both sides', await seen(A, idb) === PB && await seen(B, ida) === PA && await seen(A, ida) === PA, [await seen(A, idb), await seen(B, ida)]);
  // something that is not a paint: the room keeps no paint for that player
  await B.ev(`__apx.mp.ws.send(JSON.stringify({ t: 'team', team: 'ferrari', paint: '<img src=x>.....1' })); 1`); await sleep(700);
  check('the room refuses a paint that does not read as one', await seen(A, idb) === '', await seen(A, idb));
  await B.ev(`__apx.mp.ws.send(JSON.stringify({ t: 'team', team: 'ferrari', paint: '${PB}' })); 1`); await sleep(700);
  // A changes its main colour in Team Select, opened from the lobby
  await A.ev(`document.getElementById('mpTeam').click(); 1`); await A.until(`__apx.state === 'team' && __apx.teamReady`, 60, 'Team Select'); await sleep(300);
  await A.ev(`document.querySelector('#paintRows button[data-zone="0"][data-c="ffd400"]').click(); 1`); await A.ev(`__apx.press('Escape'); 1`); await A.until(`__apx.state === 'multi'`, 20, 'the lobby again'); await sleep(900);
  check('a paint changed in Team Select from the lobby reaches the other player', await seen(B, ida) === PA2, await seen(B, ida));
  await A.ev(`document.getElementById('mpStart').click(); 1`);
  await Promise.all([A.until(`(__apx.state === 'grid' || __apx.state === 'drive') && !__apx.warm`, 90, 'the grid'), B.until(`(__apx.state === 'grid' || __apx.state === 'drive') && !__apx.warm`, 90, 'the grid')]); await sleep(1500);
  const ra = await A.ev('__apx.roomPainted'), rb = await B.ev('__apx.roomPainted');
  check('on the grid, A draws B\'s car in B\'s paint', ra.endsWith(':' + PB), ra);
  check('and B draws A\'s car in A\'s paint', rb.endsWith(':' + PA2), rb);
  check('each player\'s own car wears their own paint, and no kept car wears any other', await A.ev('__apx.painted') === 'mclaren' && await B.ev('__apx.painted') === 'ferrari', [await A.ev('__apx.painted'), await B.ev('__apx.painted')]);
  await picture(A, 'room-as-a-sees-it'); await picture(B, 'room-as-b-sees-it');
  check('no errors in either page', A.errors.length + B.errors.length === 0, [...A.errors, ...B.errors].slice(0, 3));
} catch (e) { check('the run finished', false, String(e.message || e)); }
console.log(bad ? 'FAILED: ' + bad : 'all passed'); process.exit(bad ? 1 : 0);
