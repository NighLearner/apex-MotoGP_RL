// Is anything on screen cut off? Opens every menu screen (and the race screen and pause menu) at several window sizes and
// lists each piece of text, picture or button that is cut: running past the window's edge, hidden past the edge of a box
// that does not scroll, or text cut short inside its own box (… or clipped). A box that scrolls is fine; what is inside it
// is judged against the box. Pictures of every screen with a cut go to the folder given.
//   node tools/checks/cut-check.mjs [picture folder] [screen,screen] [size,size]       dev server on 5391 (or BASE)
//   sizes as 1280x720; default: the usual laptop and desktop sizes, small to large
//   PHONE=1: the game as a phone (phone browser, touch, landscape), at phone sizes with the browser's bars taken off
// Also: every button and link must be the thing a tap or click on its middle reaches (nothing laid over it).
import { buttonFit, verifyButtonCheck } from './button-fit.mjs';
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
const PORT = process.env.PHONE ? 9666 : 9665, PROF = '/tmp/browser-gp-cut-chrome' + (process.env.PHONE ? '-phone' : ''), OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
const PHONE = !!process.env.PHONE;
const local = ['localhost','127.0.0.1'].includes(new URL(BASE).hostname);
const rooms = ['room', ...(PHONE ? ['drivers','chat'] : []), 'queue'];
const SCREENS = process.argv[3] ? process.argv[3].split(',') : [
  'title','menu','today','world','news','settings','assists','more','keys','controls',
  'single','setup','team','board','multi',...(local ? rooms : []),'hub','profile','account',
  'story','ready','drive','pause','results','replay','leaderboard'
];
const SIZES = (process.argv[4] || (PHONE ? '844x344,667x320,740x360,915x412,932x430' : '1024x640,1280x720,1366x768,1440x900,1536x864,1920x1080,2560x1440,1100x1000')).split(',').map(s => s.split('x').map(Number));
if (OUT) mkdirSync(OUT, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 60) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return null; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + ' | ' + errs.slice(0, 3).join(' | ') + ' | state ' + await ev('window.__apx && __apx.state')); };
await cmd('DOM.enable'); await cmd('CSS.enable'); await cmd('Runtime.enable'); await cmd('Page.enable');
const size = async (w, h) => { await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: PHONE ? 2 : 1, mobile: PHONE, ...(PHONE ? { screenOrientation: { type: 'landscapePrimary', angle: 90 } } : {}) }); await ev(`dispatchEvent(new Event('resize')); 1`); };
if (PHONE) { await cmd('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }); await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await size(SIZES[0][0], SIZES[0][1]); }

// In the page: every cut piece on the screen that is showing. Leaves = elements with text of their own, pictures, inputs and buttons.
const FIND = `(() => {
  const W = innerWidth, H = innerHeight, out = [], seen = new Set();
  const roots = [...document.querySelectorAll('.screen.on')]; const hud = document.getElementById('hud'); if (hud && hud.checkVisibility && hud.checkVisibility()) roots.push(hud);
  const faded = el => { for (let p = el; p && p !== document.body; p = p.parentElement) if (+getComputedStyle(p).opacity < 0.5) return true; return false; }; // fading in or out (a slide of a carousel)
  const shown = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 1 && el.getBoundingClientRect().height > 1 && !faded(el) && !el.closest('[data-bg]'); // data-bg: a picture behind text on purpose
  const label = el => { const parts = []; for (let e = el; e && parts.length < 3; e = e.parentElement) { parts.unshift(e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/)[0] : '')); if (e.id) break; } return parts.join(' > '); };
  const text = el => (el.innerText || el.value || el.getAttribute('alt') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
  const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
  const add = (el, why) => { const k = label(el) + '|' + why; if (seen.has(k)) return; seen.add(k); out.push({ what: label(el), why, text: text(el) }); };
  for (const root of roots) for (const el of root.querySelectorAll('*')) {
    if (!shown(el)) continue;
    if (el.closest('[data-marquee]')) continue; // a line that runs past the edge on purpose (the main menu's news ticker)
    const cs = getComputedStyle(el), leaf = ownText(el) || /^(IMG|SVG|CANVAS|INPUT|BUTTON|VIDEO)$/.test(el.tagName), r = el.getBoundingClientRect();
    if (!leaf && !/(auto|scroll)/.test(cs.overflowY + cs.overflowX)) continue;
    // cut by its own box: text longer than the box it sits in, and that box hides the rest
    const trim = !!el.closest('[data-trim]'); // data-trim: shortened on purpose, the full text is a press away (What's new)
    if (!trim && ownText(el) && /(hidden|clip)/.test(cs.overflowX + cs.overflowY) && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) add(el, 'text cut inside its own box');
    if (!trim && ownText(el) && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) add(el, 'text shortened with …');
    // cut by a box round it (one that does not scroll), or by the window
    // a box that scrolls (a list, the strip of circuit cards) is fine; a whole screen that scrolls is not: past the window is cut
    let clip = null, scroller = null;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p), ox = ps.overflowX + ' ' + ps.overflowY; if (/(auto|scroll)/.test(ox) && (!p.classList.contains('screen') || window.__phoneScroll)) { scroller = p; break; } if (!clip && /(hidden|clip)/.test(ox)) clip = p; }
    const edge = (b, who) => { const over = Math.max(r.right - b.right, b.left - r.left, r.bottom - b.bottom, b.top - r.top); if (over > 2) add(el, who + ' by ' + Math.round(over) + ' px'); };
    if (clip) edge(clip.getBoundingClientRect(), 'cut by the edge of ' + label(clip));
    const box = scroller, scrolls = !!scroller;
    if (!scrolls) edge({ left: 0, top: 0, right: W, bottom: H }, 'past the edge of the window');
    else if (!(window.__phoneScroll && box.closest('.screen') && box.closest('.screen').scrollHeight > box.closest('.screen').clientHeight)) { const b = box.getBoundingClientRect(); if (b.right > W + 2 || b.bottom > H + 2 || b.left < -2 || b.top < -2) add(box, 'a scrolling box past the edge of the window'); } // on a phone, inside a screen that scrolls: reached by scrolling the screen
  }
  // one thing on top of another: text over text, or text over a picture or icon (each pair once)
  const leaves = [];
  for (const root of roots) for (const el of root.querySelectorAll('*')) { if (!shown(el)) continue; const txt = ownText(el), pic = /^(IMG|svg|SVG|CANVAS)$/.test(el.tagName); if (!txt && !pic) continue; if (el.closest('[data-deco]')) continue; /* data-deco: drawn behind on purpose (a big faint number, an outline) */ if (el.closest('[aria-hidden=true]') && !pic) continue; leaves.push({ el, txt, r: el.getBoundingClientRect() }); }
  const hidden = el => { for (let p = el.parentElement; p; p = p.parentElement) { const ps = getComputedStyle(p); if (/(auto|scroll)/.test(ps.overflowX + ps.overflowY) && !p.classList.contains('screen')) return p; } return null; };
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    const a = leaves[i], b = leaves[j]; if (!a.txt && !b.txt) continue; if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w > 4 && h > 4) { const sa = hidden(a.el), sb = hidden(b.el); if (sa && sa !== sb) continue; if (sb && sa !== sb) continue; add(a.el, 'on top of ' + label(b.el) + ' "' + text(b.el) + '"'); }
  }
  // a button or link something else lies over: a tap or click on its middle reaches the other thing instead
  for (const root of roots) for (const el of root.querySelectorAll('button, a[href], input, select, [role=button]')) {
    if (!shown(el) || el.disabled) continue;
    const r = el.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    if (x < 0 || y < 0 || x > W || y > H) continue; // past the window: reported above
    const sc = hidden(el); if (sc) { const b = sc.getBoundingClientRect(); if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue; } // scrolled out of its list: fine
    const top = document.elementFromPoint(x, y); if (!top || top === el || el.contains(top) || top.contains(el)) continue;
    add(el, 'covered by ' + label(top) + ' "' + text(top) + '" (a tap on it reaches that instead)');
  }
  return out;
})()`;

const open = async name => {
  if (name === 'profile') {
    if (await ev('__apx.state') !== 'hub') await open('hub');
    await until("!!document.querySelector('#hubList button[data-h]')",15,'profile in the player hub');
    await ev("document.querySelector('#hubList button[data-h]').click();1");
    await until("document.getElementById('proBig').querySelector('dd') !== null",15,'profile data');
    return;
  }
  if (rooms.includes(name)) {
    if (!local) throw Error('Room fixtures require a local game');
    if (name === 'queue') {
      await ev("__apx.open('multi');document.getElementById('mpQuickGo').click();1");
      await until("__apx.mp?.sched && __apx.mp.lobby",10,'Quick Match queue');
    } else {
      if (!await ev('__apx.mp?.lobby')) {
        await ev("__apx.open('multi');document.getElementById('mpCreate').click();1");
        await until("__apx.mp?.lobby",10,'private room');
      }
      if (PHONE) await ev(`document.querySelector('#mpTabs [data-tab="${name === 'room' ? 'side' : name}"]').click();1`);
    }
    return;
  }
  if (name === 'leaderboard') {
    await cmd('Page.navigate',{url: BASE+'leaderboard.html?nostats'});
    await until("!!document.querySelector('#circuits a')",20,'leaderboard navigation');
    return;
  }
  if (name === 'results' || name === 'replay') {
    await open('drive');
    await until('__apx.tape?.n > 110',30,'enough frames for replay');
    await ev("__apx.finish();1");
    await until("__apx.state === 'results'",25,'results');
    if (name === 'replay') {
      await ev("document.querySelector('[data-result=replay]').click();1");
      await until("__apx.state === 'replay'",25,'replay');
      await ev("if (__apx.play.on) document.getElementById('rpPlay').click();1");
    }
    return;
  }
  if (name === 'controls') { await ev("document.getElementById('menuDev').click();1"); return; }
  if (name === 'assists') { await ev("__apx.open('settings');document.querySelector('#settingsTiles [data-tile=assists]').click();1"); return; }
  if (name === 'ready') { await ev("__apx.show('ready');1"); return; }
  if (name === 'title') { await ev("__apx.show('title');1"); return; }
  if (name === 'today') {
    await ev("__apx.show('menu'); document.getElementById('menuDaily').click();1");
    await until("__apx.state === 'today'", 10, 'Today’s Track');
    // Exercise the populated list even on a brand-new local database. Never submit a lap.
    await ev(`(() => {
      const d = __apx.daily, saved = d.load;
      d.load = async () => ({ of:10, laps:Array.from({length:10},(_,i) => ({
        handle:'Driver' + (i+1), time:84+i, replay:true
      })) });
      try { document.getElementById('dayRefresh').click(); } finally { d.load = saved; }
      return 1;
    })()`);
    await until("document.querySelectorAll('#dayRows [data-ghost]').length===10",5,'daily replay controls');
    await ev("document.querySelector('#dayRows [data-ghost]').click();1");
    return;
  }
  if (name === 'drive' || name === 'pause') {
    if (await ev(`__apx.state`) !== 'drive' && await ev(`__apx.state`) !== 'pause') { await ev(`__apx.open('single'); 1`); await sleep(400); await ev(`document.getElementById('pickGo').click(); 1`); await sleep(400); await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro' || __apx.state === 'lineup' || __apx.state === 'grid' || __apx.state === 'drive'`, 60, 'the race'); for (let i = 0; i < 6 && await ev(`__apx.state`) !== 'drive'; i++) { await ev(`__apx.press('Enter'); 1`); await sleep(1500); } await until(`__apx.state === 'drive'`, 60, 'driving'); await sleep(1500); }
    if (name === 'pause' && await ev(`__apx.state`) === 'drive') await ev(`__apx.press('Escape'); 1`);
    if (name === 'drive' && await ev(`__apx.state`) === 'pause') await ev(`__apx.press('Escape'); 1`);
    await sleep(500); return;
  }
  if (['drive', 'pause', 'grid'].includes(await ev(`__apx.state`))) { await ev(`__apx.show('menu'); 1`); await sleep(300); }
  await ev(`__apx.open(${JSON.stringify(name)}); 1`); await sleep(1500);
};

await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nopodium&nonews' });
if (PHONE) { await until(`!!window.__apx`, 180, 'the game'); } // on a phone a screen taller than the window scrolls with a finger (html.phone .screen.panel), so what is below is reachable
await until(`window.__apx && __apx.state === 'title'`, 180, 'the title');
await ev(`__apx.show('menu'); 1`); await sleep(1500);
await verifyButtonCheck(cmd,ev);
console.log('Button check detected both known collisions and accepted the padded control');
const found = new Map(); let shots = 0, controls = 0;
for (const name of SCREENS) {
  try {
    await open(name);
    if (name !== 'leaderboard') await until('__apx.state === '+JSON.stringify(rooms.includes(name) ? 'multi' : name), 10, name);
  } catch (e) { console.log('could not open ' + name + ': ' + e.message); process.exit(2); }
  console.log('Checking '+name);
  for (const [w, h] of SIZES) {
    await size(w, h); await sleep(700);
    if (name === 'queue' && !await ev("__apx.mp?.lobby && document.getElementById('qmLeave').checkVisibility()")) throw Error('Queue closed before check');
    if (process.env.CANARY) await ev(`(() => { const d = document.createElement('b'); d.textContent = 'CANARY LABEL THAT IS FAR TOO LONG'; d.style.cssText = 'display:block;width:40px;overflow:hidden;white-space:nowrap'; document.querySelector('.screen.on').append(d); return 1; })()`); // CANARY=1: one cut label put in on purpose, to prove the check still finds cuts
    if (PHONE) await ev(`window.__phoneScroll = 1`);
    const cuts = await ev(FIND); if (!Array.isArray(cuts)) { console.log('the check itself failed on ' + name + ': ' + errs.slice(-1)[0]); process.exit(2); }
    const fit = await buttonFit(cmd,ev,async state => {
      if (!OUT) return;
      const r = await cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
      writeFileSync(`${OUT}/${name}-${w}x${h}-${state}.jpg`,Buffer.from(r.result.data,'base64'));
      shots++;
    });
    if (name === 'today' && !await ev("document.querySelector('#dayBack').checkVisibility() && document.querySelectorAll('#dayRows button').length===20")) throw Error('Missing Today controls');
    if (!fit.count && !['drive','intro','grid','lineup','podium'].includes(name)) throw Error('No controls measured on '+name);
    controls += fit.count;
    cuts.push(...fit.problems);
    for (const c of cuts) { const k = name + '|' + c.what + '|' + c.why.replace(/ by \d+ px$/, ''); const f = found.get(k) || { name, ...c, sizes: [] }; f.sizes.push(w + 'x' + h); found.set(k, f); }
    if ((cuts.length || process.env.ALL) && OUT) { const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); writeFileSync(`${OUT}/${name}-${w}x${h}.jpg`, Buffer.from(r.result.data, 'base64')); shots++; }
  }
  if (rooms.includes(name) && (name === 'queue' || !rooms.includes(SCREENS[SCREENS.indexOf(name)+1]) || SCREENS[SCREENS.indexOf(name)+1] === 'queue')) {
    await ev("document.getElementById(__apx.mp?.sched ? 'qmLeave' : 'mpLeave').click();1");
    await until('!__apx.mp',5,'leave test room');
  }
}
const all = [...found.values()];
for (const name of SCREENS) { const list = all.filter(f => f.name === name); console.log(`\n${name}: ${list.length ? list.length + ' cut' : 'nothing cut'}`); for (const f of list) console.log(`  ${f.what}  "${f.text}"  ${f.why}  at ${f.sizes.length === SIZES.length ? 'every size' : f.sizes.join(' ')}`); }
console.log(`\n${all.length} cut pieces${OUT ? ', ' + shots + ' pictures in ' + OUT : ''}; page errors: ${errs.length}`); if (errs.length) console.log(errs.slice(0, 5).join('\n'));
console.log(controls+' control states measured (default, hover, keyboard focus)');
process.exit(all.length || errs.length || !controls ? 1 : 0);
