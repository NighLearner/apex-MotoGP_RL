// Installing the game as an app (src/install.js, public/manifest.webmanifest), in hidden Chrome:
//   Chrome's own install rules find nothing wrong, and the app file has the name, icons, full screen and landscape
//   the Install button shows only once the browser says it can install (a made-up install event stands in for Chrome's,
//   which hidden Chrome never sends), and pressing it opens the browser's box and counts the answer
//   an iPhone in Safari gets the Share steps; inside Instagram's own browser there is no button
//   no service worker is registered (the installed app always loads the game from the site)
//   node tools/checks/install-check.mjs [folder for pictures]        needs the dev server on port 5391 (or BASE=...)
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
const PORT = 9672, PROF = '/tmp/browser-gp-install-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
rmSync(PROF, { recursive: true, force: true }); if (OUT) mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Fetch.requestPaused') paused(m.params); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 60)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } console.log('state', await ev('window.__apx && __apx.state'), 'errors', errs.slice(0, 5)); throw new Error('timed out waiting for ' + what); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const shot = async name => { if (!OUT) return; await sleep(800); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const shown = () => ev(`!document.getElementById('menuInstall').classList.contains('hidden') && !!document.getElementById('menuInstall').offsetParent`);
// a stand-in for Chrome's install event: its prompt() notes that it was called, its answer is 'accepted'
const FAKE = `(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = () => { window.__asked = (window.__asked || 0) + 1; return Promise.resolve(); }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); dispatchEvent(e); return e.defaultPrevented; })()`;
// the play counts the page sends: hidden Chrome answers /t and /hb itself (the dev server has no counts) and keeps the events
const got = [];
const paused = async p => { try { const j = JSON.parse(Buffer.from(p.request.postData || (p.request.postDataEntries || []).map(e => Buffer.from(e.bytes || '', 'base64').toString()).join('') || '{}').toString()); got.push(j, ...(j.ev || [])); } catch { /* not ours */ } await cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 204, responseHeaders: [] }); };
const sent = () => got.filter(x => x.type === 'app').map(x => x.why);
// A recent visible tab skips check-in. Page exit always sends queued events.
const flushed = async want => { await ev(`window.dispatchEvent(new PageTransitionEvent('pagehide')); 1`); for (let i = 0; i < 25 && JSON.stringify(sent()) !== JSON.stringify(want); i++) await sleep(200); return sent(); };
const open = async (q, ua) => {
  if (ua) await cmd('Emulation.setUserAgentOverride', ua);
  await cmd('Page.navigate', { url: BASE + q });
  await until(`window.__apx && __apx.state === 'title'`, 180, 'the game to load');
  await ev(`document.getElementById('titleGo').click(); 1`); await until(`__apx.state === 'menu'`, 10, 'the menu');
};
// Chrome's own install event is held back from the game (and counted), so each part below decides when the game hears one
// display-mode as the page reads it: window.__dm (or sessionStorage 'dm' from the page's first moment) stands in for Chrome's
// answer, since hidden Chrome cannot go full screen or run as an installed app
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `window.__dm = sessionStorage.getItem('dm') || ''; const mm = matchMedia.bind(window); window.matchMedia = q => { const m = /display-mode:\\s*([a-z-]+)/g, has = [...q.matchAll(m)].map(x => x[1]); return has.length ? { matches: has.includes(window.__dm), media: q, addEventListener() {}, removeEventListener() {} } : mm(q); };` });
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `window.__real = 0; addEventListener('beforeinstallprompt', e => { if (!Object.hasOwn(e, 'prompt')) { window.__real++; e.stopImmediatePropagation(); } }, true);` });
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Fetch.enable', { patterns: [{ urlPattern: '*/t' }, { urlPattern: '*/hb' }] }); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });

