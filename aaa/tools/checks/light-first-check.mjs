// Light first (src/world.js), in a hidden copy of the game: the first download brings the half-size ground pictures
// and sky; the full ones come behind the game and go in at a moment when nothing moves; a phone keeps the half-size
// ones; ?fullfirst loads the full ones from the start. Prints what the game asked the server for before the title.
//   node tools/checks/light-first-check.mjs [BASE=http://localhost:5391/]
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
const PORT = 9683, PROF = '/tmp/browser-gp-light-chrome', BASE = process.env.BASE || 'http://localhost:5391/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
// what the ground's pictures and the sky are right now: the widths in use
const SEEN = `(() => { const w = new Set(); __apx.S.world.scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const k of ['map', 'normalMap', 'roughnessMap']) { const t = m[k]; if (t && t.image && /sparse_grass|asphalt_track/.test(t.userData.pic || '')) w.add(t.image.width); } }); const e = __apx.S.world.scene.environment; return { tex: [...w].sort(), sky: e && e.image ? e.image.width : 0 }; })()`;
async function visit(q, phone) {
  rmSync(PROF, { recursive: true, force: true });
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), asked = [], errs = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Network.requestWillBeSent') asked.push(new URL(m.params.request.url).pathname); if (m.method === 'Runtime.exceptionThrown') errs.push(String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 160)); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Network.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cmd('Emulation.setDeviceMetricsOverride', phone ? { width: 844, height: 390, deviceScaleFactor: 2, mobile: true } : { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&circuit=monza' + q });
  for (let i = 0; i < 900 && !(await ev("!!(window.__apx && window.__apx.state === 'title')")); i++) await sleep(200);
  const first = asked.filter(u => /\/assets\/(tex|sky)\//.test(u)), atTitle = await ev(SEEN);
  await ev("document.getElementById('titleGo').click(); 1");
  // up to 40 s for the full ones to arrive, then a screen change (a menu) for them to go in
  let later = atTitle;
  for (let i = 0; i < 40; i++) {
    await sleep(1000); later = await ev(SEEN); if (later.tex.join() === '2048' && later.sky === 2048) break;
    if (i > 4 && i % 3 === 0) { await ev("(document.querySelector('[data-go=settings]') || {}).click && document.querySelector('[data-go=settings]').click(); 1"); await sleep(300); await ev("__apx.press('Escape'); 1"); }
  }
  const state = await ev('__apx.state');
  ws.close(); chrome.kill(); await sleep(600);
  return { first, atTitle, later, state, all: asked.filter(u => /\/assets\/(tex|sky)\//.test(u)), errs };
}
const a = await visit('', false);
check('the first download asks only for half-size ground pictures and the half-size sky', a.first.length > 0 && a.first.every(u => /_1k\.|metal_plate|sky_1k/.test(u)), a.first);
check('at the title the ground and the sky are the half-size ones', a.atTitle.tex.join() === '1024' && a.atTitle.sky === 1024, a.atTitle);
check('the full ones are fetched behind the game', a.all.some(u => /sparse_grass_nor\.webp/.test(u)) && a.all.some(u => /sky_2k\.hdr/.test(u)), a.all);
check('and are in place after a screen change', a.later.tex.join() === '2048' && a.later.sky === 2048, [a.later, a.state]);
check('no page errors', !a.errs.length, a.errs);
const b = await visit('&phone', true);
check('a phone keeps the half-size ones and never asks for the full ones', b.later.tex.join() === '1024' && b.later.sky === 1024 && !b.all.some(u => /sparse_grass_nor\.webp|sky_2k/.test(u)), [b.later, b.all]);
const c = await visit('&fullfirst', false);
check('?fullfirst: the full ones from the start, no half-size ones asked for', c.atTitle.tex.join() === '2048' && c.atTitle.sky === 2048 && !c.all.some(u => /_1k\./.test(u)), [c.atTitle, c.all]);
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
