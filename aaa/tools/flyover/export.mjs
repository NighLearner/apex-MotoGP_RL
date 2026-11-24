// Saves a circuit's whole world, as the game builds it, to a file Blender can open (out/<circuit>.glb), with the facts
// the film needs beside it (out/<circuit>.json: the lap's middle line, the sun's direction, every tree).
// Then the race is run (the game's own cars, the player's on Auto drive) and where every car is, 60 times a second from
// FROM to TO seconds after the lights (default 55 to 140: the end of the first lap), is saved to out/<circuit>_race.json,
// for the film's moving cars.
//   node tools/flyover/export.mjs [circuit]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { writeFileSync, mkdirSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
const RACE = process.env.GRID !== '0' && process.env.RACE !== '0', WANT = RACE ? 3 : 2; // RACE=0: the world and the cars on the grid only
const circuit = process.argv[2] || 'monza', OUT = new URL('./out/', import.meta.url).pathname, PORT = 9641, TAKE = 9642, BASE = process.env.BASE || 'http://localhost:5391/';
mkdirSync(OUT, { recursive: true });
// the page sends the two files here
let got = 0; const done = new Promise(res => createServer((req, r) => {
  r.setHeader('Access-Control-Allow-Origin', '*'); if (req.method !== 'POST') { r.end(); return; }
  const f = createWriteStream(OUT + circuit + (req.url.includes('race') ? '_race.json' : req.url.includes('json') ? '.json' : '.glb')); req.pipe(f); f.on('finish', () => { r.end('ok'); if (++got === WANT) res(); });
}).listen(TAKE));
const prof = `${tmpdir()}/apex-flyover-export`; rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
await cmd('Runtime.enable');
await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&all&circuit=${circuit}&pr=1` });
for (let i = 0; i < 900; i++) { if (await ev(`!!(window.__apx && window.__apx.state === 'title')`)) break; await sleep(200); }
if (process.env.GRID !== '0') {  // start a race, so the film has the game's own cars standing on the grid (GRID=0: an empty road)
  await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
  await ev(`document.getElementById('toSetup').click(); 1`); for (let i = 0; i < 100; i++) { if (await ev(`__apx.state === 'setup'`)) break; await sleep(200); }
  await ev(`document.getElementById('startRace').click(); 1`);
  for (let i = 0; i < 900; i++) { if (await ev(`__apx.state === 'intro' || __apx.state === 'grid'`)) break; await sleep(200); }
  await sleep(1500);
}
console.log(await ev(`(async () => {
  const { GLTFExporter } = await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
  const A = __apx, S = A.S, T = S.T, scene = S.world.scene; A.renderer.setAnimationLoop(null);
  // not for the film: the driving line, the lamps, the cars' painted shadows (and the cars themselves when no race was started); and the flat tree pictures, which Blender replaces with whole trees
  const trees = [], cars = []; let hid = 0;
  for (const o of scene.children) {
    let car = false; o.traverse(q => { if (/^(body|wheel_|ground-shade|driver)/.test(q.name)) car = true; });
    const racing = A.state !== 'title';
    if (car && racing) { cars.push(o.name || 'car'); o.traverse(q => { if (q.name === 'ground-shade') q.visible = false; }); }
    if ((car && !racing) || o.isLight || o === S.lineView.mesh || ['trees', 'tree-shade'].includes(o.name)) { o.visible = false; hid++; }
    if (o.name === 'trees') { const p = o.geometry.attributes.position, u = o.geometry.attributes.uv;
      for (let k = 0; k < p.count; k += 8) { const x0 = p.getX(k), z0 = p.getZ(k), x1 = p.getX(k + 1), z1 = p.getZ(k + 1), tile = Math.round(u.getX(k) * 4) + 4 * Math.round((1 - u.getY(k)) * 4 - 1);
        trees.push([+((x0 + x1) / 2).toFixed(2), +p.getY(k).toFixed(2), +((z0 + z1) / 2).toFixed(2), +(p.getY(k + 3) - p.getY(k)).toFixed(2), +Math.hypot(x1 - x0, z1 - z0).toFixed(2), tile >> 1, +Math.atan2(z1 - z0, x1 - x0).toFixed(3)]); } }
  }
  const glb = await new Promise((res, rej) => new GLTFExporter().parse(scene, res, rej, { binary: true, onlyVisible: true, maxTextureSize: 2048 }));
  const line = []; for (let i = 0; i < T.N; i += 4) line.push([+T.x[i].toFixed(2), +T.y[i].toFixed(2), +T.z[i].toFixed(2)]);
  const d = S.world.sunDir, meta = { circuit: S.c.id, name: S.c.fullName || S.c.name, len: T.len, halfW: T.halfW, sun: [d.x, d.y, d.z], line, pit: T.pit ? { side: T.pit.side, from: T.pit.from / 4 | 0, count: T.pit.count / 4 | 0 } : null, kinds: ['fir_sapling_medium', 'island_tree_01', 'island_tree_02', 'island_tree_03', 'jacaranda_tree', 'searsia_lucida', 'tree_small_02'], trees };
  await fetch('http://127.0.0.1:${TAKE}/glb', { method: 'POST', body: glb }); await fetch('http://127.0.0.1:${TAKE}/json', { method: 'POST', body: JSON.stringify(meta) });
  return 'sent: ' + (glb.byteLength / 1e6).toFixed(0) + ' MB, ' + cars.length + ' cars on the grid, ' + trees.length + ' trees, ' + hid + ' things left out, ' + line.length + ' points of the lap';
})()`));
if (RACE) {
  const FROM = +(process.env.FROM || 55), TO = +(process.env.TO || 140);
  await ev(`(() => { const S = __apx.S; window.__cars = [{ view: __apx.view, car: S.car }, ...S.rivals.list.map(r => ({ view: r.view, car: r.car }))]; window.__rec = { fps: 60, from: ${FROM}, len: S.T.len, cars: __cars.map(c => ({ at: [+c.view.root.position.x.toFixed(2), +c.view.root.position.z.toFixed(2)] })), frames: [] }; __apx.auto(true); __apx.startGrid(); return 1; })()`);
  for (let k = 0; k < 80 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
  // each car on each frame: where it is, how it is turned (as three.js has it, y up), and how far round the lap
  const step = `(n, keep) => { for (let i = 0; i < n; i++) { __apx.frames(1); if (keep) __rec.frames.push(__cars.flatMap(c => { const p = c.view.root.position, q = c.view.root.quaternion; return [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3), +q.x.toFixed(5), +q.y.toFixed(5), +q.z.toFixed(5), +q.w.toFixed(5), +c.car.s.toFixed(1)]; })); } return __rec.frames.length; }`;
  for (let t = 0; t < FROM; t += 2) await ev(`(${step})(120, false)`);
  for (let t = FROM; t < TO; t += 2) await ev(`(${step})(120, true)`);
  console.log(await ev(`(async () => { await fetch('http://127.0.0.1:${TAKE}/race', { method: 'POST', body: JSON.stringify(__rec) }); return 'race: ' + __rec.frames.length + ' frames of ' + __rec.cars.length + ' cars, from ' + __rec.from + ' s; state ' + __apx.state; })()`));
}
await done; ws.close(); chrome.kill(); process.exit(0);
