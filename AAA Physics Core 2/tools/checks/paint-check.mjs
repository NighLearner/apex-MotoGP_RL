// The paint panel on Team Select, in a hidden copy of the game: a row of colours for each of the car's own colours,
// sponsor logos on or off, back to team colours; with the mouse, with the arrow keys, and with a pointer that crosses
// other teams on its way to the panel. A paint is kept across a reload, and outside Team Select only the player's own
// car may wear paint (the other cars kept in memory are the AI drivers' cars).
//   node tools/checks/paint-check.mjs [folder for pictures]        needs the dev server on port 5391 (or BASE=...)
// It claims no handle and sends nothing to a server, so it is safe against the live site.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
const PORT = 9671, PROF = '/tmp/browser-gp-paint-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/', W = +(process.env.W || 1280), H = +(process.env.H || 720);
rmSync(PROF, { recursive: true, force: true }); if (OUT) mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200)); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push((r.result.exceptionDetails.exception?.description || 'error in ' + expr).slice(0, 200)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const shot = async name => { if (!OUT) return; await sleep(600); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const sep = BASE.includes('?') ? '&' : '?';
const open = async () => {
  await cmd('Page.navigate', { url: `${BASE}${sep}mute&nostats&notutor&nolineup&nopodium&nodaily&circuit=monza&car=mclaren&pr=1` });
  await until("!!(window.__apx && window.__apx.state === 'title')", 240, 'the title screen'); await ev("document.getElementById('titleGo').click(); 1"); await sleep(600);
};
const toTeam = async () => { await ev("document.getElementById('mpTeam').click(); 1"); await until("__apx.state === 'team' && __apx.teamReady", 60, 'Team Select'); await sleep(400); };
const mid = sel => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const move = (x, y) => cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
const click = async sel => { const [x, y] = await mid(sel); await move(x, y); await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); await sleep(120); };
const press = async code => { await ev(`__apx.press(${JSON.stringify(code)}); 1`); await sleep(60); };
const at = () => ev(`(() => { const a = document.activeElement; return a.dataset.team ? 'team:' + a.dataset.team : a.dataset.zone ? 'chip:' + a.dataset.zone + ':' + a.dataset.c : a.id || a.tagName; })()`);
const chip = (zone, c) => `#paintRows button[data-zone="${zone}"][data-c="${c}"]`;
const paints = () => ev('__apx.paints'), painted = () => ev('__apx.painted'), pick = () => ev('__apx.teamPick');
const rows = () => ev(`[...document.querySelectorAll('#paintRows p')].map(p => p.children.length + ':' + [...p.children].findIndex(b => b.classList.contains('sel'))).join()`);

try {
  await open(); await toTeam(); await shot('1-panel-as-it-opens');
  check('McLaren: three rows of 12 chips, each on the car\'s own colour (the first chip)', await rows() === '12:0,12:0,12:0', await rows());
  check('nothing is painted and nothing is saved to begin with', await paints() === '' && await painted() === '', [await paints(), await painted()]);
  check('"Team colours" is switched off while the car is in team colours, logos read On', await ev("document.getElementById('paintReset').disabled && document.getElementById('paintLogos').textContent.includes('On')"));
  const box = await ev("(() => { const r = document.getElementById('paintBox').getBoundingClientRect(), f = document.getElementById('teamFacts').getBoundingClientRect(), n = document.getElementById('teamRow').getBoundingClientRect(); return [Math.round(r.top - f.bottom), Math.round(n.top - r.bottom), Math.round(r.right), innerWidth]; })()");
  check('the panel sits between the team\'s facts and the row of teams, in the left third of the screen', box[0] >= 4 && box[1] >= 4 && box[2] < box[3] * 0.36, box);

  // the mouse
  await click(chip(0, '00a19b'));
  check('a click on a colour in the first row paints the car and saves it', await paints() === 'mclaren=00a19b...1' && await painted() === 'mclaren', [await paints(), await painted()]);
  check('that chip is now the marked one, and "Team colours" is on', await rows() === '12:5,12:0,12:0' && !(await ev("document.getElementById('paintReset').disabled")), await rows());
  await click(chip(2, 'ff2d8d')); await click('#paintLogos');
  check('third colour and logos off', await paints() === 'mclaren=00a19b..ff2d8d.0' && (await ev("document.getElementById('paintLogos').textContent")).includes('Off'), await paints());
  await shot('2-mclaren-painted');

  // the arrow keys
  await ev(`document.querySelector('#teamRow [data-team="mclaren"]').focus(); 1`); await press('ArrowUp');
  check('up from the team row goes to the panel\'s last row', await at() === 'paintLogos', await at());
  await press('ArrowRight'); const r1 = await at(); await press('ArrowRight'); const r2 = await at(); await press('ArrowLeft');
  check('left and right stay inside that row', r1 === 'paintReset' && r2 === 'paintReset' && await at() === 'paintLogos', [r1, r2, await at()]);
  await press('ArrowUp'); const u1 = await at(); await press('ArrowRight'); await press('ArrowRight'); await press('ArrowRight'); const u2 = await at();
  check('up goes to the third colour row, right moves along its chips', u1 === 'chip:2:' && u2 === 'chip:2:ffd400', [u1, u2]);
  await press('Enter');
  check('Enter on a chip sets that colour', await paints() === 'mclaren=00a19b..ffd400.0', await paints());
  await press('ArrowUp'); await press('ArrowUp'); await press('ArrowUp'); const top = await at();
  check('up stops at the first row', top === 'chip:0:ffd400', top);
  for (let k = 0; k < 4; k++) await press('ArrowDown');
  check('down from the last row goes to the team on show, not to the nearest team below', await at() === 'team:mclaren' && await pick() === 'mclaren', [await at(), await pick()]);

  // a pointer on its way from a team far along the row to the panel crosses other teams: the car on show must not change
  const [cx, cy] = await mid('#teamRow [data-team="cadillac"]'); await move(cx, cy); await sleep(900); await until('__apx.teamReady', 60, 'the Cadillac');
  check('a pointer resting on a team shows that team', await pick() === 'cadillac', await pick());
  check('Cadillac has two colours: two rows', await rows() === '12:0,12:0', await rows());
  const [px, py] = await mid(chip(1, 'e8112d')); for (let k = 1; k <= 30; k++) { await move(cx + (px - cx) * k / 30, cy + (k < 24 ? 0 : (py - cy) * (k - 23) / 7)); await sleep(16); }
  await sleep(400);
  check('after crossing nine other teams in half a second the panel is still the Cadillac\'s', await pick() === 'cadillac', await pick());
  await click(chip(1, 'e8112d'));
  check('and the click paints the Cadillac', await paints() === 'mclaren=00a19b..ffd400.0;cadillac=.e8112d..1' && await painted() === 'mclaren,cadillac', [await paints(), await painted()]);
  await shot('3-cadillac-painted-not-chosen');

  // leaving Team Select without choosing the Cadillac: it goes back to its own paint, because an AI driver may take it
  await press('Escape'); await sleep(500);
  check('outside Team Select only the player\'s own car wears paint', await painted() === 'mclaren' && await ev("__apx.state !== 'team'"), [await painted(), await ev('__apx.state')]);
  check('the paint for the Cadillac is still saved for when the player takes it', (await paints()).includes('cadillac=.e8112d..1'), await paints());

  // kept across a reload
  await open();
  check('after a reload the paints are there and the player\'s car wears its own', await paints() === 'mclaren=00a19b..ffd400.0;cadillac=.e8112d..1' && await painted() === 'mclaren', [await paints(), await painted()]);
  await toTeam();
  check('and the panel shows them', await rows() === '12:5,12:0,12:3' && (await ev("document.getElementById('paintLogos').textContent")).includes('Off'), await rows());

  // taking another team: the car left behind goes back to its own paint, the new one wears the player's paint for it
  await ev(`document.querySelector('#teamRow [data-team="cadillac"]').focus(); 1`); await until('__apx.teamReady', 60, 'the Cadillac'); await sleep(300); await press('Enter'); await until("__apx.state !== 'team'", 30, 'Team Select to close');
  check('choosing the Cadillac: it wears its paint and the McLaren is back in team colours', await painted() === 'cadillac', await painted());

  // back to team colours
  await toTeam(); await click('#paintReset');
  check('"Team colours" takes the paint off and forgets it', await paints() === 'mclaren=00a19b..ffd400.0' && await painted() === '' && await rows() === '12:0,12:0', [await paints(), await painted(), await rows()]);
  check('the keyboard is not left on a switched-off button', await at() === 'paintLogos', await at());
  await shot('4-cadillac-back-to-team-colours');
  check('no errors in the page', errs.length === 0, errs.slice(0, 3));
} catch (e) { check('the run finished', false, String(e.message || e)); console.log('errors', JSON.stringify(errs.slice(0, 3))); }
console.log(bad ? 'FAILED: ' + bad : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