// computer, Chrome
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
await open('?mute&stats&notutor&circuit=monza');
const man = await cmd('Page.getAppManifest');
const m = (() => { try { return JSON.parse(man.result.data); } catch { return null; } })();
check('the page names its app file, and the file reads without errors', !!m && /manifest\.webmanifest$/.test(man.result.url) && !(man.result.errors || []).length, [man.result.url, man.result.errors]);
check('the app file: name, start, full screen, landscape, dark colours', !!m && m.name === 'Browser GP' && m.start_url === '/' && m.display === 'fullscreen' && m.orientation === 'landscape' && m.background_color === '#0a0b12', m);
const sizes = m ? m.icons.map(i => i.sizes) : [];
check('icons of 192 and 512 pixels, and the files are there', sizes.includes('192x192') && sizes.includes('512x512') && (await Promise.all(m.icons.map(i => fetch(new URL(i.src, BASE)).then(r => r.ok && /image\/png/.test(r.headers.get('content-type')))))).every(Boolean), sizes);
const inst = await cmd('Page.getInstallabilityErrors');
check('Chrome\'s own install rules: nothing missing', !!inst.result && inst.result.installabilityErrors.length === 0, inst.result);
check('no service worker: the app always loads the game from the site', await ev(`navigator.serviceWorker.getRegistrations().then(r => r.length)`) === 0, 0);
for (let i = 0; i < 25 && !(await ev(`window.__real`)); i++) await sleep(200);
console.log('note Chrome itself ' + ((await ev(`window.__real`)) > 0 ? 'sent' : 'did not send (yet)') + ' its install event');
check('before Chrome says it can install: no Install button', await shown() === false, 0);
check('the made-up install event is taken by the game (it holds the browser\'s own bar back)', await ev(FAKE) === true, 0);
await sleep(200);
check('then the Install button shows in the top bar', await shown(), 0);
await ev(`document.getElementById('menuInstall').focus(); 1`);
check('with the keyboard on it, the description says what it does', /home screen or dock/.test(await ev(`document.getElementById('menuHelp').textContent`) || ''), 0);
await shot('computer-menu-install');
await ev(`document.getElementById('menuInstall').click(); 1`); await sleep(400);
check('pressing it opens the browser\'s box once', await ev(`window.__asked`) === 1, await ev(`window.__asked`));
check('after the box: the button goes (that install event is used up)', await shown() === false, 0);
{ const s = await flushed(['tap', 'yes']); check('counted: Install pressed, and the answer yes (they go with the next check-in)', JSON.stringify(s) === JSON.stringify(['tap', 'yes']), [s, got.map(x => x.type || Object.keys(x).join('+')), await ev('document.hidden')]); }
got.length = 0;

// phone, Android Chrome
const W = 844, H = 390;
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true, screenWidth: W, screenHeight: H, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await open('?phone&mute&nostats&notutor&circuit=monza', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', platform: 'Linux armv81' });
await ev(FAKE); await sleep(200);
check('Android: the Install button shows in the top bar', await shown(), 0);
const r = await ev(`(() => { const b = document.getElementById('menuInstall').getBoundingClientRect(), k = visualViewport.scale; return [Math.round(b.width * k), Math.round(b.height * k)]; })()`);
check('Android: big enough for a finger (40 px or more each way on the glass)', !!r && Math.min(...r) >= 40, r);
const over = await ev(`(() => { const a = document.getElementById('menuWho').getBoundingClientRect(), b = document.querySelector('#s-menu .mark').getBoundingClientRect(); return a.left < b.right && a.bottom > b.top; })()`);
check('Android: the longer top bar does not run into the Browser GP title', over === false, over);
await shot('phone-android-menu-install');
// the game's first tap puts a phone tab in full screen, which then also reads as display-mode fullscreen (hidden Chrome
// cannot really go full screen, so it is told to answer that way): still a tab, not the app
await ev(`window.__dm = 'fullscreen'; 1`);
check('Android: the page now reads as full screen (as after the first tap)', await ev(`matchMedia('(display-mode: fullscreen)').matches`), 0);
await ev(FAKE); await sleep(200);
check('Android, full screen: the Install button still shows', await shown(), 0);
await ev(`window.__asked = 0; document.getElementById('menuInstall').click(); 1`); await sleep(400);
check('Android, full screen: pressing it still opens the browser\'s box', await ev(`window.__asked`) === 1, await ev(`window.__asked`));

// opened from the home screen: the page loads as the app (full screen from the start)
await ev(`sessionStorage.setItem('dm', 'fullscreen'); 1`); got.length = 0;
await open('?phone&mute&stats&notutor&circuit=monza');
await ev(FAKE); await sleep(200);
check('opened as the app: no Install button', await shown() === false, 0);
{ const s = await flushed(['open_android']); check('opened as the app: counted once as an Android app open', JSON.stringify(s) === JSON.stringify(['open_android']), s); }
got.length = 0;
await open('?phone&mute&stats&notutor&circuit=monza');
{ const s = await flushed(['x']); check('opened as the app again: not counted a second time', s.length === 0, s); }
await ev(`sessionStorage.removeItem('dm'); 1`);

// iPhone, Safari
await open('?phone&mute&stats&notutor&circuit=monza', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', platform: 'iPhone' });
check('iPhone Safari: the Install button shows without any browser event', await shown(), 0);
await ev(`document.getElementById('menuInstall').click(); 1`); await sleep(300);
check('iPhone Safari: pressing it shows the Share steps', await ev(`!document.getElementById('installCard').classList.contains('hidden')`), 0);
await shot('phone-iphone-steps');
await ev(`document.getElementById('installOk').click(); 1`); await sleep(200);
{ const s = await flushed(['tap', 'steps']); check('iPhone: counted as Install pressed and the steps shown', JSON.stringify(s) === JSON.stringify(['tap', 'steps']), s); }
check('Got it closes the steps, and the menu is still there', await ev(`document.getElementById('installCard').classList.contains('hidden') && __apx.state === 'menu'`), 0);

// iPhone, inside Instagram's own browser: it cannot add to the Home Screen
await open('?phone&mute&nostats&notutor&circuit=monza', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22C152 Instagram 361.0.0.35.82 (iPhone15,3; iOS 18_2; en_US)', platform: 'iPhone' });
check('inside Instagram: no Install button', await shown() === false, 0);

check('no errors in the page', errs.length === 0, errs);
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
