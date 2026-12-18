// The full-screen What's new: shown once after the title to a returning player who has not seen the newest entry, never
// on a first visit; Next, Skip, the cards, the arrow keys and Esc work; the menu's card opens it again; nothing is cut off.
//   node tools/checks/news-check.mjs [picture folder]      (dev server on 5391; PHONE=1 = a phone, W= H= = window size)
import { spawn } from 'node:child_process'; import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
const DIR = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/', PHONE = !!process.env.PHONE, W = +(process.env.W || 1600), H = +(process.env.H || 900);
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only'); process.exit(1); }
if (DIR) mkdirSync(DIR, { recursive: true });
const PORT = 9743, PROF = '/tmp/browser-gp-news-check'; rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push((m.params.exceptionDetails.exception?.description || '').slice(0, 200)); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async x => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(x.slice(0, 80) + ' ' + (r.result.exceptionDetails.exception?.description || '').slice(0, 200)); return r.result?.result?.value; };
const until = async (x, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(x)) return true; await sleep(200); } throw new Error('timed out: ' + what); };
const shot = async name => { if (!DIR) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); writeFileSync(`${DIR}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const press = async (key, code = key) => { await cmd('Input.dispatchKeyEvent', { type: 'keyDown', key, code }); await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key, code }); await sleep(250); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', PHONE ? { width: 844, height: 390, deviceScaleFactor: 2, mobile: true } : { width: W, height: H, deviceScaleFactor: 1, mobile: false });
if (PHONE) await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
let fails = 0; const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) fails++; };
let opened = false;
const load = async (store, q = '') => {
  const url = `${BASE}?mute&nostats&nodaily${q}`;
  if (!opened) { await cmd('Page.navigate', { url }); await until(`window.__apx && __apx.state === 'title'`, 240, 'the title'); opened = true; }
  await ev(`localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(store)})) localStorage.setItem(k, v); 1`);
  await cmd('Page.navigate', { url }); await sleep(500); await until(`window.__apx && __apx.state === 'title'`, 240, 'the title');
  await ev(`document.getElementById('titleGo').click(); 1`); await sleep(1500); };
const st = () => ev('__apx.state');
// 1. a first visit: no What's new (the lessons or the phone's first race take over), and everything counts as seen
await load({});
check(await st() !== 'news', 'first visit: no What\'s new (state ' + await st() + ')');
check(await ev(`localStorage.getItem('apex.set.newsSeen')`) !== null, 'first visit: the newest entry counts as seen');
const newest = await ev(`JSON.parse(localStorage.getItem('apex.set.newsSeen'))`); // the newest entry's id, as the game itself stores it (the built copy the gate serves has no /src to import)
// 2. a returning player who saw an older entry: What's new first, with the count, then Skip goes to the menu
await load({ 'apex.set.tutored': 'true', 'apex.set.newsSeen': '"gravel"', 'apex.set.awd': '1' });
check(await st() === 'news', 'returning player: What\'s new after the title (state ' + await st() + ')');
const count = await ev(`document.getElementById('wnCount').textContent`); check(/^\d+ new since your last visit$/.test(count), 'the count says how many are new: "' + count + '"');
check(await ev(`document.querySelectorAll('#wnCards i').length`) === +count.split(' ')[0], 'that many cards marked New');
await sleep(1200); await shot(PHONE ? 'phone-1' : `news-${W}x${H}-1`);
const cut = await ev(`(() => { const bad = []; for (const el of document.querySelectorAll('#s-news #wnTxt *, #wnTag *, #wnBtns button')) { if (el.scrollWidth > el.clientWidth + 3 || el.scrollHeight > el.clientHeight + 3) bad.push(el.id || el.tagName); const r = el.getBoundingClientRect(); if (r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push((el.id || el.tagName) + ' off screen'); } const t = document.getElementById('wnTxt').getBoundingClientRect(), b = document.getElementById('wnBottom').getBoundingClientRect(); if (t.bottom > b.top - 4) bad.push('text runs into the cards'); return bad; })()`);
check(!cut.length, 'nothing cut off or overlapping on the first entry ' + JSON.stringify(cut));
const title0 = await ev(`document.getElementById('wnTitle').textContent`);
await press('ArrowRight'); check(await ev(`document.getElementById('wnTitle').textContent`) !== title0, 'right arrow: the next entry');
await press('ArrowLeft'); check(await ev(`document.getElementById('wnTitle').textContent`) === title0, 'left arrow: back again');
await ev(`document.getElementById('wnNext').click(); 1`); await sleep(700); check((await ev(`document.getElementById('wnDate').textContent`)).includes('2 of'), 'Next: the second entry');
// every entry: its picture loads and its words fit
const n = await ev(`document.querySelectorAll('#wnCards button').length`); let worst = [];
for (let k = 0; k < n; k++) { await ev(`document.querySelectorAll('#wnCards button')[${k}].click(); 1`); await sleep(900);
  const r = await ev(`(() => { const img = document.querySelector('#wnBg img.on'), t = document.getElementById('wnTxt').getBoundingClientRect(), b = document.getElementById('wnBottom').getBoundingClientRect(); return { img: !!(img && img.naturalWidth), clash: t.bottom > b.top - 4, title: document.getElementById('wnTitle').textContent }; })()`);
  if (!r.img || r.clash) worst.push(r); }
check(!worst.length, `all ${n} entries: picture shown and words clear of the cards ` + JSON.stringify(worst));
await shot(PHONE ? 'phone-last' : `news-${W}x${H}-last`);
check(await ev(`document.getElementById('wnNext').textContent`) === 'Done', 'the last entry: Next says Done');
await ev(`document.getElementById('wnNext').click(); 1`); await sleep(500); check(await st() === 'menu', 'Done: the menu');
// 3. the next visit: seen, so straight to the menu
await load({ 'apex.set.tutored': 'true', 'apex.set.newsSeen': JSON.stringify(await ev(`JSON.parse(localStorage.getItem('apex.set.newsSeen'))`)) });
check(await st() === 'menu', 'next visit: straight to the menu');
check(await ev(`document.querySelectorAll('#menuNews .nSlide').length===2 && !document.getElementById('menuPaddock') && document.getElementById('newsCount').textContent==='1 / 2'`), 'two cards, Paddock first, no duplicate button');
await ev(`document.getElementById('menuNews').click(); 1`); await sleep(400);
check(await ev(`document.getElementById('paddock').open`), 'first card opens Paddock');
await press('Escape'); await sleep(300);
check(await ev(`!document.getElementById('paddock').open`), 'Paddock closes on Escape');
// 4. the menu's card opens it again, with Back, and Esc returns to the menu
await ev(`document.querySelector('#menuNews [data-k="1"]').click(); document.getElementById('menuNews').click(); 1`); await sleep(500);
check(await st() === 'news' && await ev(`document.getElementById('wnSkip').textContent`) === 'Back', 'the menu card opens What\'s new with Back');
await press('Escape'); check(await st() === 'menu', 'Esc: the menu');
// 5. Skip and the entry's own button
await load({ 'apex.set.tutored': 'true', 'apex.set.newsSeen': '"daily"' });
await ev(`document.getElementById('wnSkip').click(); 1`); await sleep(400); check(await st() === 'menu', 'Skip: the menu');
await ev(`document.querySelector('#menuNews [data-k="1"]').click(); document.getElementById('menuNews').click(); 1`); await sleep(400);
const go = await ev(`(() => { const b = [...document.querySelectorAll('#wnCards button')].find(b => b.textContent.includes('Gravel')); b.click(); return document.getElementById('wnGo').textContent; })()`);
await ev(`document.getElementById('wnGo').click(); 1`); await sleep(800); check(await st() === 'single' && go === 'Try it at Monza', 'the Gravel entry\'s button opens the circuit screen (' + await st() + ')');
// 6. a room link never gets it
await load({ 'apex.set.tutored': 'true', 'apex.set.newsSeen': '"daily"' }, '&nonews');
check(await st() === 'menu', '?nonews: straight to the menu');
// 7. the online scoreboard on the menu (numbers fed in; the real ones come with the check-in, worker/stats.js)
await load({ 'apex.set.tutored': 'true', 'apex.set.newsSeen': JSON.stringify(newest) });
check(await st() === 'menu', 'scoreboard: on the menu');
check(await ev(`document.getElementById('menuOnline').classList.contains('hidden')`), 'scoreboard: hidden until the server has given a number');
for (const [online, driving] of [[1044,512],[99999,12345],[1623,274]]) {
await ev(`__apx.online(${online}, ${driving}); 1`); await sleep(300);
const sb = await ev(`(() => { const e = document.getElementById('menuOnline'), r = e.getBoundingClientRect(), n = document.getElementById('menuNews').getBoundingClientRect(); const over = [...document.querySelectorAll('#s-menu button, #s-menu h1')].filter(b => { const q = b.getBoundingClientRect(); return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map(b => b.id || b.textContent.trim().slice(0, 20)); return { shown: !e.classList.contains('hidden'), text: e.textContent, inside: r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0, over, cut: e.scrollWidth > e.clientWidth + 1 || [...e.querySelectorAll('b, small, i')].some(x => { const q = x.getBoundingClientRect(); return q.left < r.left || q.right > r.right || q.top < r.top || q.bottom > r.bottom || x.scrollWidth > x.clientWidth + 1; }) }; })()`);
check(sb.shown && sb.text.includes(online.toLocaleString('en')) && sb.text.includes(driving.toLocaleString('en')), 'scoreboard: shows both numbers ' + sb.text);
check(sb.inside && !sb.over.length && !sb.cut, 'scoreboard: on screen, over nothing, nothing cut ' + JSON.stringify(sb.over));
}
await shot(PHONE ? 'phone-online' : `online-${W}x${H}`);
await ev(`document.querySelector('#menuNews [data-k="1"]').click(); document.getElementById('menuNews').click(); 1`); await sleep(300);
check(await ev(`document.getElementById('menuOnline').classList.contains('hidden')`), 'scoreboard: gone on other screens');
console.log('errors', JSON.stringify(errs.slice(0, 3))); console.log(fails ? `${fails} FAILED` : 'all passed');
ws.close(); chrome.kill(); process.exit(fails ? 1 : 0);
