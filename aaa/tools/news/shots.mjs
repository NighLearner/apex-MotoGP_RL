// The pictures behind each What's new item (public/news/<id>.webp), taken from the game itself: a race on auto drive
// with AI cars, the camera put where the shot list says, everything but the 3D picture hidden.
//   node tools/news/shots.mjs [ids, comma separated]       (all of SHOTS by default; dev server on 5391)
// cam / look: [metres ahead of the player's car, metres to its left, metres up]. t = seconds after the lights.
// Needs cwebp (Homebrew webp). Same "random" numbers every run, so a run of the same code gives the same picture.
import { spawn, execFileSync } from 'node:child_process'; import { rmSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
const SHOTS = [
  { id: 'gravel', circuit: 'monza', rivals: 0, t: 5, gravel: true },
  { id: 'assists', circuit: 'suzuka', rivals: 0, t: 6, cam: [-7, 0, 2.3], look: [20, 0, 0], line: true },
  { id: 'warmup', circuit: 'spa', rivals: 9, t: -1, cam: [-6, 4, 3], look: [40, 0, 0] },
  { id: 'pro', circuit: 'monza', rivals: 9, t: 7, on: 'next', cam: [-7, 2, 1.7], look: [25, 0, 0.5], level: 'pro' },
  { id: 'open', circuit: 'silverstone', rivals: 9, t: -1, on: 'leader', cam: [13, -3, 1.3], look: [-30, 0, 0.5] },
  { id: 'replays', circuit: 'monaco', rivals: 5, t: 9, on: 'next', cam: [14, 8, 5], look: [-6, 0, 0.5] },
  { id: 'awd', circuit: 'interlagos', rivals: 0, t: 7, cam: [6.5, -4, 0.9], look: [0, 0, 0.6] },
  { id: 'daily', circuit: 'suzuka', rivals: 5, t: 20, cam: [-30, 18, 16], look: [30, 0, 0] },
  { id: 'chat', circuit: 'interlagos', rivals: 9, t: 2.5, cam: [-8, 3, 2.2], look: [25, 0, 0.4] },
  { id: 'paint', team: true },
  { id: 'phones', circuit: 'monza', rivals: 5, t: 6, phone: true },
];
const pick = process.argv[2] ? process.argv[2].split(',') : null, OUT = resolve('public/news'), TMP = '/tmp/browser-gp-news-out';
mkdirSync(TMP, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:5391/', PORT = 9741, PROF = '/tmp/browser-gp-news-chrome', W = 1600, H = 900;
const sleep = ms => new Promise(r => setTimeout(r, ms));
rmSync(PROF, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push((m.params.exceptionDetails.exception?.description || '').slice(0, 200)); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(expr.slice(0, 80) + ' -> ' + (r.result.exceptionDetails.exception?.description || '').slice(0, 200)); return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
const HIDE = `{ const st = document.createElement('style'); st.textContent = 'body>*:not(#gl){display:none!important}'; document.head.append(st); }`;
for (const s of SHOTS) {
  if (pick && !pick.includes(s.id)) continue;
  const phone = !!s.phone;
  await cmd('Emulation.setDeviceMetricsOverride', phone ? { width: 844, height: 390, deviceScaleFactor: 2, mobile: true } : { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await cmd('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: 5 });
  const store = { rivals: String(s.rivals || 0), level: JSON.stringify(s.level || 'normal'), line: String(!!s.line), camera: JSON.stringify('chase') };
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ let s = 11 * 2654435761 >>> 0; Math.random = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; try { localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(store)})) localStorage.setItem('apex.set.' + k, v); localStorage.setItem('apex.set.tutored', 'true'); localStorage.setItem('apex.set.awd', '1'); } catch {} }` });
  await cmd('Page.navigate', { url: `${BASE}?mute&nostats&notutor&nolineup&nopodium&nodaily&nonews&circuit=${s.circuit || 'monza'}&car=ferrari${phone ? '&phone' : ''}` });
  await until(`window.__apx && __apx.state === 'title'`, 240, 'the game to load');
  if (s.team) {
    await ev(`document.getElementById('titleGo').click(); 1`); await sleep(600);
    await ev(`__apx.open('team'); 1`); await sleep(4000);
    await ev(`__apx.paint('ffd500.0a0b12.e8112d.0'); ${HIDE}; 1`); await sleep(1500);
  } else {
    await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(500);
    await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
    await ev(`document.getElementById('startRace').click(); 1`);
    await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the grid');
    await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
    if (s.t < 0) await ev('__apx.frames(90); 1');
    else {
      for (let k = 0; k < 80 && await ev('__apx.state') !== 'drive'; k++) await ev('__apx.frames(30); 1');
      await ev('__apx.auto(true); 1');
      for (let n = Math.round(s.t * 60); n > 0; n -= 30) await ev(`__apx.frames(${Math.min(30, n)}); 1`);
    }
    const NOBLUR = `for (const p of __apx.composer.passes) if (p.uniforms && p.uniforms.amt) p.uniforms.amt.value = 0;`;
    if (s.gravel) {
      let at = null;
      for (let k = 0; k < 600 && !at; k++) {
        await ev('__apx.frames(6); 1');
        at = await ev(`(() => { const T = __apx.S.T, c = __apx.car, j = ((Math.round(c.s / T.ds) % T.N) + T.N) % T.N, S = T.side, l = S.kindL[j] ? S.gL[j] : 0, r = S.kindR[j] ? S.gR[j] : 0, out = l >= r ? 1 : -1, g = Math.max(l, r);
          return g >= 7 && Math.abs(T.k[j]) > 0.005 ? { j, out, g } : null; })()`);
      }
      if (!at) throw new Error('no gravel corner found ' + JSON.stringify(await ev(`(() => { const T = __apx.S.T, S = T.side; if (!S) return 'no T.side, keys ' + Object.keys(T).join(' '); let n = 0, gmax = 0, kmax = 0; for (let i = 0; i < T.N; i++) { if (S.kindL[i] || S.kindR[i]) n++; gmax = Math.max(gmax, S.gL[i], S.gR[i]); kmax = Math.max(kmax, Math.abs(T.k[i])); } return { n, gmax, kmax, N: T.N, s: __apx.car.s }; })()`)));
      await ev(HIDE);
      await ev(`(() => { const T = __apx.S.T, c = __apx.car, j = ${at.j}, o = ${at.out} * (${at.g} + 9), cam = __apx.camera, sh = Math.sin(c.h), ch = Math.cos(c.h);
        cam.position.set(T.x[j] + T.nx[j] * o + sh * 14, c.y + 4.5, T.z[j] + T.nz[j] * o + ch * 14); cam.lookAt(c.x - sh * 4, c.y + 0.5, c.z - ch * 4); cam.updateMatrixWorld();
        ${NOBLUR} __apx.S.world.follow(c.x, c.y, c.z); __apx.composer.render(0); ${NOBLUR} __apx.composer.render(0); return 1; })()`);
    } else if (!phone) {
      await ev(HIDE);
      const [f, l, u] = s.cam, [lf, ll, lu] = s.look;
      await ev(`(() => { const me = __apx.car, R = (__apx.S.rivals && __apx.S.rivals.list || []).map(r => r.car), on = ${JSON.stringify(s.on || '')};
        const ahead = R.filter(r => r.s > me.s).sort((a, b) => a.s - b.s), c = on === 'leader' ? [...R, me].sort((a, b) => b.s - a.s)[0] : on === 'next' && ahead.length ? ahead[0] : me;
        const cam = __apx.camera, sh = Math.sin(c.h), ch = Math.cos(c.h), P = (f, l, u) => [c.x + sh * f + ch * l, c.y + u, c.z + ch * f - sh * l];
        cam.position.set(...P(${f}, ${l}, ${u})); cam.lookAt(...P(${lf}, ${ll}, ${lu})); cam.updateMatrixWorld();
        ${NOBLUR} __apx.S.world.follow(c.x, c.y, c.z); __apx.composer.render(0); ${NOBLUR} __apx.composer.render(0); return 1; })()`);
    } else await ev('__apx.frames(2); 1');
  }
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  const png = `${TMP}/${s.id}.png`; writeFileSync(png, Buffer.from(r.result.data, 'base64'));
  execFileSync('cwebp', ['-quiet', '-q', '78', '-resize', phone ? '1600' : String(W), '0', png, '-o', `${OUT}/${s.id}.webp`]);
  execFileSync('cwebp', ['-quiet', '-q', '74', '-resize', '480', '0', png, '-o', `${OUT}/${s.id}-s.webp`]); // the cards and the menu's corner
  console.log(s.id, Math.round(statSync(`${OUT}/${s.id}.webp`).size / 1024) + ' KB', errs.length ? errs.slice(-1) : '');
}
ws.close(); chrome.kill(); process.exit(0);
