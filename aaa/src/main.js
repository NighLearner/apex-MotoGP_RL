import { todayPage } from './today.js';
import { trackMap } from './trackmap.js';
import { EIGHT, TRIAL, CAR_FILE, awdXml } from './phys.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HARBOR, buildTrack, fitRunoff, gridSlot, locate, planSides, gravelTraps } from './track.js';
import { CAR } from './car.js';
import { buildWorld, WORLD_FILES, fetchFull, sharpen } from './world.js';
import { makeSectors, fmtSector } from './sectors.js';
import { loadCar, carRenderer } from './carview.js';
import { paintCar, PAINT_ZONES } from './paint.js';
import { loadTorcs } from './torcsCar.js';
import { makeCameras, driveCams, CAM_NAMES } from './cameras.js';
import { makeMirrors } from './mirrors.js';
import { FinishPass } from './finish.js';
import { levelOf } from './level.js';
import { makeGhost, topLaps, addLap, bestLap, fmtLap, settings, MIN_LAP } from './laps.js';
import { raceLine, makeLineView } from './raceline.js';
import * as audio from './audio.js';
import { makeStudio } from './studio.js';
import { makePodium, preloadPodium, figureFiles } from './podium.js';
import { makeLineup, preloadLineup } from './lineup.js';
import { makeGlobe } from './globe.js';
import { makeRivals, raceDistance } from './rivals.js';
import { collideCars, makeStandIn } from './contact.js';
import { account } from './account.js';
import { record } from './record.js';
import { makeTow } from './tow.js';
import { FEATURED, GROUPS, groupOf, outline, trackPic, placeName, boardHtml, boardSub, nextLine, fitText } from './boardview.js';
import { daily, dailyCard } from './daily.js';
import { stat, presence, device, onlineNow, onTrackChanged } from './stats.js';
import { pollShow, pollHide, pollRaceDone } from './poll.js';
import { openDonate, canDonate, donateSeen, coffeeShow, coffeeHide } from './donate.js';
if (canDonate()) busySupport(() => openDonate('full'));
import { liveScreen, drawScreen } from './buildings.js';
import { makeLanding } from './landing.js';
import { busy as serverFull, onBusy, busyQuiet, ask as askServer, roomsOff, outdated, reloadFirst, busySupport } from './busy.js';
import { QUICK, CHAT_GAP, CARS_MAX, cleanChat, cleanPaint, cleanPaints, readPaint, QM_WAIT, QM_SIZE, matchTrack } from '../server/open.mjs';
import { loadPro } from './pro.js';
import { makeRec } from './rec.js';
import { makeTouch } from './touch.js';
import { makeControls } from './controls.js';
import { ACTIONS, keysOf, setKey, resetKeys, isDefault, inside, label, caps, keyText, readLayout, kept, keptWhy } from './keymap.js';
import { makeTape, packToFit, unpackTape, poseAt, smoothTape, shapeOf, trueCar, HZ as TAPE_HZ } from './replay.js';
import { planShots, shotAt } from './director.js';
import { sightMap } from './sight.js';
import { makeClip, clipSize, drawMark, saveFile, saved as savedFiles, CLIP_MAX, CLIP_FPS } from './clip.js';
import { makeTicker } from './ticker.js';
import { NEWS, newSince } from './news.js';
import { installWay, installNow, onInstallChange } from './install.js';
import { makeStoryRoom, CHAPTERS, CAST, goalText, placeText, levelFor, startFor, easier as storyEasier, judge, save as storySave } from './story.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const Q = new URLSearchParams(location.search), wait = ms => new Promise(r => setTimeout(r, ms)), LOOK2 = Q.has('look2');
// a shared replay link (/?replay=abcdefghij) opens that race alone: no trailer, no title, no garage; the rest of the game loads when asked for
const RP_CODE = (c => /^[a-z0-9]{10}$/.test(c) ? c : '')((Q.get('replay') || '').toLowerCase());
// A phone or a tablet plays by touch (touch.js), held sideways. ?phone gives a computer the same, for trying it;
// ?nophone gives a phone the old screen that says the game is made for a laptop. The page is laid out 1040 wide
// whatever the phone's own width, and the browser scales it to fit: every screen is then fitted to one size (about
// 1040 by 440 to 480 on a phone).
const PHONE = !Q.has('nophone') && (Q.has('phone') || device !== 'desktop');
if (PHONE) { const f = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function () { f.call(this, { preventScroll: true }); }; } // a screen that scrolls is not moved by the button the game marks
if (PHONE) {
  // An iPhone zooms the page on a pinch or a quick double tap whatever the page's settings say, and two thumbs on the
  // buttons are a pinch to it. So: its own pinch events are refused, a second finger never moves the page, and while
  // driving (where nothing needs a click) no touch is left for the browser to act on. Menus keep their taps and scrolling.
  const racing = () => state === 'drive' || state === 'grid' || state === 'intro' || state === 'lineup' || state === 'podium';
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || racing()) e.preventDefault(); }, { passive: false });
  for (const t of ['touchstart', 'touchend']) document.addEventListener(t, e => { if (racing() && !e.target.closest('input')) e.preventDefault(); }, { passive: false });
  document.addEventListener('dblclick', e => e.preventDefault());
}
if (TRIAL) { const t = document.createElement('div'); t.id = 'trialTag'; t.textContent = EIGHT ? '8-speed trial · RWD · Local laps only' : 'Trial car: friend\'s physics · laps stay off the leaderboards'; document.body.append(t); }
if (PHONE) { document.documentElement.classList.add('phone'); document.querySelector('meta[name=viewport]').content = 'width=1040, user-scalable=no, viewport-fit=cover'; }
// The player's own paint for each car they have painted: one short string per team (server/open.mjs), kept in this
// browser and with the handle. A car with no entry is never touched. wear() puts a car in the player's paint for it,
// bare() puts it back in its own: the cars kept in carViews are also the AI drivers' cars, so only the player's own car
// and the car on show in Team Select may wear paint.
const paints = new Map((cleanPaints(settings.get('paint', '')) || '').split(';').filter(Boolean).map(p => p.split('=')));
let draftPaint = null;
const paintOf = id => draftPaint?.has(id) ? draftPaint.get(id) : paints.get(id) || '', paintsText = () => [...paints].map(e => e.join('=')).join(';');
const wear = (v, id) => { const p = readPaint(paintOf(id)); if (p || v.painted) paintCar(v.body, id, p); v.painted = p ? id : null; };
const bare = v => { if (v && v.painted) { paintCar(v.body, v.painted, null); v.painted = null; } };

// ── renderer and picture finishing ──
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true; // the team select screen draws a car in from tail to nose (studio.js)
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.78; carRenderer(renderer);
const camera = new THREE.PerspectiveCamera(55, 1, 0.15, 9000);
// Picture sharpness steps: the game moves down a step by itself when the screen's refresh rate cannot be held.
const LEVELS = Q.has('pr') ? [+Q.get('pr')] : (PHONE ? [1.5, 1.25, 1.0, 0.8, 0.65] : [1.5, 1.3, 1.15, 1.0, 0.85]).filter(p => p <= devicePixelRatio + 0.01);
if (!LEVELS.length) LEVELS.push(devicePixelRatio);
// Graphics steps: first the sharpness steps above, then, once the sharpness is at its lowest, steps that give up looks
// for speed: edge smoothing (aa = samples), the shadow picture's size (0 = no shadows), trees casting shadows, how far
// out things are drawn (far, metres: the haze covers about nine tenths of the picture at 3,500), and a smaller drawing size.
// Half of all players' frame-rate reports were under 30 a second (10-11 Dec 2026), and on a 1x screen there were only two
// sharpness steps to fall back on. Settings > Graphics: Auto takes every step, High only the sharpness ones, Low starts at the last.
const LOW = Math.min(...LEVELS), FULL_LOOK = { aa: 4, shadow: 4096, treeShadow: true, far: 9000, plainFar: 0 };
const STEPS = Q.has('pr') ? LEVELS.map(pr => ({ pr, ...FULL_LOOK })) : [
  ...LEVELS.map(pr => ({ pr, ...FULL_LOOK })),
  { pr: LOW, aa: 0, shadow: 4096, treeShadow: true, far: 9000, plainFar: 0 },
  { pr: LOW, aa: 0, shadow: 2048, treeShadow: false, far: 9000, plainFar: 0 },
  { pr: LOW, aa: 0, shadow: 0, treeShadow: false, far: 3500, plainFar: 0 },
  { pr: LOW, aa: 0, shadow: 0, treeShadow: false, far: 3500, plainFar: 60 },
  { pr: Math.min(LOW, 0.75), aa: 0, shadow: 0, treeShadow: false, far: 3500, plainFar: 40 },
  { pr: Math.min(LOW, 0.62), aa: 0, shadow: 0, treeShadow: false, far: 3500, plainFar: 25 }];
const GFX = { auto: 'Auto', high: 'High', low: 'Low' };
let gfx = GFX[settings.get('gfx', 'auto')] ? settings.get('gfx', 'auto') : 'auto';
const topStep = () => gfx === 'high' ? LEVELS.length - 1 : STEPS.length - 1; // the lowest step this setting allows
let level = gfx === 'low' ? STEPS.length - 1 : 0, PR = STEPS[level].pr;
// The picture is drawn into a wide-range target and brought down to the screen's range at the end. A graphics chip that
// cannot draw into one (some phones) gets a plain target: a flatter picture, but a picture. ?plain forces it, ?aa=0 or 2 sets the edge smoothing.
const WIDE = !Q.has('plain') && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: WIDE ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: Q.has('aa') ? +Q.get('aa') : 4 }));
const scenePass = new RenderPass(new THREE.Scene(), camera); composer.addPass(scenePass);
const lens = new FinishPass({ glow: 0.11, threshold: 1.25 }); // glow and speed blur
// The newer look's light (?look2): a clear sky with a high sun (Poly Haven pizzo_pernice_puresky, CC0, the 1K file: a clear
// sky has no detail to lose), drawn by the game itself so the side towards the sun stays blue (world.js). sky = how bright
// it is shown, top = the ceiling its brightness is eased towards, rich = extra colour, env = how much it lights the ground,
// haze = how much thicker the haze is than today's. &light=old keeps today's sky; each number can be tried from the address.
const LIGHTS = { clear: { skyFile: 'sky_clear_1k.hdr', sky: 4.5, top: 1.0, rich: 1.3, env: 0.5, haze: 1.3, fog: 0xdfe6ee, sun: 1 } };
const LIGHT = LOOK2 ? LIGHTS[Q.get('light') || 'clear'] || null : null;
if (LIGHT) for (const k of ['haze', 'sky', 'env', 'sun', 'top', 'rich']) if (Q.has(k)) LIGHT[k] = +Q.get(k);
composer.addPass(lens); composer.addPass(new OutputPass());
function resize() {
  const w = innerWidth, h = innerHeight; PR = STEPS[level].pr;
  renderer.setPixelRatio(PR); renderer.setSize(w, h, false); composer.setPixelRatio(PR); composer.setSize(w, h);
  // Edge smoothing stays at full strength (4x) where the scene is drawn; the later steps only copy pictures and do not need it.
  const post = composer.renderTarget1; if (post.samples !== 0) { post.samples = 0; post.dispose(); }
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
// Puts the step's looks in force: on the picture targets, the sun and the circuit's trees (called again for each new circuit).
function applyStep() {
  const st = STEPS[level], rt = composer.renderTarget2; // the scene is drawn into this one (resize: the other has no edge smoothing)
  if (rt.samples !== st.aa) { rt.samples = st.aa; rt.dispose(); }
  camera.far = st.far; resize();
  const sun = S && S.world.sun; if (!sun) return;
  const sh = gfx === 'low' ? st.shadow : st.shadow || 1024; // auto never switches the shadow off (see perf); Low has none
  sun.castShadow = sh > 0; // switching the sun's shadow off (not the renderer's) makes three.js rebuild the shaders it touches
  if (sh && sun.shadow.mapSize.x !== sh) { sun.shadow.mapSize.set(sh, sh); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  S.world.scene.traverse(o => { if (o.name === 'trees') o.castShadow = st.treeShadow; });
}
const cams = makeCameras(camera, lens);

// the size in bytes of every file the game downloads (written by vite.config.js)
let SIZES = null; const sizes = () => SIZES || (SIZES = fetch('/sizes.json').then(r => r.json()).catch(() => ({})));

// ── loading screen: real progress of the files, then the graphics card is given everything before the picture is shown ──
const TIPS = [
  'The driving line turns red where you are too fast for the corner ahead. Brake until it is green again.',
  () => `Press ${keyText('camera')} to change camera. There are eight, from the cockpit to the far chase view.`,
  'A lap counts only if at least one wheel stays on the track all the way round.',
  'Brake in a straight line, then turn. Braking and turning together makes the car slide.',
  'Press P and the car drives itself. Press P again to take over.',
  'On grass the tyres have about a third of their grip. Ease off and steer back gently.',
  () => `Press ${keyText('reset')} to put the car back on the track. That lap will not count.`
];
const loader = (() => {
  const LM = THREE.DefaultLoadingManager, waiting = [], box = $('s-boot'), shot = $('bootShot'), snd = $('bootSound'); let filmOver = false, files = false, shown = 0, tip = Math.floor(Math.random() * TIPS.length);
  // the number only ever goes up: files join the queue while others are still loading, which used to pull it back
  const set = (p, msg) => {
    shown = Math.max(shown, p); $('bootBar').style.width = shown + '%'; $('bootPct').textContent = Math.round(shown) + '%';
    if (msg) $('bootMsg').textContent = msg;
  };
  const what = url => /\.hdr/.test(url) ? 'the sky' : /\/cars\/|car\.glb|blob:/.test(url) ? 'the car' : /circuits/.test(url) ? 'the circuit map' : 'textures';
  LM.onStart = () => { files = true; };
  // After the download, three.js unpacks the files one by one: that is the stretch from 72 to 86.
  let base = 5, span = 80;
  LM.onProgress = (url, n, total) => set(base + span * n / total, (base > 5 ? 'Unpacking ' : 'Loading ') + what(url));
  LM.onLoad = () => { files = false; waiting.splice(0).forEach(r => r()); };
  // The picture behind the loading screen: a film at /media/boot.mp4 if there is one (with /media/boot.jpg shown until
  // it starts), else a still at /media/boot.jpg, else the red streaks. Put the file in public/media and it is used;
  // nothing else to change. The film is for the first loading screen only: it plays without sound until the player
  // asks for it, and plays on behind the title screen until the player goes in (hold, end).
  // The film is not asked about first (each question was a request to the server): it is given to the player, and if
  // it cannot be played the still stands in.
  shot.addEventListener('error', () => { if (filmOver) return; box.classList.remove('shot'); snd.classList.add('hidden'); box.classList.add('still'); box.style.backgroundImage = 'url(/media/boot.jpg)'; }, { once: true });
  if (!Q.has('still') && !RP_CODE) { shot.poster = '/media/boot.jpg'; shot.src = '/media/boot.mp4'; box.classList.add('shot'); snd.classList.remove('hidden'); if (box.classList.contains('on')) shot.play().catch(() => {}); } // with the still landing page (landing.js) there is no film to download
  // while the trailer has not started, or has stopped to wait for more of itself: say so, beside the sound button
  const filmWait = $('bootWait'), waitOn = on => filmWait.classList.toggle('hidden', !on || filmOver || !box.classList.contains('shot'));
  waitOn(true); shot.addEventListener('waiting', () => waitOn(true)); shot.addEventListener('playing', () => waitOn(false)); shot.addEventListener('error', () => waitOn(false));
  const sound = on => { shot.muted = !on; snd.textContent = on ? 'Turn sound off' : 'Turn sound on'; };
  snd.onclick = () => { sound(shot.muted); shot.play().catch(() => { sound(false); shot.play().catch(() => {}); }); snd.blur(); }; // a browser that will not play it with sound: without, rather than stopped
  // Downloads the given files, moving the bar by the bytes that have really arrived out of the real total
  // (/sizes.json), and hands each file to three.js's loaders so that nothing is downloaded twice.
  async function download(urls) {
    const size = await sizes(); // with no list the bar moves by files, as before
    // The sky and the cars have a gzipped copy beside them (vite.config.js), a third smaller: taken where the browser can unpack it.
    const from = u => typeof DecompressionStream === 'function' && size[u + '.packed'] ? u + '.packed' : u;
    const total = urls.reduce((a, u) => a + (size[from(u)] || 0), 0); if (!total) return;
    let got = 0; const MB = n => (n / 1048576).toFixed(0); THREE.Cache.enabled = true;
    await Promise.all(urls.map(async url => {
      try {
        const src = from(url), r = await fetch(src); if (!r.ok || !r.body) return;
        const rd = r.body.getReader(), parts = [];
        for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; set(3 + 69 * Math.min(1, got / total), `Downloading · ${MB(got)} of ${MB(total)} MB`); }
        const blob = new Blob(parts, { type: r.headers.get('content-type') || '' });
        if (/\.(jpe?g|png|webp)$/.test(url)) { const img = new Image(); await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = URL.createObjectURL(blob); }); THREE.Cache.add('image:' + url, img); } // not img.decode(): that waits for ever while the tab is in the background
        else THREE.Cache.add('file:' + url, await (src === url ? blob : new Response(blob.stream().pipeThrough(new DecompressionStream('gzip')))).arrayBuffer());
      } catch { /* three.js will fetch this one itself */ }
    }));
    base = 72; span = 14;
  }
  return {
    download,
    // the downloaded copies have been handed over: let go of them
    release() { THREE.Cache.clear(); THREE.Cache.enabled = false; base = 5; span = 80; },
    stage(p, msg) { set(p, msg); },
    // big = the large name on the screen, sub = the line under it
    open(big, sub = '') {
      shown = 0; $('bootBar').style.transition = 'none'; set(2, 'Starting'); void $('bootBar').offsetWidth; $('bootBar').style.transition = '';
      $('bootBig').textContent = big; $('bootTitle').textContent = sub; { const t = TIPS[tip++ % TIPS.length]; $('bootTip').textContent = typeof t === 'function' ? t() : t; }
      box.classList.add('on'); if (box.classList.contains('shot')) shot.play().catch(() => {});
    },
    close() { box.classList.remove('on'); shot.pause(); },
    // the first load is over: the film plays on behind the title screen
    hold() { if (box.classList.contains('shot')) box.classList.add('held'); else { filmOver = true; this.close(); } },
    // the player has gone in: the film is over, and later loading screens are plain
    end() { if (filmOver) return; filmOver = true; box.classList.remove('on', 'shot', 'held'); snd.classList.add('hidden'); $('bootWait').classList.add('hidden'); shot.pause(); shot.removeAttribute('src'); shot.load(); },
    // wait for every file, hand the textures and programs to the graphics card, and draw once, so nothing pops in later
    async settle() {
      if (files) await new Promise(r => waiting.push(r));
      set(88, 'Preparing graphics'); await wait(30);
      const scene = S.world.scene, seen = new Set();
      scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const k in m) { const t = m[k]; if (t && t.isTexture && !seen.has(t) && t.image) { seen.add(t); renderer.initTexture(t); } } });
      set(94, 'Preparing graphics'); await renderer.compileAsync(scene, camera);
      view.update(S.car, S.T, 0); cams.orbit(S.car, 0, 0); S.world.follow(S.car.x, S.car.y, S.car.z);
      // once with nothing left out of the sun's shadow, so every shadow program is built now and not the first time a
      // car or tree comes into the shadow's reach during the race (seen: one built at lights out)
      const all = []; scene.traverse(o => { if (o.isMesh && o.castShadow && o.frustumCulled) { o.frustumCulled = false; all.push(o); } });
      if (S.world.sun) S.world.sun.shadow.needsUpdate = true; composer.render(0);
      // and each car's lighter versions (carlod.js) drawn once, so their meshes are on the graphics card before the first
      // car goes far away mid-race
      const cars = []; scene.traverse(o => { if (o.isMesh && o.frustumCulled && /^lod-/.test(o.name)) { o.frustumCulled = false; cars.push(o); } });
      for (const L of [1, 2]) { globalThis.__lodForce = L; composer.render(0); } delete globalThis.__lodForce;
      for (const o of all.concat(cars)) o.frustumCulled = true;
      if (S.world.sun) S.world.sun.shadow.needsUpdate = true; composer.render(0);
      set(100, 'Ready'); await wait(120);
    }
  };
})();

// ── circuits ──
const RUNOFF = { monaco: 1.8 }; // metres between the road and the barrier where it is not the usual 11: Monaco's walls are at the kerb
const circuits = [{ id: 'harbor', name: 'Harbor Ring', fullName: 'Harbor Ring test circuit', country: 'Browser GP test circuit', def: HARBOR }];
const ticker = makeTicker($('ticker'), $('tickerRow'), { nameOf: id => { const c = circuitOf(id); return c ? c.name || c.id : id; }, lap: t => fmtLap(t) });
let circuitList = null; // asked for once: a replay link asks for it before the rest of the start-up
function loadCircuitList() { return circuitList || (circuitList = loadCircuitList1()); }
async function loadCircuitList1() {
  try {
    const list = await (await fetch('/circuits/index.json')).json();
    const all = (list.circuits || list).map(c => typeof c === 'string' ? { id: c } : c);
    // every circuit that has been built: the best-known first (FEATURED), then the rest in the index's order
    const pickOf = [...FEATURED.map(id => all.find(c => c.id === id)).filter(Boolean), ...all.filter(c => !FEATURED.includes(c.id))];
    everyCircuit = all; circuits.unshift(...pickOf); for (const c of circuits) if (RUNOFF[c.id]) c.runoff = RUNOFF[c.id];
  } catch { /* no real circuits installed yet: the test circuit is still there */ }
}
async function circuitDef(c) {
  if (!c.def) { const d = await (await fetch('/circuits/' + c.id + '.json')).json(); Object.assign(c, d, { def: { name: d.name, width: d.width || 12, pts: d.pts } }); }
  return c.def;
}

// ── a session: one circuit built, with the car on its grid ──
let S = null, view = null, ghostView = null, busy = false;
// The full-size pictures, once they have arrived, go in when nothing on screen is moving: a new circuit, the grid, a menu.
let fullHere = false;
function sharpNow() { if (fullHere) { fullHere = false; sharpen(S && S.world.scene); } }
const SEC_STORE = { get: k => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) }; // sector bests, kept in the browser (src/sectors.js)
// the player's car file: rear-wheel drive as it comes, or all-wheel drive when the Drive setting asks for it
let carText = null;
async function carXml() { carText = carText || await (await fetch(CAR_FILE)).text(); return opts.awd ? awdXml(carText) : carText; }
// a new Drive setting rebuilds the player's car on the spot (never in the middle of a race: the row is shut there)
async function reloadCar() {
  if (!S || busy) return; busy = true;
  try { const tc = await loadTorcs(S.T, CAR.runoff, await carXml()); S.tc = tc; S.car = tc.car; if (S.everyone) S.everyone[0] = tc; applySens(); applyDrive(); applyStep(); toGrid(); } finally { busy = false; }
}
// The drive choice: every player who has not chosen yet is asked once, over the main menu, which car they want.
// Settings > Assists > Drive changes it later.
$('driveAsk').onclick = e => { const b = e.target.closest('[data-awd]'); if (b) pickDrive(+b.dataset.awd); };
const driveAsk = () => !$('driveAsk').classList.contains('hidden');
function askDrive() {
  if (EIGHT || settings.get('awd', null) !== null || driveAsk() || mp || Q.has('notutor')) return; // ?notutor: the tools' address, never a player's
  $('driveAsk').classList.remove('hidden'); $('driveAsk').querySelector('[data-awd="1"]').focus(); // all-wheel drive is the one picked unless the player moves
}
function pickDrive(v) { opts.awd = v; settings.set('awd', v); $('driveAsk').classList.add('hidden'); if (v) reloadCar(); stat('drive_pick', { awd: v, n: v }); /* n: which one, counted on the admin page */ const b = $('s-menu').querySelector('button:not(.hidden)'); if (b) b.focus(); }
function askKey(code) {
  const bs = [...$('driveAsk').querySelectorAll('button')], i = bs.indexOf(document.activeElement);
  if (/Arrow(Left|Right|Up|Down)/.test(code)) bs[i === 0 ? 1 : 0].focus();
  else if (code === 'Enter' || code === 'Space') pickDrive(i === 1 ? 1 : 0);
}
async function openSession(c) {
  sharpNow();
  const def = await circuitDef(c), T = fitRunoff(buildTrack(def), c.runoff || CAR.runoff); T.id = c.id;
  const line = raceLine(T); if (LOOK2) { planSides(T, line, !Q.has('oldgrip')); T.side.light = LIGHT; T.side.full = true; } else if (!Q.has('nogravel')) gravelTraps(T, line); // gravel traps outside the corners on every circuit (the plan's paved run-offs become gravel too); the rest of the newer look stays behind ?look2 // a trial of a newer look for the road and what lies beside it: ?look2 (and &oldgrip to keep every surface beside the road gripping as grass)
  const [world, tc] = await Promise.all([buildWorld(renderer, T, line), loadTorcs(T, CAR.runoff, await carXml())]);
  cams.ground = world.groundAt; // the chase cameras never go under the land beside the road
  if (S) { dropRivals(); S.world.scene.remove(view.root, ghostView.root); S.world.dispose(); }
  const lineView = makeLineView(T, line);
  world.scene.add(view.root, ghostView.root, lineView.mesh); scenePass.scene = world.scene;
  S = { c, T, world, tc, car: tc.car, line, lineView, ghost: makeGhost(c.id), sectors: makeSectors({ length: T.len, circuit: c.id, store: SEC_STORE }), map: mapPath(T, 200, 160, 12) }; applySens(); applyDrive(); applyStep();
  c.lengthKm = c.lengthKm || T.len / 1000;
  toGrid(); $('miniPath').setAttribute('d', S.map.d); $('miniEdge').setAttribute('d', S.map.d); setMap();
}
// The track map, bottom left. The official game has two kinds: the mini-map (the road close round your car; it turns
// so that ahead is up, or stays north-up with turning off) and the full track map. N changes it while driving.
const MAPS = { mini: 'Mini-map', fixed: 'Mini-map, not turning', full: 'Full track', off: 'Off' }, MAP_PX = 0.42; // the mini-map draws one metre as this many map units
let mapKind = MAPS[settings.get('map', 'mini')] ? settings.get('map', 'mini') : 'mini', mapZoom = 1;
function setMap() {
  const T = S.T, zoom = mapKind === 'mini' || mapKind === 'fixed', box = $('mini');
  mapZoom = zoom ? MAP_PX / S.map.k : 1; box.classList.toggle('zoom', zoom); box.classList.toggle('off', mapKind === 'off'); box.style.setProperty('--z', mapZoom);
  if (!zoom) $('miniWorld').removeAttribute('transform');
  // start/finish mark: a short chequered bar across the track
  const p = S.map.at(T.x[0], T.z[0]), q = S.map.at(T.x[0] + T.nx[0] * 50, T.z[0] + T.nz[0] * 50), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, half = zoom ? 5.5 / mapZoom : 7, ux = (q[0] - p[0]) / l * half, uz = (q[1] - p[1]) / l * half;
  for (const id of ['miniStartA', 'miniStartB']) { const e = $(id); e.setAttribute('x1', p[0] - ux); e.setAttribute('y1', p[1] - uz); e.setAttribute('x2', p[0] + ux); e.setAttribute('y2', p[1] + uz); }
}
// The dash, bottom middle: Classic (a bar of revs over speed, gear and rpm) or Round (style.css, end), chosen in Settings.
const DASH = { classic: 'Classic', round: 'Round' };
let dashKind = settings.get('dash', 'round') === 'classic' ? 'classic' : 'round';
const setDash = () => document.documentElement.classList.toggle('rdash', dashKind === 'round');
function nextDash() { dashKind = next(Object.keys(DASH), dashKind); settings.set('dash', dashKind); setDash(); }
// Round is drawn in 540 × 224 units. The glass continues past the 90-unit instruments.
// Keeping the glass separate from the moving arcs lets the browser cache its soft edges.
const RD = { sweep: 270, rim: .91, pedal: 109 };
function drawRoundDash() {
  const hull = 'M166 32H204Q207 32 209 34L218 43Q220 45 223 45H322Q325 45 327 43L336 34Q338 32 341 32H374A108 108 0 0 1 547 156Q517 216 435 207L423 220Q421 222 418 222H324Q321 222 319 220L308 209H233L222 220Q220 222 217 222H121Q118 222 116 220L103 207Q23 216 -7 156A108 108 0 0 1 166 32Z';
  const point = (r, deg) => {
    const a = deg * Math.PI / 180;
    return (90 + r * Math.sin(a)).toFixed(2) + ' ' + (109 - r * Math.cos(a)).toFixed(2);
  };
  const row = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
  const ticks = row(91, i => `M${point(73.5, i * 3 - 135)}L${point(84, i * 3 - 135)}`);
  const dots = row(11, i => `M${point(97, i * 27 - 135)}h0`);
  const strip = row(15, i => `M${179 + i * 13.25} 58h0`);
  const arc = (cls, x, r, length = 0) => `<circle class="${cls}" cx="${x}" cy="109" r="${r}" pathLength="360" stroke-dasharray="${length} 360" transform="rotate(135 ${x} 109)"/>`;
  $('rdGlass').style.clipPath = `path('${hull}')`;
  $('rdBack').innerHTML = `
    <defs>
      <linearGradient id="rdFace" x2="0" y2="1">
        <stop stop-color="#151423" stop-opacity=".78"/><stop offset=".3" stop-color="#0a0b17" stop-opacity=".79"/>
        <stop offset=".72" stop-color="#0a0915" stop-opacity=".8"/><stop offset="1" stop-color="#232331" stop-opacity=".41"/>
      </linearGradient>
      <radialGradient id="rdShade"><stop offset=".60" stop-color="#0c0b17" stop-opacity=".61"/><stop offset="1" stop-color="#141421" stop-opacity="0"/></radialGradient>
      <radialGradient id="rdBoost"><stop stop-color="#fffcb2"/><stop offset=".48" stop-color="#fff866"/><stop offset=".78" stop-color="#efdd45" stop-opacity=".8"/><stop offset="1" stop-color="#e2dc56" stop-opacity="0"/></radialGradient>
      <linearGradient id="rdBand" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#f9ff5d"/><stop offset=".6" stop-color="#f7ff65"/><stop offset="1" stop-color="#e4f95e"/></linearGradient>
      <linearGradient id="rdRim" x1="1" y1="1" x2="0" y2="0"><stop stop-color="#d5d2e5" stop-opacity=".34"/><stop offset=".58" stop-color="#b5adce" stop-opacity=".22"/><stop offset="1" stop-color="#cfcbd7" stop-opacity=".29"/></linearGradient>
      <linearGradient id="rdInner" x2="0" y2="1"><stop stop-color="#d7d7f5" stop-opacity="0"/><stop offset=".55" stop-color="#d7d7f5" stop-opacity=".16"/><stop offset="1" stop-color="#d7d7f5" stop-opacity="0"/></linearGradient>
    </defs>
    <g class="glass">
      <path class="haze" d="${hull}"/>
      <path class="face" d="${hull}"/>
      <path class="slab" d="M121 49H415V196L379 221H121Z"/>
      <circle class="disc" cx="90" cy="109" r="90"/><circle class="disc" cx="450" cy="109" r="90"/>
      <path class="bevel" d="${hull}"/>
      <path class="lip" d="M209 69H326L332 72H345"/>
      <path class="strip" d="${strip}"/>
    </g>
    <g class="rings">
      ${arc('rimR', 450, 89)}
      <path class="inR" d="M383 137A73 73 0 0 1 383 80M517 137A73 73 0 0 0 517 80"/>
      <path class="inL" d="M34 165A79 79 0 0 0 146 165"/>
      <path class="glint" pathLength="100" d="M90 188A79 79 0 0 1 34 165M90 188A79 79 0 0 0 146 165"/>
      <path class="dots" d="${dots}"/><path class="ticks" d="${ticks}"/>
      ${arc('tail', 90, 87.5, RD.sweep)}${arc('fa', 90, 87.5)}${arc('fb', 90, 78.5)}
      <circle class="boost" cx="90" cy="109" r="79"/>
      <g class="up" transform="translate(90 190)">
        <circle r="16"/><path class="rim" d="M0 17A17 17 0 0 1 -5 -16"/>
        <circle class="hub" r="11"/><path class="ch" d="M-5 2L0 -3L5 2"/>
      </g>
      <path class="arrows" d="M315 106L326 95L337 106ZM315 140L326 151L337 140Z"/>
    </g>`;
}
drawRoundDash(); setDash();
const rdBack = $('rdBack'), rdBand = rdBack.querySelector('.fb'), rdRim = rdBack.querySelector('.fa'), rdTach = rdBack.querySelector('.rimR');
function nextMap() { mapKind = next(Object.keys(MAPS), mapKind); settings.set('map', mapKind); setMap(); $('camName').textContent = 'Track map: ' + MAPS[mapKind]; $('camName').classList.add('on'); camToastT = performance.now() + 1400; }
// each frame: your car's arrow, and for the mini-map the whole map moved (and turned) so the car stays in one place
function drawMap(car) {
  if (mapKind === 'off') return; const m = S.map.at(car.x, car.z), deg = car.h * 180 / Math.PI;
  $('miniCar').setAttribute('transform', `translate(${m[0].toFixed(2)} ${m[1].toFixed(2)}) rotate(${(180 - deg).toFixed(1)}) scale(${(1 / mapZoom).toFixed(4)})`);
  if (mapZoom !== 1) $('miniWorld').setAttribute('transform', `translate(100 ${mapKind === 'mini' ? 104 : 84})${mapKind === 'mini' ? ` rotate(${(deg - 180).toFixed(1)})` : ''} scale(${mapZoom.toFixed(3)}) translate(${(-m[0]).toFixed(2)} ${(-m[1]).toFixed(2)})`);
}
// Everyone to the grid. Alone, the player has pole; in a race the rivals take the front and the player starts last.
function toGrid() {
  endAfter();
  const rv = S.rivals, mine = storyRun && rv ? Math.min(storyRun.slot, rv.list.length) : -1, g = gridSlot(S.T, mp && mp.racing ? mp.slot : mine >= 0 ? mine : rv ? rv.list.length : 0); // in a room the server draws the grid; in a story race the chapter does
  S.tc.place(g.s, g.d); cams.reset(S.car); view.update(S.car, S.T, 0); ghostView.root.visible = false; S.world.startLights(0);
  if (rv) { rv.grid(rv.list.map((r, k) => mp && mp.racing ? r.mpSlot : mine >= 0 && k >= mine ? k + 1 : k)); for (const r of rv.list) r.view.update(r.car, S.T, 0); }
}

// outline of a circuit fitted into a w x h box, and a function from track position to that box
function mapPath(T, w, h, pad) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < T.N; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); z0 = Math.min(z0, T.z[i]); z1 = Math.max(z1, T.z[i]); }
  const k = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (z1 - z0)), ox = (w - (x1 - x0) * k) / 2 - x0 * k, oz = (h - (z1 - z0) * k) / 2 - z0 * k;
  let d = ''; for (let i = 0; i < T.N; i += 2) d += (i ? 'L' : 'M') + (T.x[i] * k + ox).toFixed(2) + ' ' + (T.z[i] * k + oz).toFixed(2);
  return { d: d + 'Z', k, at: (x, z) => [x * k + ox, z * k + oz] };
}

// ── screens ──
const SCREENS = ['today', 'title', 'menu', 'multi', 'account', 'single', 'setup', 'team', 'board', 'settings', 'intro', 'pause', 'ready', 'results', 'podium', 'more', 'keys', 'lineup', 'news', 'world', 'replay', 'hub', 'profile', 'assists', 'controls', 'story'];
let state = 'boot';
let capture = null, capUp = ''; // capture: the place waiting for a key ({ id, k }); capUp: the key just taken, whose release must not press the button again
const HINTS = { story: '↑ ↓ choose · Enter select · Esc back', hub: 'Type to find a player · ↑ ↓ choose · Enter open · Esc back', profile: 'Esc back', replay: 'Space play · ← → 5 s · ↑ ↓ car · C camera · Esc back', news: 'Esc back', world: '← → choose · Enter select · Esc back', ready: '↑ ↓ choose · Enter select', title: '', menu: '↑ ↓ ← → choose · Enter select', multi: '↑ ↓ ← → choose · Enter select · Esc back', account: 'Type a handle · Enter claim · Esc back', single: '← → choose circuit · Enter select · Esc back', setup: '↑ ↓ ← → choose · Enter change · Esc back', team: '← → choose team · ↑ paint · Enter select · Esc back', board: '↑ ↓ choose circuit · Esc back', settings: '↑ ↓ choose · Enter change · Esc back', more: '↑ ↓ choose · Enter change · Esc back', keys: '↑ ↓ ← → choose · Enter change · Esc back', pause: '↑ ↓ choose · Enter select · Esc resume', results: '← → choose · Enter select', podium: 'Enter skip', lineup: 'Enter skip' };
// The screens that keep the main menu's room (the team's wall, the car, the driver) behind them when they are reached from the menu.
const ROOM = ['menu', 'board', 'settings', 'more', 'assists', 'keys', 'account', 'news', 'hub', 'profile', 'controls', 'story'];
const inRoom = () => !!studio && scenePass.scene === studio.scene;
// The title and the menus over still pictures (landing.js) in place of the 3D garage: nothing is drawn behind them.
const STILL = Q.has('still'), land = makeLanding($('landing'));
const landSync = () => land.set(STILL && (state === 'title' || (ROOM.includes(state) && inRoom())));
// names in cards and lists that would not fit: drawn smaller instead of cut short (fitText); run whenever a screen or its contents change, and on a resize
const FIT_SEL = '.cstrip button > b, .cstrip button > span, #boardCircuits b, #boardCircuits span, .pod .card b, #hubList .nm, #menuDaily .dName b, #menuDaily td';
const fitScreen = () => requestAnimationFrame(() => { const on = document.querySelector('.screen.on'); if (on) fitText(on, FIT_SEL); });
addEventListener('resize', fitScreen);
let dayGhost = null, dayTape = null;
function show(name) {
  if (EIGHT) $('trialTag').hidden = !['menu', 'single', 'setup', 'title'].includes(name);
  if (['menu','multi','single','today','setup','title'].includes(name)) dayGhost = null;
  fitScreen();
  if (name === 'menu') { newsGo(0); setTimeout(askDrive, 400); requestAnimationFrame(drawOnline); } else { $('menuOnline').classList.add('hidden'); if (driveAsk()) $('driveAsk').classList.add('hidden'); }
  if (capture) endCapture('');
  if (name !== 'title') loader.end();
  if (name !== 'drive') sharpNow();
  if (name !== state && !(ROOM.includes(state) && ROOM.includes(name))) leaveTeam(); // Settings from the pause menu, and Player from the leaderboard, never entered the room: the track stays behind them
  if (state === 'lineup' && name !== 'lineup') lineupOff();
  if (storyRun && !STORY_KEEP.includes(name)) storyEnd();
  if (name === 'single' || name === 'world') globeOn(name); else globeOff();
  if (tut && name !== 'drive' && name !== 'grid' && name !== 'pause' && name !== 'settings' && name !== 'more' && name !== 'assists' && name !== 'keys') { tut = null; $('coach').classList.add('hidden'); settings.set('tutored', true); } // left the lessons part-way: they are not forced on the player again
  const racing = s => s === 'drive' || s === 'grid' || s === 'pause'; if (racing(state) !== racing(name)) setTimeout(onTrackChanged, 0);
  state = name; busyQuiet(name === 'drive' || name === 'grid' || name === 'lineup' || name === 'intro' || name === 'podium');
  for (const s of SCREENS) $('s-' + s).classList.toggle('on', s === name);
  if (name === 'menu') ticker.start(); else ticker.stop();
  if (state === 'drive' && name !== 'drive') bankDrive();
  $('hud').classList.toggle('hidden', name !== 'drive' && name !== 'grid' && name !== 'pause');
  $('tags').classList.toggle('hidden', name !== 'drive' && name !== 'grid'); $('prox').classList.toggle('hidden', name !== 'drive' && name !== 'grid'); // the names and arrows are not kept up behind the pause menu
  if (name !== 'drive' && name !== 'grid' && name !== 'pause') for (const v of carViews.values()) v.plain(false); // a car drawn plainly far away in the race is whole again on every other screen
  if (name !== 'drive' && name !== 'grid') { $('padView').classList.add('hidden'); towNow = 0; tow.update(0, 0, 0); $('towTag').classList.remove('on'); $('rdState').classList.remove('on'); $('rdIcons').classList.remove('on'); }
  $('lights').classList.toggle('hidden', name !== 'grid'); $('mpWarm').classList.toggle('hidden', !(mp && mp.racing && mp.warm && (name === 'drive' || name === 'pause')));
  if (touch) { touch.show(name === 'drive' || name === 'grid'); $('touch').classList.toggle('noreset', !!(mp && mp.racing && mp.reset === false)); const el = $('s-' + name); $('phoneBack').classList.toggle('hidden', name === 'news' || !(name === 'team' || (el && el.dataset.back))); } /* What's new has its own Skip */
  if (name === 'pause') { const racing = !!(mp && mp.racing); $('pauseRetire').classList.toggle('hidden', !(racing && race && !after && !mp.over && pausedFrom === 'drive')); $('pauseRestart').classList.toggle('hidden', racing && mp.host !== mp.id); $('pauseRestart').innerHTML = racing ? '<b>Restart race</b><span>From the grid, for everyone in the room</span>' : '<b>Restart session</b>'; $('pauseList').lastElementChild.innerHTML = storyRun ? '<b>Back to the team</b><span>The story room</span>' : '<b>Back to main menu</b>'; } // in a room only the host can restart
  $('shade').className = name === 'drive' || name === 'grid' || name === 'intro' || name === 'podium' || name === 'lineup' || name === 'replay' ? '' : name === 'title' ? 'low' : name === 'team' ? 'team' : name === 'world' ? '' : name === 'menu' || (ROOM.includes(name) && inRoom()) ? 'menu' : name === 'single' ? 'pick' : name === 'board' ? 'board' : 'side';
  if (name === 'menu' || name === 'world') $('s-' + name).append($('menuWho')); // the player strip top right, on both, like F1 25's
  fullShow(name);
  drawHints((pad.used ? PAD_HINTS : HINTS)[name] || ''); if (name==='menu'||name==='team') import('./garageButtons.js').then(m=>m.mount(name)).catch(console.warn);
  if (name === 'menu') { menuRoom(); menuPlayer(); menuDaily(); menuOpen(); $('menuDonate').classList.toggle('hidden', !canDonate()); donateSeen(); } landSync();
  const el = $('s-' + name), first = el && ((name === 'menu' && el.querySelector('[data-go=single]')) || el.querySelector('button.sel:not([disabled])') || [...el.querySelectorAll('button:not([disabled])')].find(b => !b.classList.contains('hidden'))); if (first) first.focus(); else if (document.activeElement) document.activeElement.blur();
}
// Bring a circuit card into view in its strip. On a phone only the strip moves, sideways: the screen itself may scroll there, and must not jump.
function cardInView(b) { if (!PHONE) return b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const st = b.parentElement; st.scrollLeft = b.offsetLeft - (st.clientWidth - b.offsetWidth) / 2; }
const focusables = () => [...document.querySelectorAll('.screen.on button:not([disabled]), .screen.on input')].filter(b => b.offsetParent);
// Move to the nearest button in the given direction, judged by where the buttons are on the screen (lists, rows and grids alike).
function moveFocus(dx, dy) {
  const list = focusables(), cur = document.activeElement; if (!list.length) return;
  if (!list.includes(cur)) return list[0].focus();
  const r = cur.getBoundingClientRect(); let best = null, bd = 1e9;
  for (const b of list) {
    if (b === cur) continue; const q = b.getBoundingClientRect();
    const gap = dx > 0 ? q.left - r.right : dx < 0 ? r.left - q.right : dy > 0 ? q.top - r.bottom : r.top - q.bottom; if (gap < -4) continue;
    const side = dx ? Math.max(0, q.top - r.bottom, r.top - q.bottom) * 3 + Math.abs(q.top - r.top) * 0.3 : Math.max(0, q.left - r.right, r.left - q.right) * 3 + Math.abs(q.left - r.left) * 0.3;
    if (gap + side < bd) { bd = gap + side; best = b; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}

// The game's Discord server, opened in a new tab (the game stays where it is). If the browser will not open a tab, the
// address is shown instead (say = where).
const DISCORD = 'https://discord.gg/GGP3eyQqHW';
function openDiscord(say) { let w = null; try { w = window.open(DISCORD, '_blank', 'noopener'); } catch { /* blocked */ } if (!w && say) say.textContent = 'Open ' + DISCORD.replace('https://', '') + ' in a new tab.'; }
// main menu
// Every main menu item, the Player hub button and the GP World cards go through here, by their data-go.
function goTo(b, say) {
  const go = b.dataset.go;
  if (go === 'team') return openTeam('menu');
  if (b.classList.contains('soon')) { say.textContent = b.dataset.help; b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); }
  else if (go === 'story') openStory();
  else if (go === 'single') { opts.rivals = settings.get('rivals', PHONE ? 5 : 10); optText(); openSingle(); } else if (go === 'board') openBoard(null, b.closest('#s-menu') ? 'menu' : 'world'); else if (go === 'settings') openSettings(); else if (go === 'account') openAccount(); else if (go === 'hub') openHub(); else if (go === 'multi') openMulti(); else if (go === 'lessons') startLessons(); else if (go === 'trial') { opts.rivals = 0; optText(); openSingle(); } else if (go === 'news') openNews('world'); else if (go === 'discord') openDiscord(say); else if (go === 'world') show('world');
}
$('menuList').onclick = e => { const b = e.target.closest('button'); if (b) goTo(b, $('menuHelp')); };
$('menuHub').onclick = () => goTo($('menuHub'), $('menuHelp'));
$('menuDonate').onclick = () => openDonate('menu');
$('menuMe').onclick = () => goTo($('menuMe'), $('menuHelp')); // the player's name top right: sign in, or the Player screen
$('worldCards').onclick = e => { const b = e.target.closest('button'); if (b) goTo(b, $('worldText')); };
for (const b of document.querySelectorAll('#worldCards button')) b.onmouseenter = () => b.focus(), b.onfocus = () => {
  $('worldTitle').textContent = b.querySelector('b').textContent; $('worldText').textContent = b.dataset.help;
  const all = [...b.parentElement.children], i = all.indexOf(b); $('worldBar').style.setProperty('--at', i / all.length); $('worldBar').style.setProperty('--of', 1 / all.length);
};
// one description, for the item that has the keyboard; the mouse moves the keyboard to the item under it, so only one is ever lit
for (const b of document.querySelectorAll('#menuList button, #menuHub, #menuMe, #menuAgain, #menuDaily, #menuNews, #menuOpen, #menuDonate')) b.onmouseenter = () => b.focus(), b.onfocus = () => { $('menuHelp').textContent = b.dataset.go === 'account' ? (account.me ? `Signed in as ${account.me.handle}. Your profile, best laps and sign-in code.` : 'Sign in with Google or a code, or choose a handle so your laps go on the leaderboards.') : b.dataset.go === 'hub' ? (account.me ? `Every player in the game by level. Signed in as ${account.me.handle}.` : 'Every player in the game by level. Choose a handle to join them.') : b.dataset.help || ''; };
for (const b of document.querySelectorAll('[data-go="board"]')) { b.addEventListener('focus', () => { clearTimeout(warmWait); warmWait = setTimeout(warmBoard, 250); }); b.addEventListener('blur', () => clearTimeout(warmWait)); b.addEventListener('pointerdown', warmBoard); }
// The card bottom left: straight back to the grid on the circuit that is loaded (the last one driven), with the team
// and race settings as they stand. Shown once the player has started a race or set a lap.
$('menuAgain').onclick = () => { if (!mp) $('startRace').click(); };

// ── today's track (daily.js, server/daily.mjs): one circuit for everyone, a new one every day ──
// The card top right of the menu shows it with the day's three fastest and the player's own lap. Pressing it loads the
// circuit and starts a run alone against the clock; any clean lap set on that circuit that day, in any kind of race,
// counts for the day's board. ?nodaily in the address leaves all of it out (for the tools that count the menus' parts).
const DAILY = !Q.has('nodaily');
const OLDKEYS = Q.has('oldkeys'); // ?oldkeys: the keys as TORCS has them (the wheel winds on while a key is down, snaps straight when it comes up), for comparing with the game's own (torcsCar.js keySteer)
let everyCircuit = [], dailyFor = '', dailyDrawn = ''; // every circuit that has been built; the circuit the card shows; the card as last drawn
// today's circuit as one of `circuits`: added to them for the day when the menus do not list it already, so its cards, leaderboard and rooms work like any other's
function dailyCircuit() {
  if (!DAILY) return null; const id = daily.circuit; let c = circuits.find(x => x.id === id);
  if (!c) { c = everyCircuit.find(x => x.id === id); if (c) { if (RUNOFF[c.id]) c.runoff = RUNOFF[c.id]; circuits.push(c); } }
  return c || null;
}
import { firstHeadline, initPaddock } from './paddock.js';
const paddock = initPaddock({
  tracks: () => everyCircuit || [],
  updates: () => openNews('menu'),
  race(id) {
    const c = everyCircuit.find(x => x.id === id);
    if (!c) return;
    if (!circuits.includes(c)) {
      if (RUNOFF[c.id]) c.runoff = RUNOFF[c.id];
      circuits.push(c);
    }
    opts.rivals = settings.get('rivals', PHONE ? 5 : 10);
    optText(); openSingle(c);
  }
});
// Two permanent destinations. The full update history stays in openNews.
const homeCards = [
  { name:'Paddock', action:'Open Paddock', title:'Inside the race weekend', image:'/tracks/monza.hero.webp',
    help:'F1 news, race weekends, standings and highlights.', open:paddock.open },
  { name:"What's new", action:'All updates', title:NEWS[0].title, image:'/news/'+NEWS[0].img+'-s.webp',
    help:'What has changed in the game lately. Press for the full list.', open:()=>openNews('menu',0) }
];
const news = { i:0, t:0, held:false, refresh:0 };
function menuNews() {
  const el = $('menuNews');
  el.innerHTML = `<span class="nHead"><i></i><em id="newsCount"></em></span>
    <span class="nTrack">${homeCards.map(card=>`<span class="nSlide"><img data-bg src="${card.image}" alt=""><span class="nTxt"><b>${html(card.title)}</b></span></span>`).join('')}</span>
    <span class="nFoot"><span class="nDots">${homeCards.map((card,k)=>`<i data-k="${k}" title="${card.name}"></i>`).join('')}</span><small></small></span><s class="nBar"></s>`;
  newsGo(0);
}
function newsGo(k) {
  const el = $('menuNews'), count = homeCards.length;
  news.i = (k + count) % count;
  news.t = performance.now();
  const card = homeCards[news.i];
  el.querySelectorAll('.nSlide').forEach((s,j)=>{
    s.classList.toggle('on',j===news.i);
    s.setAttribute('aria-hidden',String(j!==news.i));
  });
  el.querySelectorAll('.nDots i').forEach((d,j)=>d.classList.toggle('on',j===news.i));
  el.querySelector('.nHead i').textContent = card.name;
  el.querySelector('.nFoot small').textContent = card.action+' ›';
  el.dataset.help = card.help;
  if (document.activeElement === el) $('menuHelp').textContent = card.help;
  $('newsCount').textContent = (news.i+1)+' / '+count;
  const bar = el.querySelector('.nBar');
  bar.classList.remove('run');
  void bar.offsetWidth;
  if (!news.held) bar.classList.add('run');
  if (news.i===0 && state==='menu' && Date.now()>=news.refresh) {
    news.refresh = Date.now()+900000;
    firstHeadline().then(title=>{
      // Leave full-length headlines to the article list if they won't fit on a phone.
      if (!title) news.refresh = Date.now()+60000;
      el.querySelector('.nSlide b').textContent = title && title.length<=48 && !/\S{16}/.test(title) ? title : homeCards[0].title;
    });
  }
}
// What's new across the whole screen: once after the title when the game has entries this player has not seen (never on
// a first visit, from a room link or in the tools' address), and from the menu's card. The newest id seen is kept.
const wn = { i: 0, img: 0 };
function newsDue() { return !Q.has('nonews') && !Q.has('notutor') && !mp && settings.get('newsSeen', null) !== NEWS[0].id; }
function openNews(back = 'menu', at = 0, auto = false) {
  const fresh = newSince(settings.get('newsSeen', null)), told = auto && fresh < NEWS.length; settings.set('newsSeen', NEWS[0].id);
  $('s-news').dataset.back = back; $('wnSkip').textContent = auto ? 'Skip' : 'Back';
  $('wnCount').textContent = told ? `${fresh} new since your last visit` : '';
  $('wnCards').innerHTML = NEWS.map((n, k) => `<button data-k="${k}"><img data-deco src="/news/${n.img}-s.webp" alt="" loading="lazy">${told && k < fresh ? '<i>New</i>' : ''}<span>${n.title}</span></button>`).join('');
  show('news'); wnGo(at); $('wnNext').focus();
}
function wnGo(k) {
  wn.i = clamp(k, 0, NEWS.length - 1); const n = NEWS[wn.i], imgs = [$('wnImgA'), $('wnImgB')], src = `/news/${n.img}.webp`;
  if (!imgs[wn.img].src.endsWith(src)) { const nx = imgs[wn.img ^= 1]; nx.onload = () => { if (imgs[wn.img] === nx) imgs.forEach(m => m.classList.toggle('on', m === nx)); }; nx.src = src; if (nx.complete && nx.naturalWidth) nx.onload(); }
  if (NEWS[wn.i + 1]) new Image().src = `/news/${NEWS[wn.i + 1].img}.webp`; // the next one ready before Next is pressed
  $('wnDate').textContent = `${n.date} · ${wn.i + 1} of ${NEWS.length}`; $('wnTitle').textContent = n.title; $('wnText').textContent = n.text; $('wnGo').textContent = n.goText;
  $('wnNext').textContent = wn.i === NEWS.length - 1 ? 'Done' : 'Next ›';
  for (const b of $('wnCards').children) { const on = +b.dataset.k === wn.i; b.classList.toggle('on', on); if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
const closeNews = () => show($('s-news').dataset.back || 'menu');
$('wnNext').onclick = () => wn.i >= NEWS.length - 1 ? closeNews() : wnGo(wn.i + 1);
$('wnSkip').onclick = closeNews;
$('wnCards').onclick = e => { const b = e.target.closest('button'); if (b) wnGo(+b.dataset.k); };
$('wnGo').onclick = () => {
  const go = NEWS[wn.i].go;
  if (go === 'settings') openSettings(); else if (go === 'multi') openMulti(); else if (go === 'open') { show('menu'); $('menuOpen').onclick(); }
  else if (go === 'daily') { show('menu'); $('menuDaily').click(); } else if (go === 'team') { openSingle(); openSetup(); openTeam('setup'); }
  else if (go === 'single' || go === 'monza') { opts.rivals = settings.get('rivals', PHONE ? 5 : 10); optText(); openSingle(go === 'monza' ? circuits.find(c => c.id === 'monza') : undefined); }
};
menuNews();
// the scoreboard over the What's new card: players with the game open and players on track, as the last check-in said
// (src/stats.js; every 5 minutes, no request of its own). Hidden until the first answer, and when there is no room for it.
function drawOnline() {
  const el = $('menuOnline'), n = onlineNow.n, fresh = n > 0 && Date.now() - onlineNow.at < 15 * 60000;
  if (state !== 'menu' || !fresh) { el.classList.add('hidden'); return; }
  $('onNow').textContent = n.toLocaleString('en'); $('onTrack').textContent = Math.min(onlineNow.d, n).toLocaleString('en'); el.classList.remove('hidden');
  if (PHONE) { el.style.setProperty('--onL', ($('menuList').getBoundingClientRect().left - $('s-menu').getBoundingClientRect().left) + 'px'); return; } // a phone: bottom left, beside the Quick Match card (style.css)
  const r = $('menuNews').getBoundingClientRect(), box = $('s-menu').getBoundingClientRect(), bar = $('menuWho').getBoundingClientRect(), gap = PHONE ? 8 : 12;
  if (!r.width) { el.classList.add('hidden'); return; }
  el.style.width = r.width + 'px'; el.style.left = (r.left - box.left) + 'px'; const top = r.top - el.offsetHeight - gap;
  el.style.top = (top - box.top) + 'px'; el.classList.toggle('hidden', top < Math.max(bar.bottom, $('menuOpen').classList.contains('hidden') ? 0 : $('menuOpen').getBoundingClientRect().bottom) + 4);
}
onlineNow.cb = drawOnline; addEventListener('resize', drawOnline);
document.fonts.addEventListener('loadingdone', drawOnline);
$('menuNews').onclick = e => { const d = e.target.closest('.nDots i'); if (d) { newsGo(+d.dataset.k); return; } homeCards[news.i].open(); };
for (const [ev, on] of [['mouseenter', true], ['mouseleave', false], ['focus', true], ['blur', false]]) $('menuNews').addEventListener(ev, () => { news.held = on; $('menuNews').querySelector('.nBar').classList.toggle('run', !on); if (!on) news.t = performance.now(); });
setInterval(() => { if (state === 'menu' && !news.held && !paddock.dialog.open && !document.hidden && performance.now() - news.t > 6000) newsGo(news.i + 1); }, 500);
function menuDaily() {
  const el = $('menuDaily'), c = mp ? null : dailyCircuit(); el.classList.toggle('hidden', !c); dailyFor = c ? c.id : ''; if (!c) return;
  const draw = () => {
    if (dailyFor !== c.id) return;
    const html = dailyCard(c, c.def ? outline(c.def.pts, 150, 96, 5) : '', daily.board, { joined: daily.board && daily.board.joined, go: 'Explore today\'s track', note: 'The ten fastest score points for the week.' + (!account.me && daily.best ? ' Choose a name under Player to put your lap on the board.' : '') });
    if (html.replace(/dClock">[^<]*/, '') !== dailyDrawn) {
      dailyDrawn = html.replace(/dClock">[^<]*/, '');
      // the circuit's 3D map, like the F1 game's before a race; the outline until it is ready. A map already made for this
      // circuit is kept when only the text changes: making it again showed an empty box until the new one was drawn.
      const had = el.querySelector('canvas.dModel'), keep = had && had.dataset.c === c.id ? had : null;
      el.innerHTML = html; if (!keep) el.classList.remove('model');
      if (!PHONE && c.def) {
        const svg = el.querySelector('svg');
        if (keep) svg.after(keep);
        else { const cv = document.createElement('canvas'); cv.className = 'dModel'; cv.dataset.c = c.id; svg.after(cv); trackMap(cv, c.id, c.def.pts).then(ok => { if (ok && cv.isConnected) el.classList.add('model'); else cv.remove(); }); }
      }
    }
  };
  draw(); circuitDef(c).then(draw).catch(() => { /* the card keeps its name without an outline */ }); daily.load().then(draw);
}
// the card's clock, and a new card when the day turns while the menu is up
setInterval(() => { const el = $('menuDaily'); if (state !== 'menu' || el.classList.contains('hidden')) return; if (daily.circuit !== dailyFor) return menuDaily(); const k = el.querySelector('.dClock'); if (k) k.textContent = daily.clock(); }, 1000);
function raceToday(tp) {
  dayGhost = tp;
  stat('replay', { why:tp ? 'day_ghost' : 'day_race', circuit:S.c.id });
  startIntro();
}
const openToday = todayPage({
  active: () => state === 'today', circuit:dailyCircuit, definition:circuitDef, outline, team:id => teamOf(id),
  back: () => { if (!busy) { show('menu'); $('menuDaily').focus(); } },
  async begin(c,tp,watch,current) {
    if (busy) return;
    if (c !== S.c) await swapCircuit(c);
    if (!current() || S.c !== c) return;
    dropRivals();
    if (!watch) return raceToday(tp);
    toGrid();
    view.root.visible = false;
    try { await startReplay(tp); } catch (e) { view.root.visible = true; throw e; }
  }
});
$('menuDaily').onclick = () => {
  if (mp || busy || !dailyCircuit()) return;
  show('today'); openToday();
};
// what a phone gets of today's track: the same card, as a link to the day's whole board (nothing of the game is loaded)
async function phoneDaily() {
  try {
    const list = await (await fetch('/circuits/index.json')).json(), el = $('bootDaily');
    const draw = async () => {
      const c = (list.circuits || list).find(x => x.id === daily.circuit); if (!c) return;
      const def = await (await fetch('/circuits/' + (c.file || c.id + '.json'))).json(), b = await daily.load(true);
      el.innerHTML = dailyCard(c, outline(def.pts, 150, 96, 5), b, { note: 'Open the game on a computer to race it. Tap for the whole board.' }); el.dataset.c = c.id; el.classList.remove('hidden');
    };
    await draw();
    setInterval(() => { const k = el.querySelector('.dClock'); if (k) k.textContent = daily.clock(); if (el.dataset.c !== daily.circuit) draw().catch(() => { /* the old card stays */ }); }, 1000);
  } catch { /* no card: the screen says what it always said */ }
}
// Behind the menu: the player's own car and the team's driver in the team's room (studio.js), as on Team Select.
function menuRoom() {
  if (!S || !view) return;
  if (!studio) studio = makeStudio();
  if (scenePass.scene === studio.scene) { if (teamView && teamView !== view && state !== 'board') { teamView.root.removeFromParent(); studio.show(view, teamOf(carId), S.world.scene.environment, true); teamView = view; } return; }
  studio.show(view, teamOf(carId), S.world.scene.environment, true); teamView = view; scenePass.scene = studio.scene; lens.uniforms.amt.value = 0;
}

// ── the player's handle (account.js) ──
// the menu's player bar (team and handle, top right) and its Race again card
function menuPlayer() {
  const t = teamOf(carId), c = S.c, best = bestLap(c.id), again = $('menuAgain'), on = !mp && (!!best || settings.get('raced', false)); // not while in a room
  $('menuWhoLogo').src = '/teams/' + carId + '.png'; $('menuPlayer').textContent = account.me ? account.me.handle : 'Sign in'; $('menuWhoTeam').textContent = t.name; $('menuDev').textContent = PHONE ? 'Touch' : pad.used ? 'Controller' : 'Keyboard'; $('menuDev').className = PHONE ? 'dTouch' : pad.used ? 'dPad' : 'dKeys'; { const L = levelOf(record.all); $('menuLvlN').textContent = L.level; $('menuPts').textContent = L.points.toLocaleString('en') + ' pts'; $('menuLvlBar').style.width = Math.round(100 * L.into / L.need) + '%'; $('menuLvl').title = `Level ${L.level}: ${L.into} of ${L.need} points to the next level`; }
  again.classList.toggle('hidden', !on); if (!on) return;
  again.style.setProperty('--c', t.colour); $('againName').textContent = c.name || c.id;
  $('againFacts').textContent = (opts.rivals ? `${lapsText(opts.laps)} against ${opts.rivals === 1 ? 'one car' : opts.rivals + ' cars'}` : 'Alone against the clock') + (best ? `, your best ${fmtLap(best)}` : '');
  circuitDef(c).then(() => again.querySelector('path').setAttribute('d', outline(c.def.pts, 96, 64, 4))).catch(() => { /* the card keeps its name without an outline */ });
}
function openAccount(code, from) {
  if (from) $('s-account').dataset.back = from;
  const me = account.me; $('accOut').classList.toggle('hidden', !!me); $('accIn').classList.toggle('hidden', !me); $('accNav').classList.toggle('hidden', !me); $('handleMsg').textContent = $('linkMsg').textContent = '';
  if (me) { gCred = null; $('accName').textContent = me.handle; $('codeBox').classList.toggle('hidden', !code); $('accCode').textContent = code || ''; }
  $('codeRow').classList.toggle('hidden', !!gCred); googleButtons();
  drawRecord(); Promise.resolve(lapsSent).then(() => record.sync()).then(r => { if (r && state === 'account') drawRecord(); }); // with a handle: what other devices added, and the leaderboard places
  show('account'); (me ? $('accDone') : $('handleIn')).focus();
}
// The player's record on the Player screen (record.js): four large numbers, four small ones and, with a handle, the
// best lap on each circuit with its place on that leaderboard.
function drawRecord() {
  const r = record.all, me = account.me, x = record.server, t = teamOf(carId), km = r.m / 1000, h = Math.floor(r.s / 3600), min = Math.floor(r.s % 3600 / 60);
  const cell = (v, label) => `<div><dt>${label}</dt><dd>${v}</dd></div>`, plural = (n, one, many) => n === 1 ? one : many;
  $('recBig').innerHTML = cell(r.races, plural(r.races, 'Race finished', 'Races finished')) + cell(r.wins, plural(r.wins, 'Win', 'Wins')) + cell(r.podiums, plural(r.podiums, 'Podium', 'Podiums')) + cell(r.laps, plural(r.laps, 'Lap', 'Laps'));
  $('recSmall').innerHTML = cell(r.laps ? Math.round(100 * r.clean / r.laps) + '%' : '–', 'Clean laps') + cell(km < 10 ? km.toFixed(1) + ' km' : Math.round(km).toLocaleString('en') + ' km', 'Driven') + cell(h ? `${h} h ${min} min` : `${min} min`, 'On track') + cell(r.rooms, plural(r.rooms, 'Race with friends', 'Races with friends'));
  $('recLogo').src = '/teams/' + carId + '.png'; $('recTeam').textContent = t.name + (me && x && x.since ? ', racing since ' + new Date(x.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  $('recNote').textContent = me ? '' : 'Counted in this browser. Choose a handle and your record follows you to any device.';
  const laps = me && x ? x.laps.map(l => ({ ...l, c: circuits.find(c => c.id === l.circuit) })).filter(l => l.c).sort((a, b) => circuits.indexOf(a.c) - circuits.indexOf(b.c)) : [];
  $('recLaps').classList.toggle('hidden', !me);
  $('recLapRows').innerHTML = laps.length ? laps.map(l => `<tr><td>${l.c.name || l.c.id}</td><td>${fmtLap(l.time)}</td><td>${placeName(l.place - 1)} of ${l.of}</td></tr>`).join('') : `<tr><td colspan="3">${x ? 'No lap on a leaderboard yet. A clean lap of any circuit goes on its board.' : 'Fetching your laps'}</td></tr>`;
}
// The Player hub: every player with a handle, by level (server/players.mjs), found by part of a handle; any row opens
// that player's profile, and the player's own row (or Your profile) opens the Player screen with the handle and code.
let hubSeq = 0, hubTimer = 0;
// what a box shows while its contents are on their way: a turning ring and a line saying what is coming
const waitHtml = text => `<div class="loadRing" role="status"><i></i><span>${text}</span></div>`;
const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function openHub() {
  $('s-account').dataset.back = 'hub'; $('hubMe').textContent = account.me ? 'Your profile' : 'Choose a handle';
  show('hub'); hubTab(fr.requests.length ? 'fr' : 'all'); frAsk(); // the Friends tab shows how many requests wait; the hub opens on it when news already said so
}
async function drawHub() {
  const seq = ++hubSeq, q = $('hubFind').value.trim(), list = $('hubList');
  if (!list.querySelector('button[data-h]')) list.innerHTML = waitHtml('Loading players'); else setTimeout(() => { if (seq === hubSeq && list.dataset.seq !== String(seq)) list.innerHTML = waitHtml('Finding players'); }, 300);
  let d; try { d = await account.players(q); } catch (e) { if (seq === hubSeq) { list.innerHTML = `<p class="empty">${esc(e.message)}</p>`; $('hubOf').textContent = ''; } return; }
  if (seq !== hubSeq) return; list.dataset.seq = seq;
  const mine = account.me && account.me.handle.toLowerCase(), row = p => { const t = p.team ? teamOf(p.team) : {}, me = p.handle.toLowerCase() === mine;
    return `<button role="listitem" data-h="${esc(p.handle)}" class="${me ? 'me' : ''}" style="--c:${t.colour || 'transparent'}"><span class="pl">${p.place}</span>${p.team ? `<img src="/teams/${esc(p.team)}.png" alt="">` : '<span></span>'}<span class="nm">${esc(p.handle)}${me ? ' (you)' : ''}</span><span class="lv">Level ${p.level}</span><span class="n">${p.races}</span><span class="n wn">${p.wins}</span><span class="n pd">${p.podiums}</span></button>`; };
  const head = '<button class="head" tabindex="-1" aria-hidden="true"><span class="pl">#</span><span></span><span>Player</span><span>Level</span><span class="n">Races</span><span class="n wn">Wins</span><span class="n pd">Podiums</span></button>';
  const pin = d.me && !d.players.some(p => p.handle.toLowerCase() === mine) && !q ? row(d.me) : '';
  list.innerHTML = d.players.length ? head + pin + d.players.map(row).join('') : `<p class="empty">${q ? 'No player has a handle like that.' : 'No players yet.'}</p>`;
  $('hubOf').textContent = q ? `${d.found} of ${d.of} players` : `${d.of} ${d.of === 1 ? 'player' : 'players'}` + (d.me ? `. You are ${placeName(d.me.place - 1)}.` : '');
  for (const b of list.querySelectorAll('button[data-h]')) b.onclick = () => openProfile(b.dataset.h);
  fitScreen();
}
$('hubFind').oninput = () => { clearTimeout(hubTimer); hubTimer = setTimeout(drawHub, 250); };
$('hubFind').onkeydown = e => { if (e.code === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); const b = $('hubList').querySelector('button[data-h]'); if (b) b.focus(); } };
$('hubMe').onclick = () => openAccount(undefined, 'hub');
let proFrom = 'hub'; // the screen a profile's Back returns to: the player hub, or the leaderboard its name was clicked on
async function openProfile(handle, from = 'hub') {
  proFrom = from;
  if (account.me && handle.toLowerCase() === account.me.handle.toLowerCase()) return openAccount(undefined, 'hub');
  $('proName').textContent = handle; $('proTeam').textContent = ''; $('proBig').innerHTML = waitHtml('Loading ' + esc(handle) + '\'s profile'); $('proSmall').innerHTML = $('proLapRows').innerHTML = ''; $('proLevel').classList.add('hidden'); $('proLogo').removeAttribute('src');
  show('profile'); proFriendBtn(); $('proBack').focus();
  let p; try { p = await account.player(handle); } catch (e) { $('proTeam').textContent = e.message; $('proBig').innerHTML = ''; return; }
  if (state !== 'profile' || $('proName').textContent !== handle) return;
  const t = p.team ? teamOf(p.team) : null, cell = (v, label) => `<div><dt>${label}</dt><dd>${v}</dd></div>`, L = levelOf({ races: p.races, wins: p.wins, podiums: p.podiums, laps: p.laps, m: p.km * 1000 });
  $('proName').textContent = p.handle; if (p.team) $('proLogo').src = '/teams/' + p.team + '.png';
  $('proTeam').textContent = (p.team && t ? t.name + ', ' : '') + 'racing since ' + new Date(p.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  $('proLevel').classList.remove('hidden'); $('proLv').textContent = 'Level ' + p.level; $('proBar').style.width = Math.round(100 * L.into / L.need) + '%'; $('proPts').textContent = p.points.toLocaleString('en') + ' points';
  $('proBig').innerHTML = cell(p.races, p.races === 1 ? 'Race finished' : 'Races finished') + cell(p.wins, p.wins === 1 ? 'Win' : 'Wins') + cell(p.podiums, p.podiums === 1 ? 'Podium' : 'Podiums') + cell(p.laps, p.laps === 1 ? 'Lap' : 'Laps');
  $('proSmall').innerHTML = cell(p.km.toLocaleString('en') + ' km', 'Driven') + cell(p.best.length, p.best.length === 1 ? 'Circuit on a board' : 'Circuits on a board');
  const laps = p.best.map(l => ({ ...l, c: circuits.find(c => c.id === l.circuit) })).filter(l => l.c);
  $('proLapRows').innerHTML = laps.length ? laps.map(l => `<tr><td>${esc(l.c.name || l.c.id)}</td><td>${fmtLap(l.time)}</td><td>${placeName(l.place - 1)} of ${l.of}</td></tr>`).join('') : '<tr><td colspan="3">No lap on a leaderboard yet.</td></tr>';
}
$('proBack').onclick = () => { if (proFrom === 'board') return openBoard(pick, $('s-board').dataset.back); show('hub'); drawHub(); };

// A small button in the corner for the whole screen (and back), on the title, the menus and the pause screen; never
// while driving. Browsers that cannot do it (an iPhone) do not get it.
const FULL_OFF = ['drive', 'grid', 'intro', 'lineup', 'podium', 'replay'];
function fullShow(name = state) { $('fullBtn').classList.toggle('hidden', !document.fullscreenEnabled || name === 'today' || FULL_OFF.includes(name)); $('fullBtn').classList.toggle('on', !!document.fullscreenElement); $('fullBtn').title = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; }
$('fullBtn').onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' })).catch(() => {}); $('fullBtn').blur(); };
document.addEventListener('fullscreenchange', () => fullShow());
fullShow('boot');
// Friends (server/friends.mjs). A player with a handle asks the server for news: every fr.poll ms (20 s) while they
// have friends or requests and are on a menu screen or in a room's lobby, every 50 s while racing (so friends see them
// racing), every 10 s on the Player hub, once on each visit otherwise; never while the tab is out of view.
const fr = { friends: [], requests: [], sent: [], invites: [], known: false, poll: 20000, at: 0, busy: false, gone: new Set(), tab: 'all' };
const RACING = ['drive', 'grid', 'intro', 'lineup', 'podium', 'replay', 'pause', 'results'];
const frWhere = () => mp ? { s: mp.racing ? 'race' : 'room', room: mp.room || '', open: !!mp.open } : { s: RACING.includes(state) ? 'race' : 'menu' };
async function frAsk(more) {
  if (!account.me) return null; fr.busy = true;
  try { const d = await account.friends({ where: frWhere(), ...more }); if (d) Object.assign(fr, d, { known: true, at: Date.now() }); frDraw(); return d; }
  catch (e) { if (more) throw e; return null; } finally { fr.busy = false; }
}
setInterval(() => {
  if (!account.me || document.hidden || fr.busy) return;
  const social = fr.friends.length + fr.requests.length + fr.sent.length > 0, hub = state === 'hub' || state === 'profile', racing = (mp && mp.racing) || RACING.includes(state);
  const every = !fr.known ? 0 : hub ? 10000 : !social ? Infinity : racing ? 50000 : fr.poll;
  if (Date.now() - fr.at >= every) frAsk();
}, 2000);
const frOf = handle => { const h = handle.toLowerCase(), is = l => l.some(x => (x.handle || x).toLowerCase() === h); return is(fr.friends) ? 'friend' : is(fr.sent) ? 'sent' : is(fr.requests) ? 'asked' : ''; };
const frPlace = f => !f.online ? (f.seen ? 'Offline · seen ' + agoShort(f.seen) : 'Offline') : f.s === 'race' ? 'Racing' : f.s === 'room' ? (f.room ? 'In a public room' : 'In a private room') : 'On the menus';
const agoShort = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 60 ? (m <= 1 ? 'a minute ago' : m + ' minutes ago') : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
function frDraw() {
  const n = fr.requests.length + fr.invites.filter(v => !fr.gone.has(v.from + v.room + v.at)).length;
  for (const [id, k] of [['hubBadge', n], ['hubFrN', fr.requests.length]]) { const el = $(id); el.textContent = k; el.classList.toggle('hidden', !k); }
  if (state === 'hub' && fr.tab === 'fr') drawFriends();
  if (state === 'profile') proFriendBtn();
  if (state === 'multi' && mp) drawFrInvite();
  invShow();
}
function drawFriends() {
  const box = $('frList'), me = account.me; $('frAddRow').classList.toggle('hidden', !me);
  if (!me) { box.innerHTML = '<p class="frEmpty">Friends are kept with your handle. Choose one first, and they follow you to any device.</p><button class="primary" id="frClaim">Choose a handle</button>'; $('frClaim').onclick = () => openAccount(undefined, 'hub'); return; }
  if (!fr.known) { box.innerHTML = waitHtml('Loading your friends'); return; }
  const row = (h, body, btns) => `<div class="frRow" data-h="${esc(h)}">${body}<span class="frBtns">${btns}</span></div>`;
  let html = '';
  if (fr.requests.length) html += '<h4>Friend requests</h4>' + fr.requests.map(h => row(h, `<button class="frName" data-open="${esc(h)}">${esc(h)}</button><em>wants to be friends</em>`, `<button class="primary" data-add="${esc(h)}">Accept</button><button data-rm="${esc(h)}">Decline</button>`)).join('');
  html += `<h4>Friends <em>${fr.friends.filter(f => f.online).length} online</em></h4>`;
  html += fr.friends.length ? fr.friends.map(f => { const t = f.team ? teamOf(f.team) : null; return row(f.handle, `<i class="dot${f.online ? ' on' : ''}"></i><button class="frName" data-open="${esc(f.handle)}" style="--c:${t ? t.colour : 'transparent'}">${esc(f.handle)}</button><em>Level ${f.level} · ${frPlace(f)}</em>`, f.room ? `<button class="primary" data-join="${f.room}">Join</button>` : ''); }).join('')
    : '<p class="frEmpty">No friends yet. Add a player by their handle above, or press Add friend on anyone\'s profile. When they add you back, you can see when they are online and invite them to your room.</p>';
  if (fr.sent.length) html += '<h4>Waiting for them to add you back</h4>' + fr.sent.map(h => row(h, `<button class="frName" data-open="${esc(h)}">${esc(h)}</button><em>request sent</em>`, `<button data-rm="${esc(h)}">Cancel</button>`)).join('');
  box.innerHTML = html;
}
$('frList').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.open) return openProfile(b.dataset.open);
  if (b.dataset.join) return frJoin(b.dataset.join);
  const more = b.dataset.add ? { add: b.dataset.add } : b.dataset.rm ? { remove: b.dataset.rm } : null; if (!more) return;
  b.disabled = true; try { await frAsk(more); $('frMsg').textContent = ''; } catch (err) { $('frMsg').textContent = err.message; b.disabled = false; }
};
async function frAddName() {
  const h = $('frAdd').value.trim(); if (!h) return;
  try { await frAsk({ add: h }); $('frAdd').value = ''; $('frMsg').textContent = frOf(h) === 'friend' ? `You and ${h} are friends now.` : `Request sent. When ${h} adds you back, you are friends.`; } catch (e) { $('frMsg').textContent = e.message; }
}
$('frAddGo').onclick = frAddName;
$('frAdd').onkeydown = e => { if (e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); frAddName(); } };
function hubTab(t) {
  fr.tab = t; $('hubAll').classList.toggle('on', t === 'all'); $('hubFr').classList.toggle('on', t === 'fr');
  for (const id of ['hubTop', 'hubOf', 'hubList']) $(id).classList.toggle('hidden', t === 'fr'); $('frBox').classList.toggle('hidden', t !== 'fr');
  if (t === 'fr') { $('frMsg').textContent = ''; drawFriends(); frAsk(); (account.me ? $('frAdd') : $('hubFr')).focus(); } else { drawHub(); $('hubFind').focus(); }
}
$('hubAll').onclick = () => hubTab('all'); $('hubFr').onclick = () => hubTab('fr');
// the profile's friend button: Add friend, Accept, Request sent (press to cancel), Friends (press to remove)
function proFriendBtn() {
  const h = $('proName').textContent, b = $('proFriend'), mine = account.me && account.me.handle.toLowerCase() === h.toLowerCase(), k = frOf(h);
  b.classList.toggle('hidden', !account.me || mine || !h); b.dataset.k = k;
  b.innerHTML = k === 'friend' ? '<b>Friends ✓</b><span>Press to remove</span>' : k === 'sent' ? '<b>Request sent</b><span>Press to cancel</span>' : k === 'asked' ? '<b>Accept friend request</b>' : '<b>Add friend</b>';
}
$('proFriend').onclick = async () => {
  const h = $('proName').textContent, k = $('proFriend').dataset.k;
  if (k === 'friend' && !$('proFriend').dataset.sure) { $('proFriend').dataset.sure = 1; $('proFriend').innerHTML = '<b>Remove ' + esc(h) + '?</b><span>Press again to remove</span>'; return; }
  delete $('proFriend').dataset.sure;
  try { await frAsk(k === 'friend' || k === 'sent' ? { remove: h } : { add: h }); } catch (e) { $('proTeam').textContent = e.message; }
  proFriendBtn();
};
// the invite card: a friend's invite on any screen but a race, with Join and Ignore
let invNow = null;
function invShow() {
  const v = fr.invites.find(x => !fr.gone.has(x.from + x.room + x.at) && !(mp && mp.room === x.room)), card = $('invCard'), on = !!v && !RACING.includes(state) && state !== 'title';
  card.classList.toggle('hidden', !on); if (!on) { invNow = null; return; }
  if (invNow === v) return; invNow = v; const c = circuitOf(v.circuit);
  $('invText').innerHTML = `<b>${esc(v.from)}</b> invites you to race${c ? ' at <b>' + esc(c.name || c.id) + '</b>' : ''}`;
}
const invDone = v => { fr.gone.add(v.from + v.room + v.at); frAsk({ drop: v.from }).catch(() => { /* asked again with the next news */ }); invShow(); frDraw(); };
$('invJoin').onclick = () => { const v = invNow; if (!v) return; invDone(v); frJoin(v.room); };
$('invNo').onclick = () => { const v = invNow; if (v) invDone(v); };
function frJoin(room) { if (mp && mp.room === room) return; if (mp) mpLeave(); $('mpCode').value = room; show('multi'); drawLobby(); mpConnect(room, 'friend'); }
// in a room's lobby: online friends who are not in it yet, each with Invite
const frAsked = new Map(); // handle -> when this player invited them
function drawFrInvite() {
  const box = $('mpFrList'); if (!box) return;
  if (!account.me) { box.innerHTML = '<p class="frEmpty">Choose a handle in the Player hub to add friends and invite them here.</p>'; return; }
  const here = new Set((mp.players || []).map(p => String(p.name || '').toLowerCase())), list = fr.friends.filter(f => f.online && !(f.room && f.room === mp.room) && !here.has(f.handle.toLowerCase()));
  box.innerHTML = list.length ? list.map(f => { const sent = Date.now() - (frAsked.get(f.handle) || 0) < 60000; return `<div class="frRow"><i class="dot on"></i><span class="frName">${esc(f.handle)}</span><em>${frPlace(f)}</em><span class="frBtns"><button data-inv="${esc(f.handle)}"${sent ? ' disabled' : ''}>${sent ? 'Invited' : 'Invite'}</button></span></div>`; }).join('')
    : `<p class="frEmpty">${fr.friends.length ? 'None of your friends is online right now.' : 'Add friends in the Player hub, then invite them here.'}</p>`;
}
$('mpFrList').onclick = async e => {
  const b = e.target.closest('[data-inv]'); if (!b || !mp) return; b.disabled = true; b.textContent = 'Inviting…';
  try { await account.invite(b.dataset.inv, mp.room, mp.circuit); frAsked.set(b.dataset.inv, Date.now()); b.textContent = 'Invited'; } catch (err) { b.textContent = 'Invite'; b.disabled = false; $('mpNote').textContent = err.message; }
};

// Sign in with Google (server/google.mjs), offered only when the server has a Google client ID.
// gCred = Google has confirmed the player, who has no handle yet and is now choosing one.
let gCred = null, gReady = null;
const loadGoogle = id => gReady || (gReady = new Promise((ok, bad) => {
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => { window.google.accounts.id.initialize({ client_id: id, callback: r => onGoogle(r.credential) }); ok(); };
  s.onerror = () => { gReady = null; bad(new Error('Google could not be reached.')); }; document.head.append(s);
}));
async function googleButtons() {
  const cfg = await account.config(), me = account.me, on = !!cfg.google;
  $('gBox').classList.toggle('hidden', !on || !!gCred); $('gLink').classList.toggle('hidden', !on || !me || !!me.linked); $('gLinked').classList.toggle('hidden', !(on && me && me.linked));
  if (!on) return; try { await loadGoogle(cfg.google); } catch { return; }
  const el = me ? $('gBtn2') : $('gBtn'); if (!el.firstChild) window.google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'rectangular', text: 'continue_with', width: 300 });
}
async function onGoogle(credential) {
  const signedIn = !!account.me;
  try {
    if (signedIn) { await account.link(credential); openAccount(); return; }
    const r = await account.google(credential);
    if (r.needHandle) { gCred = credential; openAccount(); $('handleMsg').textContent = 'Google sign-in worked. Now choose a handle and press Claim handle.'; }
    else { sendOldLaps(); prefsSync(); openAccount(); menuPlayer(); }
  } catch (e) { $(signedIn ? 'linkMsg' : 'handleMsg').textContent = e.message; }
}
// laps set before the handle was claimed go on the board too
let lapsSent = null; // the laps this browser held before it had a handle, on their way to the leaderboards
const sendOldLaps = () => { if (DAILY) daily.send(); return (lapsSent = Promise.all(circuits.map(c => { const t = bestLap(c.id); return t ? account.lap(c.id, carId, t) : null; }))); }; // with today's lap on today's track, if this browser has set one
$('handleGo').onclick = async () => {
  const name = $('handleIn').value.trim();
  try { const r = gCred ? await account.google(gCred, name) : await account.claim(name); stat('handle', { why: gCred ? 'google' : 'code' }); sendOldLaps(); prefsSync(); openAccount(r.code); }
  catch (e) { if (gCred && /Google/.test(e.message)) { gCred = null; openAccount(); } $('handleMsg').textContent = e.message; } // Google's confirmation lasts an hour: after that, press its button again
};
$('codeGo').onclick = async () => { try { await account.signIn($('handleIn').value.trim(), $('codeIn').value.trim()); sendOldLaps(); prefsSync(); openAccount(); } catch (e) { $('handleMsg').textContent = e.message; } };
$('accDone').onclick = () => show($('s-account').dataset.back || 'menu');
$('accLeave').onclick = () => { account.signOut(); record.signedOut(); openAccount(); };

// single player: circuit and options
// Assists, one by one, as the official game's Assists screen has them. steer: the steering is steadied (torcsCar.js steady,
// keySteer); brake: how early the car brakes for corners (BRAKE_AST: pace of the game's own driver it copies, lower means earlier;
// 1 brakes only where a clean lap itself brakes, so it costs a driver who brakes properly nothing, tools/circuits/level-feel.mjs);
// abs, tc: TORCS's own anti-lock brakes and traction control (human.js); back: a stuck or lost car is put back on the road by
// itself; grass: grass is easy to drive over. AST_PRESET: the room rules a host can set for everybody, and where a saved
// driving level of the old settings (Beginner, Standard, Pro) is carried over to.
const AST_PRESET = { beginner: { steer: 1, brake: 3, abs: 1, tc: 1, back: 1, grass: 1 }, standard: { steer: 1, brake: 1, abs: 1, tc: 1, back: 0, grass: 0 }, pro: { steer: 0, brake: 0, abs: 1, tc: 1, back: 0, grass: 0 } };
// Driving proficiency, as the official game's: a shortcut that sets every assist at once (and the racing line); changing any one assist makes it Custom
const PROFICIENCY = [['beginner', 'Beginner', 1], ['standard', 'Intermediate', 1], ['pro', 'Pro', 0]];
const DRIVE = AST_PRESET;
const BRAKE_AST = [['Off', 0], ['Low', 1], ['Medium', 0.9], ['High', 0.82]];
const cleanAst = a => { const d = AST_PRESET.beginner, o = {}; for (const k in d) o[k] = a && Number.isInteger(a[k]) && a[k] >= 0 && a[k] <= (k === 'brake' ? 3 : 1) ? a[k] : d[k]; return o; };
const AI_LEVELS = { easy: ['Easy', 0.8], normal: ['Normal', 0.9], hard: ['Hard', 1], pro: ['Pro', 1] }; // an AI level's name, and its share of the rivals' full pace. Pro: the rivals have practised the circuit and the whole field is quick (pro.js, rivals.js)
// drive: someone who had switched both of the old assist settings off stays without help; everyone else starts at Beginner
const opts = { ghost: settings.get('ghost', true), tags: settings.get('tags', true), padView: settings.get('padView', false), line: settings.get('line', true), rivals: settings.get('rivals', PHONE ? 5 : 10), laps: settings.get('laps', 3), contact: settings.get('contact', true),
  ast: cleanAst(settings.get('ast', null) || AST_PRESET[settings.get('drive', '')] || (settings.get('brakeHelp', true) === false && settings.get('steer', 1) === 0 ? AST_PRESET.pro : AST_PRESET.beginner)),
  awd: (EIGHT || settings.get('awd', 1) === 0) ? 0 : 1, // all-wheel drive unless the player chose rear-wheel drive mirrors: settings.get('mirrors', true), apex: [0,2,4,6,8,10,12,15].includes(settings.get('apex', 4)) ? settings.get('apex', 4) : 4,
  level: AI_LEVELS[settings.get('level', 'normal')] ? settings.get('level', 'normal') : 'normal',
  keySens: [0, 1, 2, 3, 4].includes(settings.get('keySens', 2)) ? settings.get('keySens', 2) : 2, stickSens: [0, 1, 2, 3, 4].includes(settings.get('stickSens', 2)) ? settings.get('stickSens', 2) : 2 };
cams.apex = opts.apex;
if (Q.has('duel')) { opts.rivals = 1; opts.level = 'pro'; } /* ?duel: this visit's race is one on one against the quickest Pro car, whatever is saved */
const RIVAL_COUNTS = [0, 1, 5, 10], LAP_COUNTS = [3, 5, 10], LAP_MAX = 60; // Enter steps through the usual lengths; minus and plus set any length from 1 to LAP_MAX
const lapsText = n => n + (n === 1 ? ' lap' : ' laps');
// Steering sensitivity, five steps each, the middle one being TORCS's own setting. Keys: how fast the wheel turns while a
// key is held (times the stock rate: centre to full lock in 1.6, 1.15, 0.8, 0.57 and 0.4 s). Stick: the power its travel
// is raised to (half stick asks for 21, 28, 37, 45 and 53% of full lock; full stick stays between 91 and 96%).
const KEY_SENS = [['Very slow', 0.5], ['Slow', 0.7], ['Normal', 1], ['Fast', 1.4], ['Very fast', 2]], STICK_SENS = [['Very gentle', 2], ['Gentle', 1.6], ['Normal', 1.25], ['Sharp', 1], ['Very sharp', 0.8]];
// The driving level in force: the player's own, or in a room race the one its host set for everybody.
const roomAst = () => (mp && mp.racing && mp.drive && AST_PRESET[mp.drive] ? AST_PRESET[mp.drive] : null); // a room whose host set the assists for everybody
const astNow = () => roomAst() || opts.ast;
const astOn = a => ['steer', 'brake', 'abs', 'tc', 'back', 'grass'].filter(k => a[k]).length + (opts.line ? 1 : 0);
const profNow = () => { const a = astNow(), p = PROFICIENCY.find(([k, , line]) => Object.keys(AST_PRESET[k]).every(x => AST_PRESET[k][x] === a[x]) && (roomAst() || +opts.line === line)); return p ? p[1] : 'Custom'; };
// The rows of the Assists screen: the stored value (a number), its names in order, and what the row does
const AST_ROWS = [
  { k: 'prof', name: 'Driving proficiency', vals: ['Beginner', 'Intermediate', 'Pro'], help: 'Sets every assist below at once. Beginner: every assist on, and the car brakes early for corners. Intermediate: steadied steering, a late braking assist, anti-lock brakes and traction control. Pro: only anti-lock brakes and traction control. Change any one assist and it becomes Custom.' },
  { k: 'steer', name: 'Steering assist', vals: ['Off', 'On'], help: 'Turns the wheels only as far as the tyres can grip at your speed, and catches the car when it starts to slide.' },
  { k: 'brake', name: 'Braking assist', vals: ['Off', 'Low', 'Medium', 'High'], help: 'The car brakes for corners by itself. Low: only where a clean lap brakes. Medium: a little earlier. High: early, well before every corner. You can always brake sooner or harder yourself.' },
  { k: 'abs', name: 'Anti-lock brakes', vals: ['Off', 'On'], help: 'Stops the wheels locking when you brake hard, so the car still turns.' },
  { k: 'tc', name: 'Traction control', vals: ['Off', 'On'], help: 'Cuts the power when the rear wheels spin, so the car does not step out as you accelerate.' },
  { k: 'line', name: 'Racing line', vals: ['Off', 'On'], help: 'A line on the road that turns red where you are too fast for the corner ahead.' },
  { k: 'back', name: 'Back on the road', vals: ['Off', 'Automatic'], get help() { return `Automatic: when you are stuck, or off the road for a few seconds, the car is put back by itself. ${keyText('reset')} always does it by hand. Either way that lap does not count.`; } },
  { k: 'awd', name: 'Drive', vals: ['Rear (RWD)', 'All-wheel (AWD)'], help: 'Rear-wheel drive, as real F1 cars: faster, but the rear steps out if you are too hard on the throttle. All-wheel drive: more grip and control out of corners and on the grass, a little slower. Not part of the proficiency presets. Change it from the menu, not in the middle of a race.' },
  { k: 'grass', name: 'Grass and gravel', vals: ['Realistic', 'Forgiving'], help: 'Forgiving: grass grips almost like the road, so a mistake costs little. Realistic: grass is slippery, as on a real circuit.' }];
const astVal = k => k === 'prof' ? profNow() : k === 'line' ? (opts.line ? 'On' : 'Off') : k === 'awd' ? AST_ROWS.find(r => r.k === 'awd').vals[opts.awd] : AST_ROWS.find(r => r.k === k).vals[astNow()[k]];
// d: -1 / +1 for the arrows (they stop at the ends), 0 for Enter or a click on the row (it goes round)
function stepAst(k, d) {
  if (roomAst() || (EIGHT && k === 'awd')) return; const r = AST_ROWS.find(x => x.k === k), n = r.vals.length;
  if (k === 'prof') { const i = r.vals.indexOf(profNow()), j = d ? clamp((i < 0 ? (d > 0 ? -1 : n) : i) + d, 0, n - 1) : (i + 1) % n, [key, , line] = PROFICIENCY[j]; opts.ast = { ...AST_PRESET[key] }; opts.line = !!line; settings.set('line', opts.line); }
  else if (k === 'line') { opts.line = d ? d > 0 : !opts.line; settings.set('line', opts.line); }
  else if (k === 'awd') { const v = d ? clamp(opts.awd + d, 0, 1) : 1 - opts.awd; if (v !== opts.awd) { opts.awd = v; settings.set('awd', v); reloadCar(); } drawAst(); return; }
  else { const v = opts.ast[k]; opts.ast[k] = d ? clamp(v + d, 0, n - 1) : (v + 1) % n; }
  settings.set('ast', opts.ast); applyDrive(); drawAst();
}
function drawAst() {
  const list = $('assistList'); if (!list.firstChild) {
    list.innerHTML = AST_ROWS.map(r => `<button class="arow${r.k === 'prof' ? ' prof' : ''}" data-a="${r.k}"><b>${r.name}</b><span class="aval"><i data-d="-1" aria-label="Back">‹</i><em></em><i data-d="1" aria-label="Next">›</i></span></button>`).join('');
    const say = e => { const b = e.target.closest('.arow'); if (!b) return; const r = AST_ROWS.find(x => x.k === b.dataset.a); $('assistHelpName').textContent = r.name; $('assistHelpText').textContent = r.help; };
    list.addEventListener('focusin', say); list.addEventListener('mouseover', say);
    list.onclick = e => { const b = e.target.closest('.arow'), i = e.target.closest('[data-d]'); if (b && !b.disabled) stepAst(b.dataset.a, i ? +i.dataset.d : 0); };
  }
  if (!$('assistHelpText').textContent) $('assistHelpText').textContent = AST_ROWS[0].help;
  const room = !!roomAst();
  for (const b of list.querySelectorAll('.arow')) { b.querySelector('em').textContent = astVal(b.dataset.a); b.disabled = b.dataset.a === 'awd' ? !!(EIGHT || mp || settingsBack === 'pause') : room && b.dataset.a !== 'line'; }
  $('assistNote').textContent = room ? 'The host of this room has set the assists for everybody.' : '';
  optText();
}
const roomDrive = v => (v && v !== 'free' && DRIVE[v] ? v : '');
let warmT = 0;
// the note above the dials when the car is put back on the road, or may not be
function trackLimits() {
  const n = race.warn; rec.mark('limits', { t: +raceT.toFixed(3), n });
  if (n >= 4) { race.pen += 5; backNote(`Track limits: +5 s time penalty (${race.pen} s in all)`, 'pen'); }
  else backNote(n === 3 ? 'Track limits: warning 3 of 3, black and white flag' : `Track limits: warning ${n} of 3`, n === 3 ? 'flag' : 'warn');
}
function backNote(text, kind) { $('backTag').className = kind || ''; $('backTag').textContent = text; $('backTag').classList.remove('hidden'); backT = raceT + 2.2; }
const applyDrive = () => { if (S && S.tc) S.tc.easyGrass(!!astNow().grass); };
const applySens = () => { if (S && S.tc) S.tc.setSens(KEY_SENS[opts.keySens][1], STICK_SENS[opts.stickSens][1]); };
// The two sensitivities follow the player's handle: saved with it when changed, and fetched by a browser that signs in.
// Of this browser's and the handle's, the one changed last wins.
let prefsT = 0;
const prefsNow = () => ({ keySens: opts.keySens, stickSens: opts.stickSens, paint: paintsText(), at: settings.get('prefsAt', 0) });
function setSens(k) { opts[k] = (opts[k] + 1) % 5; settings.set(k, opts[k]); settings.set('prefsAt', Date.now()); applySens(); clearTimeout(prefsT); prefsT = setTimeout(() => account.prefs(prefsNow()), 1200); }
async function prefsSync() {
  const r = await account.prefs(); if (!r) return;
  const p = r.prefs, mine = settings.get('prefsAt', 0), good = v => [0, 1, 2, 3, 4].includes(v);
  if (p && p.at > mine && good(p.keySens) && good(p.stickSens)) { opts.keySens = p.keySens; opts.stickSens = p.stickSens; settings.set('keySens', p.keySens); settings.set('stickSens', p.stickSens); settings.set('prefsAt', p.at); applySens(); optText();
    if (cleanPaints(p.paint) !== null) { // the paints kept with the handle are newer: take them, and repaint the car if it is here already
      paints.clear(); for (const e of p.paint.split(';').filter(Boolean)) paints.set(...e.split('=')); settings.set('paint', p.paint);
      if (view) wear(view, carId); if (state === 'team') { if (teamView && teamView !== view) wear(teamView, teamPick); drawPaint(); }
    }
  }
  else if (mine > ((p && p.at) || 0)) account.prefs(prefsNow());
}
const TEAMS = ['ferrari', 'mclaren', 'mercedes', 'red-bull-racing', 'aston-martin', 'alpine', 'williams', 'racing-bulls', 'haas', 'audi', 'cadillac'];
const teamName = id => id.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ').replace('Mclaren', 'McLaren');
let carId = TEAMS.includes(Q.get('car') || settings.get('car', 'ferrari')) ? (Q.get('car') || settings.get('car', 'ferrari')) : 'ferrari';
if (cleanPaint(Q.get('paint'))) paints.set(carId, Q.get('paint')); // ?paint=00a19b.101010.ff2d8d.0: a paint for this visit only, for pictures and checks
// Cars already loaded, kept so that looking through the teams twice does not load anything twice.
const carViews = new Map(), carLoading = new Map(), carPct = new Map(); // carPct: how much of a car's file has arrived, 0..1, while it is on its way
async function fetchCar(id) {
  const url = '/cars/' + id + '.glb', had = THREE.Cache.get('file:' + url); if (had) return had; // the start-up download already has it
  try {
    const size = (await sizes())[url], r = await fetch(url); if (!r.ok || !r.body) return null;
    const total = size || +r.headers.get('content-length') || 0, rd = r.body.getReader(), parts = []; let got = 0; carPct.set(id, 0);
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; carPct.set(id, total ? Math.min(1, got / total) : 0); }
    carPct.set(id, 1); return await new Blob(parts).arrayBuffer();
  } catch { return null; } // loadCar then fetches it itself
}
const getCar = async id => carViews.get(id) || (carLoading.has(id) ? carLoading.get(id) : carLoading.set(id, fetchCar(id).then(buf => loadCar(id, buf || undefined)).then(v => (carViews.set(id, v), carPct.delete(id), v))).get(id));
let teams = [], studio = null, teamPick = null, teamView = null, teamTimer = 0, teamSeq = 0, teamHover = 0;
async function loadTeams() {
  try { teams = await (await fetch('/teams.json')).json(); } catch { teams = []; }
  if (!teams.length) teams = TEAMS.map(id => ({ id, name: teamName(id), word: teamName(id), fullName: teamName(id), colour: '#e8112d' }));
}
const teamOf = id => teams.find(t => t.id === id) || teams[0];
// Team select: the car side-on in a room in the team's colour, the teams in a row along the bottom.
// Moving along the row shows that team's car; Enter or a click takes it; Esc goes back with the car you had.
let teamFrom = 'setup'; // the screen Team Select goes back to
function openTeam(from = 'setup') {
  if (busy) return;
  teamFrom = from;
  draftPaint = new Map();
  paintPanel(false);
  turnAngle = 0;
  dropRivals(); // the cars on the grid depend on which team the player takes
  if (!studio) studio = makeStudio();
  const row = $('teamRow');
  if (!row.children.length) for (const t of teams) {
    const b = document.createElement('button'); b.dataset.team = t.id; b.style.setProperty('--c', t.colour); b.innerHTML = `<img src="/teams/${t.id}.png" alt=""><span>${t.name}</span><img class="miniCar" src="/team-cards/${t.id}.webp" alt="">`;
    // a pointer has to rest on a team for a moment: on its way to the paint panel it crosses other teams
    b.onfocus = () => { if (b.matches(':focus-visible')) previewTeam(t.id); };
    b.onclick = () => previewTeam(t.id); row.append(b);
  }
  for (const b of row.children) b.classList.toggle('sel', b.dataset.team === carId);
  teamPick = null; scenePass.scene = studio.scene; lens.uniforms.amt.value = 0; state = 'team'; previewTeam(carId); show('team');
}
function previewTeam(id) {
  if (busy || state !== 'team' || id === teamPick) return;
  turnStart=null;turnAngle=0; teamPick = id; const t = teamOf(id), seq = ++teamSeq, put = v => { if (teamView !== v && teamView !== view) bare(teamView); wear(v, id); studio.show(v, t, S.world.scene.environment); teamView = v; };
  drawPaint(true);
  $('s-team').style.setProperty('--teamAccent',t.colour);
  $('teamSave').querySelector('em').textContent = 'Select ' + t.name;
  $('teamSave').classList.toggle('longLabel', t.name.length > 9);
  for (const b of $('teamRow').children) {
    const active = b.dataset.team === id;
    b.classList.toggle('sel',active);
    b.setAttribute('aria-pressed',String(active));
    if (active) requestAnimationFrame(()=>{ if (state==='team' && teamPick===id) b.scrollIntoView({block:'nearest',inline:'nearest'}); });
  }
  $('teamLogo').src = '/teams/' + id + '.png'; $('teamName').textContent = t.name; $('teamFull').textContent = t.fullName === t.name ? '' : t.fullName;
  $('teamFacts').innerHTML = [['Car', t.car], ['Power unit', t.powerUnit], ['Base', t.base], ['First entry', t.firstEntry]].filter(f => f[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  clearTimeout(teamTimer);
  if (carViews.has(id)) return put(carViews.get(id));
  // Not loaded yet: the car on show stands in as a glowing shape in this team's colour (studio.js). The download starts
  // after a moment, in case the player is only passing over this team.
  studio.wait(t);
  teamTimer = setTimeout(async () => { const v = await getCar(id); if (seq === teamSeq && state === 'team') put(v); }, 170);
}
async function confirmTeam(id) {
  if (busy || state !== 'team' || !id || !carViews.has(id)) return;
  if (id !== carId) {
    busy = true;
    try { await loadCars(id); carId = id; settings.set('car', id); } finally { busy = false; }
  }
  if (draftPaint?.has(id)) {
    const paint = draftPaint.get(id);
    if(paint) paints.set(id,paint); else paints.delete(id);
    settings.set('paint',paintsText()); settings.set('prefsAt',Date.now());
    clearTimeout(prefsT); prefsT=setTimeout(()=>account.prefs(prefsNow()),1200);
  }
  closeTeam();
}
// Team Select draws its own room in place of the track. This puts the track back; show() calls it whichever way the
// screen is left (a race starting, the room closing), so no path can leave the room on screen.
function leaveTeam() {
  if (!studio || scenePass.scene !== studio.scene) return;
  draftPaint=null;
  if(view) wear(view,carId);
  clearTimeout(teamTimer); teamSeq++; studio.leave();
  clearTimeout(teamHover); if (teamView && teamView !== view) { bare(teamView); teamView.root.removeFromParent(); } teamView = null;
  S.world.scene.add(view.root, ghostView.root); scenePass.scene = S.world.scene;
  view.update(S.car, S.T, 0); // the room stood the car at its own middle: back to where it is on the track
}
// The paint panel on Team Select: for the team on show, a row of colours for each of that car's own colours (two or
// three; the first chip in a row is the car's own), sponsor logos on or off, and back to the team's colours.
const PAINT_CHIPS = ['e8112d', 'ff6400', 'ffd400', '3ccf4e', '00a19b', '1b4fd8', '7a1fd1', 'ff2d8d', 'f2f2f2', '8a8f98', '101010'], PAINT_ROWS = ['Main colour', 'Second colour', 'Third colour'];
function drawPaint(build) {
  const id = teamPick, zones = PAINT_ZONES[id] || [], p = (paintOf(id) || '...1').split('.');
  if (build) $('paintRows').innerHTML = zones.map((own, k) => `<div><span>${PAINT_ROWS[k]}</span><p>` + ['', ...PAINT_CHIPS].map(c => `<button aria-label="${PAINT_ROWS[k]} ${c || 'original'}" data-zone="${k}" data-c="${c}" style="--c:${c ? '#' + c : own}"${c ? '' : ' class="own" title="The team\'s own colour"'}></button>`).join('') + '</p></div>').join('');
  for (const b of $('paintRows').querySelectorAll('button')) b.classList.toggle('sel', b.dataset.c === p[+b.dataset.zone]);
  $('paintLogos').querySelector('b').textContent = p[3] === '1' ? 'On' : 'Off'; $('paintReset').disabled = !paintOf(id);
}
function setPaint(k, c) { // k = which of the car's colours (0, 1, 2), or 'logos', or 'reset'
  const id = teamPick, p = (paintOf(id) || '...1').split('.'); if (!id) return;
  if (k === 'reset') p.splice(0, 4, '', '', '', '1'); else if (k === 'logos') p[3] = p[3] === '1' ? '0' : '1'; else p[k] = c;
  draftPaint.set(id,cleanPaint(p.join('.')) || '');
  const v = carViews.get(id); if (v && (v === teamView || v === view)) wear(v, id);
  if (k === 'reset' && document.activeElement === $('paintReset')) $('paintLogos').focus(); // the button is about to switch off
  drawPaint();
}
$('paintRows').onclick = e => { const b = e.target.closest('button[data-zone]'); if (b) setPaint(+b.dataset.zone, b.dataset.c); };
$('paintLogos').onclick = () => setPaint('logos'); $('paintReset').onclick = () => setPaint('reset');
// Arrow keys inside the panel go chip to chip and row to row; down from its last row goes to the team on show (the
// nearest team button below may be another team, which would change the car being painted).
function paintKeys(code, at) {
  const rows = [...$('paintRows').querySelectorAll('p')].map(p => [...p.children]); rows.push([$('paintLogos'), $('paintReset'), $('paintDone')].filter(b => !b.disabled && b.offsetWidth));
  let r = rows.findIndex(l => l.includes(at)); if(r<0)return; let i=rows[r].indexOf(at);
  if (code === 'ArrowLeft') i--; else if (code === 'ArrowRight') i++; else if (code === 'ArrowUp') r--; else r++;
  if (r >= rows.length) { $('teamSave').focus(); return; }
  if (r < 0) return; const l = rows[r]; l[Math.max(0, Math.min(l.length - 1, i))].focus();
}
const cards=$('teamRow');
function cardEdges(){
  $('teamPrev').disabled=cards.scrollLeft<innerWidth*.006+2;
  $('teamNext').disabled=cards.scrollLeft+cards.clientWidth>=cards.scrollWidth-innerWidth*.006-2;
}
cards.onscroll=cardEdges;
new ResizeObserver(cardEdges).observe(cards);
for(const [id,direction] of [['teamPrev',-1],['teamNext',1]]) $(id).onclick=()=>{
  cards.scrollBy({left:direction*cards.clientWidth*.9,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
};
let turnAngle=0,turnStart=null;
const orbit = $('teamCar');
orbit.ondblclick=()=>turnAngle=0;
orbit.onpointerdown=e=>{orbit.setPointerCapture(e.pointerId);turnStart=[e.clientX,turnAngle];};
orbit.onpointermove=e=>{if(turnStart) turnAngle=turnStart[1]+(e.clientX-turnStart[0])*Math.PI*2/orbit.clientWidth;};
orbit.onlostpointercapture=()=>turnStart=null;
function paintPanel(on) {
  $('s-team').classList.toggle('painting',on);
  $('paintOpen').setAttribute('aria-expanded',String(on));
  $('paintOpen').textContent=on?'Teams':'Paint';
}
$('paintOpen').onclick=()=>paintPanel(!$('s-team').classList.contains('painting'));
$('paintDone').onclick=()=>{paintPanel(false);$('paintOpen').focus()};
$('teamSave').onclick=()=>confirmTeam(teamPick);
$('teamBack').onclick=()=>closeTeam();
function closeTeam() {
  if (busy) return;
  leaveTeam(); toGrid(); optText();
  if (teamFrom === 'menu') { show('menu'); document.querySelector('#menuList [data-go=team]').focus(); }
  else if (teamFrom === 'multi') { if (mp) mp.ws.send(JSON.stringify({ t: 'team', team: carId, paint: paintOf(carId) })); drawLobby(); show('multi'); $('mpTeam').focus(); }
  else { show('setup'); $('setupTiles').querySelector('[data-tile=team]').focus(); }
}
// The options, shown as tiles (race settings before a session, and Settings on the main menu). Enter on a tile changes it.
const next = (list, v) => list[(list.indexOf(v) + 1) % list.length], flip = k => { opts[k] = !opts[k]; settings.set(k, opts[k]); };
const ICON = { // drawn on a 24 x 24 grid
  team: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.500"/><path d="M12 14.500V21M9.700 11 3.500 9M14.300 11l6.200-2"/>',
  rivals: '<rect x="3" y="3" width="7" height="11" rx="2"/><rect x="14" y="6" width="7" height="11" rx="2"/><rect x="6" y="16" width="7" height="6" rx="2"/>',
  laps: '<path d="M5 3v18M5 4h13l-3 4.500 3 4.500H5"/>',
  level: '<path d="M4 20V14M10 20V10M16 20V6M21 20H3"/>',
  line: '<path d="M4 20c0-9 4-12 8-12s6-2 8-5" stroke-dasharray="3 3"/>',
  drive: '<path d="M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  assists: '<path d="M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  aSteer: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M3.500 10h6.500M14 10h6.500M12 14v7"/>',
  aBrake: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M5 5l2 2"/>',
  aAbs: '<circle cx="12" cy="12" r="9"/><text x="12" y="15.500" font-size="8" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">ABS</text>',
  aTc: '<circle cx="12" cy="12" r="9"/><text x="12" y="15.500" font-size="8" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">TC</text>',
  aBack: '<path d="M4 12a8 8 0 1 0 3-6.200"/><path d="M4 4v4.500h4.500"/>',
  aGrass: '<path d="M3 20h18M6 20c0-4 1-7 2-9M10 20c0-5 1-9 3-12M15 20c0-3 1-6 3-8"/>',
  more: '<circle cx="5" cy="12" r="1.600"/><circle cx="12" cy="12" r="1.600"/><circle cx="19" cy="12" r="1.600"/>',
  ghost: '<path d="M5 21V11a7 7 0 0 1 14 0v10l-2.300-2-2.400 2-2.300-2-2.300 2-2.400-2z"/><circle cx="9.500" cy="11" r="1"/><circle cx="14.500" cy="11" r="1"/>',
  camera: '<rect x="3" y="7" width="13" height="10" rx="2"/><path d="m16 11 5-3v8l-5-3z"/>',
  map: '<path d="M6 20c-3-4 1-8 5-8s6-2 5-5-5-3-7-1"/><circle cx="6" cy="20" r="1.500"/><circle cx="9" cy="6" r="1.500"/>',
  dash: '<path d="M3.500 16a8.500 8.500 0 1 1 17 0"/><path d="M12 16l4.500-5"/><circle cx="12" cy="16" r="1.400"/>',
  sound: '<path d="M4 10v4h4l5 4V6l-5 4zM16.500 9a4 4 0 0 1 0 6M18.800 6.500a7.500 7.500 0 0 1 0 11"/>',
  gfx: '<rect x="3" y="5" width="18" height="12" rx="1.500"/><path d="M8 21h8M12 17v4M6.500 14l3.500-4 2.500 3 1.500-2 3.500 3"/>',
  contact: '<rect x="3" y="5" width="11" height="11" rx="2"/><rect x="10" y="9" width="11" height="11" rx="2"/>',
  tags: '<path d="M4 5h16v9H13l-1 3-1-3H4z"/><path d="M8 9.500h8"/>',
  mirrors: '<rect x="3" y="7" width="8" height="5" rx="1.500"/><rect x="13" y="7" width="8" height="5" rx="1.500"/><path d="M7 12v5M17 12v5"/>',
  apex: '<path d="M4 19c4 0 6-2 8-6s4-7 8-7"/><circle cx="12" cy="13" r="1.600"/>',
  padView: '<path d="M7 7h10c3 0 4.500 2 5 5l.800 4.500c.400 2.500-2 3.500-3.600 1.600L17 16H7l-2.200 2.100C3.200 20 .800 19 1.200 16.500L2 12c.500-3 2-5 5-5z"/><path d="M7 10.500v3M5.500 12h3"/><circle cx="16.500" cy="12" r="1"/>',
  keySens: '<rect x="2.500" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M10 10h1M14 10h1M18 10h0M7 14h10"/>',
  keys: '<rect x="2.500" y="6" width="19" height="12" rx="2"/><path d="M6 10h3M11 10h2M15 10h3M6 14h3M11 14h7"/>',
  stickSens: '<circle cx="12" cy="6" r="3"/><path d="M12 9v7M5 20a7 4 0 0 1 14 0z"/>'
};
const TILES = {
  team: { name: 'Team', value: () => teamName(carId), help: 'Choose the car you drive. Every car drives the same.', go: () => openTeam() },
  rivals: { name: 'Opponents', value: () => opts.rivals === 1 ? 'One on one' : opts.rivals ? opts.rivals + ' cars' : 'Off', help: 'Race other cars from the back of the grid, one on one against the quickest of them, or drive alone against the clock.', go: () => { opts.rivals = next(RIVAL_COUNTS, opts.rivals); settings.set('rivals', opts.rivals); } },
  level: { name: 'Opponents\' level', value: () => AI_LEVELS[opts.level][0], help: 'How fast the other cars drive. Easy is about a fifth slower than Hard. Pro: every car knows the circuit by heart and races you for every corner. On Harbor Ring it drives the quickest lap a search of tens of thousands of tries could find, in the same car as yours; on some other circuits its car is lighter than yours, with more grip.', go: () => { opts.level = next(Object.keys(AI_LEVELS), opts.level); settings.set('level', opts.level); applyLevel(); } }, // takes effect at once, also in the middle of a race
  laps: { name: 'Race length', value: () => lapsText(opts.laps), help: 'How long a race against opponents lasts. Enter: 3, 5 or 10 laps. Minus and plus: any number, one lap at a time.', go: () => { opts.laps = next(LAP_COUNTS, opts.laps); settings.set('laps', opts.laps); }, step: d => { opts.laps = clamp(opts.laps + d, 1, LAP_MAX); settings.set('laps', opts.laps); } },
  assists: { name: 'Assists', value: () => roomAst() ? 'Set by the host' : profNow(), help: 'Driving proficiency, and each assist on its own: steering, braking, anti-lock brakes, traction control, racing line, back on the road and grass.', go: () => { $('s-assists').dataset.back = state; show('assists'); drawAst(); $('assistList').firstElementChild.focus(); } },
  gfx: { name: 'Graphics', value: () => GFX[gfx], help: 'Auto: the game lowers the picture by itself when it runs slowly: first the sharpness, then edge smoothing, shadows and distant scenery. High: only the sharpness is lowered. Low: the plainest picture from the start, for slow computers.', go: () => { gfx = gfx === 'auto' ? 'low' : gfx === 'low' ? 'high' : 'auto'; settings.set('gfx', gfx); level = gfx === 'low' ? STEPS.length - 1 : Math.min(level, topStep()); perf.bad = []; perf.good = 0; applyStep(); } },
  more: { name: 'More settings', value: () => 'Steering feel, contact, ghost, names', help: 'Keyboard and stick sensitivity, contact between cars, ghost car, names over cars.', go: () => show('more') },
  line: { name: 'Racing line', value: () => opts.line ? 'On' : 'Off', help: 'A line on the road that turns red where you are too fast for the corner ahead.', go: () => flip('line') },
  mirrors: { name: 'Mirrors', value: () => opts.mirrors ? 'On' : 'Off', help: 'The car\'s mirrors show the road behind you in the cockpit and TV pod views. Off on phones and on the lowest graphics steps.', go: () => flip('mirrors') },
  apex: { name: 'Look to apex', value: () => String(opts.apex), help: 'In the cockpit view, how far your eyes turn into the corner ahead: 0 = straight ahead, 15 = the most. The real game starts at 4.', go: () => { opts.apex = next([0, 2, 4, 6, 8, 10, 12, 15], opts.apex); settings.set('apex', opts.apex); cams.apex = opts.apex; } },
  tags: { name: 'Names over cars', value: () => opts.tags ? 'On' : 'Off', help: 'Each other car\'s driver and distance on a small tag over it, and an arrow for a car close behind or beside you.', go: () => flip('tags') },
  padView: { name: 'Controller on screen', value: () => opts.padView ? 'On' : 'Off', help: 'A small picture of your controller in the race that lights up as you press it. For recording a video.', go: () => flip('padView') },
  ghost: { name: 'Ghost car', value: () => opts.ghost ? 'Your best lap' : 'Off', help: 'A see-through car driving your best lap, when you drive alone.', go: () => flip('ghost') },
  camera: { name: 'Camera', value: () => CAMS[camIdx].name, get help() { return `Where you watch from. ${keyText('camera')} changes it while driving.`; }, go: () => nextCamera() },
  map: { name: 'Track map', value: () => MAPS[mapKind], get help() { return `The mini-map shows the road close round your car; the full map shows the whole lap. ${keyText('map')} changes it while driving.`; }, go: () => nextMap() },
  dash: { name: 'Dash', value: () => DASH[dashKind], help: 'How the speed, gear and revs are shown at the bottom of the screen. Classic: a bar of revs over speed, gear and rpm. Round: a ring of revs, the gear in the middle and a round speed gauge.', go: () => nextDash() },
  sound: { name: 'Sound', value: () => soundOn ? 'On' : 'Off', help: 'Engine sound and the start beeps.', go: () => toggleSound() },
  keySens: { name: 'Keyboard steering', value: () => KEY_SENS[opts.keySens][0], help: 'How quickly the car turns harder while you hold a steering key. Slower is calmer; faster reacts sooner.', go: () => setSens('keySens') },
  stickSens: { name: 'Stick steering', value: () => STICK_SENS[opts.stickSens][0], help: 'How much the car turns for a small push of the stick. Gentle is steadier on the straights; sharp turns in sooner.', go: () => setSens('stickSens') },
  keys: { name: 'Keys', value: () => isDefault() ? 'Default keys' : 'Your own keys', help: 'Choose your own keys for driving: throttle, brake, steering, camera and more.', go: () => { $('s-keys').dataset.back = 'more'; openKeys(); } },
  contact: { name: 'Contact between cars', value: () => opts.contact ? 'On' : 'Off', help: 'On: cars bump and push each other. Off: they pass through each other. There is no damage either way.', go: () => flip('contact') }
};
const STEPPER = '<span class="step"><i data-step="-1" aria-label="One less">−</i><i data-step="1" aria-label="One more">+</i></span>'; // minus and plus on a tile whose value is a number
function drawTiles(holder, ids) {
  holder.innerHTML = ids.map(id => { const t = TILES[id]; return `<button class="tile" data-tile="${id}"${t.locked ? ' disabled' : ''}><b>${t.name}</b><em></em>${t.step ? STEPPER : ''}<p>${t.help}</p><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[id]}</svg></button>`; }).join('');
  // one help line under the tiles for the tile pointed at, in place of a hidden line in every tile (that one took room and made every tile as tall as the longest help)
  let help = holder.nextElementSibling; if (!help || !help.classList.contains('tileHelp')) { help = document.createElement('p'); help.className = 'tileHelp'; holder.after(help); }
  const say = e => { const b = e.target.closest('.tile[data-tile]'); if (b && holder.contains(b)) help.textContent = TILES[b.dataset.tile].help; };
  holder.addEventListener('focusin', say); holder.addEventListener('mouseover', say);
  holder.onclick = e => { const b = e.target.closest('.tile'), st = e.target.closest('[data-step]'); if (!b || b.disabled) return; if (st) TILES[b.dataset.tile].step(+st.dataset.step); else TILES[b.dataset.tile].go(); optText(); };
}
// write every tile's current value (and the Start tile's line) again
const optText = () => {
  for (const b of document.querySelectorAll('.tile[data-tile]')) { const t = TILES[b.dataset.tile]; b.querySelector('em').textContent = t.value(); b.querySelector('p').textContent = t.help; } // two tiles' help names a key the player may have changed
  keyList();
  $('startSub').textContent = opts.rivals ? `Race · ${lapsText(opts.laps)} · ${opts.rivals === 1 ? 'one on one' : opts.rivals + ' opponents'} · ${AI_LEVELS[opts.level][0]}` : 'Alone against the clock';
};
drawTiles($('setupTiles'), ['assists', 'team', 'rivals', 'level', 'laps']);
drawTiles($('settingsTiles'), ['assists', 'camera', 'map', 'dash', 'gfx', 'sound', 'more']);
drawTiles($('moreTiles'), PHONE ? ['apex', 'contact', 'ghost', 'tags'] : ['keySens', 'stickSens', 'mirrors', 'apex', 'contact', 'ghost', 'tags', 'padView', 'keys']); // a phone has no keys, stick or mirrors
function openSetup() { $('setupWhere').textContent = [S.c.fullName || S.c.name, teamName(carId)].join(' · '); optText(); show('setup'); }
let pick = null;
function circuitButtons(holder, onPick) {
  holder.innerHTML = '';
  for (const c of circuits) {
    const b = document.createElement('button'); b.innerHTML = `<b>${c.name || c.id}</b><span>${c.country || ''}</span>`;
    b.onfocus = b.onmouseenter = () => onPick(c, b); b.onclick = () => { onPick(c, b); holder.dataset.enter && $(holder.dataset.enter).focus(); };
    c.id === (pick || S.c).id && b.classList.add('sel'); holder.append(b);
  }
}
// A strip with more cards than the window is wide scrolls sideways: the mouse wheel moves it, and the side that has
// more cards fades out (--fl and --fr in style.css) so it is plain there are more.
function stripEdges(h) {
  const edges = () => { h.style.setProperty('--fl', h.scrollLeft > 4 ? '56px' : '0px'); h.style.setProperty('--fr', h.scrollLeft < h.scrollWidth - h.clientWidth - 4 ? '56px' : '0px'); };
  if (!h.dataset.strip) { h.dataset.strip = 1; h.addEventListener('scroll', edges, { passive: true }); addEventListener('resize', edges); h.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && h.scrollWidth > h.clientWidth) { h.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false }); }
  requestAnimationFrame(edges); setTimeout(edges, 300);
}
// The single-player circuit screen: a strip of circuit cards along the bottom (country, name, outline), the chosen
// circuit's facts top left, its country in huge outlined letters, and the car side-on (cams.side).
// onLook(c, b): the card has the keyboard or the pointer; onPress(c, b): it was pressed. The room's strip only has onPress.
// Tabs above the strip (GROUPS) show one group of circuits at a time, or All (the strip then scrolls); it opens on the
// chosen circuit's group.
const CARD_LAND = { GB: 'UK', US: 'USA', AE: 'UAE' }, CARD_NAME = { cota: 'COTA', catalunya: 'Barcelona', spa: 'Spa' };
function circuitCards(holder, chosen, onLook, onPress) {
  holder.innerHTML = ''; stripEdges(holder);
  const list = [...circuits].sort((a, b) => groupOf(a) - groupOf(b) || GROUPS[groupOf(a)].ids.indexOf(a.id) - GROUPS[groupOf(b)].ids.indexOf(b.id));
  for (const c of list) {
    const b = document.createElement('button'); b.dataset.g = groupOf(c);
    b.innerHTML = `<b>${c.countryCode ? CARD_LAND[c.countryCode] || c.country : 'Test'}</b><span>${CARD_NAME[c.id] || c.name || c.id}</span><svg viewBox="0 0 120 50" aria-hidden="true"><path/></svg>`;
    b.onfocus = () => { if (onLook) onLook(c, b); cardInView(b); }; if (onLook && !PHONE) b.onmouseenter = () => onLook(c, b); b.onclick = () => onPress(c, b);
    c.id === chosen && b.classList.add('sel'); holder.append(b);
    circuitDef(c).then(() => b.querySelector('path').setAttribute('d', outline(c.def.pts, 120, 50, 5))).catch(() => { /* the card keeps its name without an outline */ });
  }
  let bar = $(holder.id + 'Tabs');
  if (!bar) { bar = document.createElement('div'); bar.id = holder.id + 'Tabs'; bar.className = 'ctabs'; bar.setAttribute('role', 'tablist'); holder.before(bar); }
  bar.innerHTML = `<button role="tab" data-g="-1">All<i>${list.length}</i></button>` + GROUPS.map((g, i) => `<button role="tab" data-g="${i}">${g.name}<i>${list.filter(c => groupOf(c) === i).length}</i></button>`).join('');
  for (const t of bar.children) t.onclick = () => cardGroup(holder, +t.dataset.g);
  const on = list.find(c => c.id === chosen);
  cardGroup(holder, on ? groupOf(on) : 0);
}
function cardGroup(holder, g) { // g: an index into GROUPS, or -1 for All
  for (const b of holder.children) b.hidden = g >= 0 && +b.dataset.g !== g;
  for (const t of $(holder.id + 'Tabs').children) { const on = +t.dataset.g === g; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); }
  tabRow($(holder.id + 'Tabs'));
  holder.scrollLeft = 0; holder.dispatchEvent(new Event('scroll')); fitScreen();
}
// The tabs share a row with the circuit screen's buttons: same height and line; in a narrow window they drop their
// counts, and if they still reach the buttons or the circuit's facts (a short window) they move up to a row of their own
// above the buttons. In a room they sit just above the cards.
function tabRow(bar) {
  const go = $('pickGo'); bar.classList.remove('tight', 'stack'); bar.style.bottom = '';
  if (PHONE && bar.id === 'mpCircuitsTabs') return;
  if (!go || !go.offsetParent || bar.parentElement !== go.parentElement) {
    const card = [...bar.nextElementSibling.children].find(b => !b.hidden); // the room: just above the cards
    if (card && card.offsetParent) bar.style.bottom = innerHeight - card.getBoundingClientRect().top + 8 + 'px';
    return;
  }
  bar.style.setProperty('--tabh', go.firstElementChild.getBoundingClientRect().height + 'px');
  const card = $('circuitCard').getBoundingClientRect(), box = () => bar.getBoundingClientRect();
  const hits = () => box().right > go.getBoundingClientRect().left - 16 || box().top < card.bottom + 8;
  if (hits()) bar.classList.add('tight'); if (!hits()) return;
  bar.classList.remove('tight'); bar.classList.add('stack'); // up a row, at the right, above the buttons
  if (box().left < card.right + 16) bar.classList.add('tight');
}
addEventListener('resize', () => { for (const id of ['circuitListTabs', 'mpCircuitsTabs']) if ($(id)) tabRow($(id)); });
function openSingle(keep) {
  pick = keep || S.c; circuitCards($('circuitList'), pick.id, pickCircuit, (c, b) => { pickCircuit(c, b); $('toSetup').focus(); });
  showCircuit(pick); show('single'); tabRow($('circuitListTabs'));
}
async function showCircuit(c) {
  await circuitDef(c);
  const T = c === S.c ? S.T : buildTrack(c.def), m = mapPath(T, 300, 150, 12), s = m.at(T.x[0], T.z[0]);
  c.lengthKm = c.lengthKm || T.len / 1000;
  if (c !== pick) return;
  trackPic($('circuitMap'), c.id, true);
  $('circuitPath').setAttribute('d', m.d); $('circuitStart').setAttribute('cx', s[0]); $('circuitStart').setAttribute('cy', s[1]);
  $('cName').textContent = c.fullName || c.name; $('cPlace').textContent = [c.city, c.country].filter(Boolean).join(', ');
  const big = $('pickCountry'), land = c.countryCode ? c.country : 'Test circuit'; big.textContent = land; big.style.setProperty('--n', land.length);
  const best = bestLap(c.id), facts = [['Turns', c.turns || '–'], ['Circuit length', `${c.lengthKm.toFixed(3)} km / ${(c.lengthKm * 0.621371).toFixed(3)} mi`], ['First Grand Prix', c.firstGrandPrix || '–'], ['Your best lap', best ? fmtLap(best) : 'No lap yet'], ['Leaderboard best', '<span id="cTop">…</span>']];
  $('cFacts').innerHTML = facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  // the fastest lap anyone has put on the shared board here, and whose it is
  let all = null; try { all = (await account.boards()).boards; } catch { all = null; } // one read covers every circuit's card
  const top = all && all[c.id]; if (c === pick && $('cTop')) $('cTop').textContent = !all ? 'Board not reachable' : top ? `${fmtLap(top.best)} · ${top.by || ''}` : 'No lap yet';
}
function pickCircuit(c, b) {
  if (pick === c) return; pick = c; if (globe && state === 'single') globe.aim(c.id);
  for (const q of b.parentElement.children) q.classList.toggle('sel', q === b);
  showCircuit(c);
}
async function swapCircuit(c) {
  if (busy) return; busy = true; loader.open(c.name || c.id, [c.city, c.country].filter(Boolean).join(', ') || 'Building the circuit');
  try { await wait(60); loader.stage(20, 'Building the circuit'); await wait(30); await openSession(c); await loader.settle(); settings.set('circuit', c.id); } finally { busy = false; loader.close(); }
}
$('toSetup').onclick = async () => { if (busy) return; if (pick !== S.c) await swapCircuit(pick); openSetup(); };
$('toBoard').onclick = () => openBoard(pick, 'single');
$('startRace').onclick = async () => { if (busy) return; await setupRivals(); startIntro(); };

// ── Story mode (story.js): six races of one season, told in a room between them ──
// A story race is an ordinary race against AI with the chapter's circuit, cars, laps, opponents' level and grid place.
// storyRun = the chapter being raced: { i, slot (grid place, 0 = pole), keep (the player's own race settings, put back
// when the story is left), place (where the player finished), ok (goal met), saidStart, saidLast, hudT, bigT }
let storyRun = null;
const STORY_KEEP = ['intro', 'lineup', 'grid', 'drive', 'pause', 'settings', 'more', 'assists', 'keys', 'controls', 'podium', 'results', 'replay'];
const storyRoom = makeStoryRoom({ race: i => storyRace(i), menu: () => show('menu') });
// then: what the room plays first (the lines after a race)
function openStory(then) {
  show('story'); menuRoom(); $('shade').className = 'menu';
  storyRoom.open(then);
}
async function storyRace(i) {
  if (busy) return;
  const ch = CHAPTERS[i], c = circuitOf(ch.circuit), s = storyRoom.state; if (!c) return;
  storyRun = { i, slot: startFor(s, i) - 1, keep: { rivals: opts.rivals, laps: opts.laps, level: opts.level, circuit: settings.get('circuit', '') }, place: 0, ok: false, saidStart: false, saidLast: false, hudT: 0, bigT: 0 };
  opts.rivals = ch.cars - 1; opts.laps = ch.laps; opts.level = levelFor(s, i);
  if (c !== S.c) await swapCircuit(c);
  await setupRivals(); startIntro();
}
function storyEnd() {
  const k = storyRun.keep; storyRun = null;
  Object.assign(opts, { rivals: k.rivals, laps: k.laps, level: k.level }); if (k.circuit) settings.set('circuit', k.circuit);
  $('storyBox').classList.add('hidden'); $('storyBig').classList.add('hidden'); $('s-intro').classList.remove('story'); $('storyCard').classList.add('hidden'); $('scFig').classList.add('hidden');
}
// the chapter card over the fly-over, in place of the circuit's name
function storyCard() {
  const on = !!storyRun; $('s-intro').classList.toggle('story', on); $('storyCard').classList.toggle('hidden', !on); $('scFig').classList.toggle('hidden', !on); if (!on) return;
  const ch = CHAPTERS[storyRun.i];
  $('scGp').textContent = ch.gp; $('scSub').textContent = `Chapter ${storyRun.i + 1} of ${CHAPTERS.length} · ${ch.part.split(' · ')[1]}`; $('scCh').textContent = 'What happened';
  $('scTxt').textContent = ch.card; $('scGoal').textContent = goalText(ch.goal);
}
function storyGrid() {
  const on = !!storyRun; $('storyBox').classList.toggle('hidden', !on); if (!on) return;
  $('radio').classList.remove('on'); // the last race's radio line is not carried onto this grid
  const ch = CHAPTERS[storyRun.i]; storyRun.saidStart = storyRun.saidLast = false; storyRun.hudT = 0; storyRun.place = 0; storyRun.ok = false;
  $('sbGoal').textContent = goalText(ch.goal); $('sbNow').textContent = ''; $('storyBox').className = '';
  $('storyBig').textContent = 'Goal: ' + goalText(ch.goal); $('storyBig').classList.remove('hidden'); storyRun.bigT = performance.now() + 4200;
}
// the engineer on the radio, as text where the team's radio shows
function storySay(text, now) { $('radio').textContent = CAST.mia.name.split(' ')[0] + ': “' + text + '”'; $('radio').classList.add('on'); capT = now + 4800; }
function storyHud(now) {
  if (!storyRun || !race || now - storyRun.hudT < 250) return; storyRun.hudT = now;
  const ch = CHAPTERS[storyRun.i], st = standings(), me = st.findIndex(e => e.me) + 1, goal = Math.min(ch.goal, ch.cars), ok = me <= goal;
  if (storyRun.bigT && now > storyRun.bigT) { $('storyBig').classList.add('hidden'); storyRun.bigT = 0; }
  if (after) return;
  $('sbNow').textContent = state === 'grid' ? `You start ${placeText(me)}` : ok ? `${placeText(me)} · on target` : `${placeText(me)} · ${me - goal} more to pass`;
  $('storyBox').className = state === 'grid' ? '' : ok ? 'ok' : 'no';
  if (state === 'drive' && !storyRun.saidStart && raceT > 2) { storyRun.saidStart = true; storySay(ch.radio.start, now); }
  if (state === 'drive' && !storyRun.saidLast && raceLaps() > 1 && race.crossings >= raceLaps()) { storyRun.saidLast = true; storySay(ch.radio.last, now); }
}
function storyJudge(place) { storyRun.place = place; storyRun.ok = judge(storyRoom.state, storyRun.i, place, true); }
// the result screen in a story race: who speaks, and which buttons
function storyShown() {
  const r = storyRun, ch = CHAPTERS[r.i], s = storyRoom.state, line = (r.ok ? ch.win : ch.miss)[0], easier = storyEasier(s, r.i);
  $('storyEasier').textContent = easier;
  const el = $('storyEnd'); el.className = r.ok ? 'ok' : 'no';
  $('seFig').src = CAST[line[0]].pic; $('seTag').textContent = (r.ok ? 'Goal met' : 'Goal missed') + ' · ' + goalText(ch.goal);
  $('seHead').textContent = r.ok ? (r.i === CHAPTERS.length - 1 ? 'Champion' : `Chapter ${r.i + 1} done`) : `You finished ${placeText(r.place)}`;
  $('seLine').textContent = CAST[line[0]].name.split(' ')[0] + ': “' + line[1] + '”';
  if (PHONE) setTimeout(() => el.scrollIntoView({ block: 'start' }), 60); // a phone's result scrolls: the story's part and its buttons in view
  return { again: false, 'story-next': r.ok, 'story-retry': !r.ok, 'story-easier': !r.ok && !!easier, menu: true };
}
function storyResult(what) {
  const r = storyRun; if (!r) return;
  if (what === 'story-retry') { startIntro(); return; }
  if (what === 'story-easier') { const s = storyRoom.state; s.ease[r.i] = (s.ease[r.i] || 0) + 1; storySave(s); opts.level = levelFor(s, r.i); r.slot = startFor(s, r.i) - 1; applyLevel().then(startIntro); return; }
  // the goal met: back to the room, where the rest of the team has its say (and maybe a question from the press), then the next chapter
  const ch = CHAPTERS[r.i], last = r.i === CHAPTERS.length - 1, lines = [...ch.win.slice(1)];
  if (ch.ask) lines.push([ch.ask.who, ch.ask.text, null, ch.ask]);
  toGrid(); openStory(() => storyRoom.scene(lines.length ? lines : ch.win, last ? null : () => storyRoom.scene(CHAPTERS[r.i + 1].scene)));
}

// ── the other cars in a race (rivals.js): one per other team, in the order of TEAMS ──
// How hard the rivals drive (AI_LEVELS): in a race against AI the player's own setting, in a private room what the host
// chose for the room. Quick Match assigns each driver a pace of its own.
const aiLevel = () => mp && mp.racing && !mp.open && AI_LEVELS[mp.level] ? mp.level : opts.level;
// Give the rivals their level. Pro needs the circuit's practised plan (pro.js), fetched the first time it is asked for;
// a circuit that has none is driven as on Hard.
async function applyLevel() {
  const s = S, rv = s && s.rivals; if (!rv) return;
  if (aiLevel() === 'pro' && !rv.human && s.pro === undefined) s.pro = await loadPro(s.T, s.c.id);
  if (S !== s || s.rivals !== rv) return;
  const lv = aiLevel(); rv.level = rv.mixed ? 1 : AI_LEVELS[lv][1]; rv.setPro(lv === 'pro' && !rv.human ? s.pro || null : null);
}
async function setupRivals() {
  const ids = opts.rivals ? TEAMS.filter(t => t !== carId).slice(0, opts.rivals) : [];
  if (S.rivals && S.rivals.key === ids.join()) { await applyLevel(); return; } // the same cars are already here
  dropRivals(); if (!ids.length) { toGrid(); return; }
  busy = true; loader.open('Race', `Bringing ${ids.length} cars to the grid`);
  try {
    await wait(60);
    // the drivers' suits for the starting grid screen come down beside the cars, counted on the bar (uncounted, the bar sat
    // at 86% while they came: 8 MB on a first race)
    const need = [...ids.filter(id => !carViews.has(id)).map(id => '/cars/' + id + '.glb'), ...(mp ? [] : figureFiles([...ids, carId]))]; if (need.length) await loader.download(need);
    if (!mp) preloadLineup([...ids, carId]).catch(() => {});
    const [rv, views] = await Promise.all([makeRivals(S.T, CAR.runoff, S.line, ids), Promise.all(ids.map(getCar))]);
    $('miniRivals').innerHTML = ''; dressRivals(rv, views);
    rv.key = ids.join(); rv.laps = opts.laps; S.rivals = rv; S.everyone = [S.tc, ...rv.list.map(r => r.tc)]; await applyLevel(); toGrid();
    await loader.settle(); loader.release();
  } finally { busy = false; loader.close(); }
}
// give each rival its car in the scene and its dot on the map
function dressRivals(rv, views) {
  rv.list.forEach((r, k) => {
    r.view = views[k]; r.team = teamOf(r.id); r.R = Object.create(r.car); S.world.scene.add(r.view.root);
    r.dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); r.dot.setAttribute('r', 3.6); r.dot.setAttribute('fill', r.team.colour); $('miniRivals').append(r.dot);
  });
}
function dropRivals() { if (!S || !S.rivals) return; for (const r of S.rivals.list) r.view.root.removeFromParent(); $('miniRivals').innerHTML = ''; S.rivals = null; }
// Everyone in the race, leader first. dist = metres raced; finish = the time a car completed the race, 0 if it has not.
function standings() {
  const all = [], T = S.T;
  if (S.rivals) for (const r of S.rivals.list) all.push({ team: r.team, name: r.name, dist: raceDistance(T, r.crossings, r.car.s), finish: r.finish, v: r.car.vx, bot: true, view: r.view });
  if (mp && mp.racing) for (const r of mp.remotes.values()) all.push({ team: r.team, name: r.name, dist: raceDistance(T, r.crossings, r.s), finish: mp.finish.get(r.id) || 0, v: r.car.vx, bot: r.bot, view: r.view, out: r.out || (mp.dnf && mp.dnf.has(r.id) ? 'dnf' : ''), lost: !r.out && !!r.last && clock() + mp.offset - r.last[13] > 1500 });
  const back = race.crossings > 0 && lapQ === 0 && S.car.s > T.len * 0.75 ? T.len : 0; // the player has backed over the line: behind it, not a lap ahead
  if (!(mp && mp.watching)) all.push({ me: true, team: teamOf(carId), dist: raceDistance(T, race.crossings, S.car.s) - back, finish: race.finish, v: S.car.vx, view, out: after && after.why !== 'finish' ? after.why : '' });
  // finishers by their time, then the cars still racing by distance, then those who retired or ran out of time
  const rank = e => e.finish ? 0 : e.out ? 2 : 1;
  return all.sort((a, b) => rank(a) - rank(b) || (a.finish && b.finish ? a.finish - b.finish : b.dist - a.dist));
}
const raceLaps = () => mp && mp.racing ? mp.laps : opts.laps;
const who = e => (e.me ? (mp && mp.racing ? myRoomName() : account.me ? account.me.handle : e.team.driver || e.team.name) : e.name || e.team.driver || e.team.name); // the player's own row carries the handle; another player's, their name
// The tower top left, as in the official game: the two cars ahead, the player, the two behind, with each one's gap to the player.
// The big screens beside the track (buildings.js), redrawn four times a second while the player is on the track: the
// race's order and gaps (as the tower reckons them) and the lap, or, driving alone, the lap clock and the player's times.
let screenAt = 0;
function drawLiveScreen(now) {
  const t = liveScreen.tex; if (!t || !S || now - screenAt < 250) return; screenAt = now;
  const d = { online: onlineNow.n || 0 }, laps = raceLaps();
  if (race) {
    const st = standings(), lead = st[0];
    d.rows = st.slice(0, 6).map((e, k) => ({ pos: k + 1, code: code3(e), colour: e.team.colour, me: !!e.me, gap: e.out ? 'OUT' : k === 0 ? (e.finish ? 'FINISH' : 'LEADER') : e.finish && lead.finish ? '+' + (e.finish - lead.finish).toFixed(3) : lead.dist - e.dist > S.T.len ? '+' + Math.floor((lead.dist - e.dist) / S.T.len) + ' LAP' : '+' + (Math.max(0, lead.dist - e.dist) / 55).toFixed(3) }));
    if (race.finish || (lead && lead.finish)) Object.assign(d, { label: 'FINISH', value: 'FLAG', sub: S.c.name.toUpperCase() });
    else Object.assign(d, { label: 'LAP', value: clamp(race.crossings, 1, laps) + ' / ' + laps, sub: S.c.name.toUpperCase() });
  } else {
    d.rows = [['BEST', $('bestT').textContent], ['LAST', $('lastT').textContent], ['OPTIMAL', $('optT').textContent]].filter(r => r[1] && r[1] !== '–').map(([k, v], i) => ({ pos: '', code: k, gap: v.replace(/^0:/, ''), colour: i ? '#9fb0c8' : '#b04cff' }));
    Object.assign(d, { label: 'LAP TIME', value: $('lapT').textContent, sub: S.c.name.toUpperCase() });
  }
  drawScreen(t.image.getContext('2d'), t.image.width, t.image.height, d); t.needsUpdate = true;
}
function drawTower() {
  const st = standings(), me = st.findIndex(e => e.me), n = st.length, from = clamp(me - 2, 0, Math.max(0, n - 5));
  const lap = me < 0 ? (st[0] ? Math.floor(st[0].dist / S.T.len) + 1 : 1) : race.crossings; // a spectator: the leader's lap
  $('posT').textContent = me < 0 ? '–' : `${me + 1} / ${n}`; $('towerLap').innerHTML = `Lap <b>${clamp(lap, 1, raceLaps())}</b> / ${raceLaps()}`;
  // each row's time behind the leader, as on a timing screen
  $('towerRows').innerHTML = st.slice(from, from + 5).map((e, k) => { const gap = Math.max(0, st[0].dist - e.dist) / 55; // at a typical lap speed of 55 m/s, so a car crawling through a hairpin does not show a huge gap
    return `<li${e.me ? ' class="me"' : e.lost || e.out ? ' class="lost"' : ''}><i>${from + k + 1}</i><img src="/teams/${e.team.id}.png" alt=""><b>${who(e).toUpperCase()}</b>${e.out ? '<span>out</span>' : e.finish ? '<span>finished</span>' : e.lost ? '<span>no signal</span>' : state === 'grid' ? '' : `<span>${from + k === 0 ? '–:––.–––' : '+' + gap.toFixed(3)}</span>`}</li>`; }).join(''); // no gaps while everyone is standing on the grid
  if (mp && mp.racing) mpNet();
}
// The chequered flag. The player's part of the race is run, but the session carries on: the car drives its slow-down lap
// by itself while a trackside camera follows it past (as the official game cuts to TV pictures), then the result is shown.
// In a room the player then watches the cars still racing, until the race is over for everyone.
// after = what the player is doing once out of the race: { why: 'finish' | 'retire' | 'dnf', t: seconds since, spot: where
// the trackside camera stands, rest: the cars that still touch each other, watch: the car being followed }
const MOMENT = 5.5;
function finishRace() {
  race.finish = raceT + race.pen; if (mp && mp.racing) mp.ws.send(JSON.stringify({ t: 'finish', time: +race.finish.toFixed(3) })); // the time penalties for track limits go on the race time
  const st = standings(), me = st.findIndex(e => e.me);
  if (storyRun) storyJudge(me + 1);
  rec.mark('finish', { t: +raceT.toFixed(3), place: me + 1, of: st.length, order: st.map(e => e.me ? 'YOU' : e.name || (e.team && e.team.driver) || '?') });
  stat('finish', { mode: playMode(), circuit: S.c.id, team: carId, time: +raceT.toFixed(3), n: me + 1 });
  pollRaceDone(); pollReady = true;
  bankDrive(); if (st.length > 1) record.add({ races: 1, wins: me === 0 ? 1 : 0, podiums: me < 3 ? 1 : 0, rooms: mp && mp.racing && mp.players.length > 1 ? 1 : 0 }); record.sync(); // a race needs someone to race: a run alone counts its laps and distance only
  for (const k in keys) keys[k] = false;
  after = { why: 'finish', t: 0, spot: finishSpot(), rest: S.everyone && S.rivals ? S.everyone.slice(1) : [], watch: null, snap: true };
  $('finishPlace').textContent = placeName(me) + ' of ' + st.length; $('finishTime').textContent = fmtLap(race.finish) + (race.pen ? ` (incl. ${race.pen} s penalty)` : '');
}
// where the trackside camera stands for the finish: 150 m up the road, on the side with more room, inside the barrier
function finishSpot() {
  const T = S.T, i = (S.car.idx + Math.round(150 / T.ds)) % T.N, side = !T.runL || T.runL[i] >= T.runR[i] ? 1 : -1, run = T.runL ? (side > 0 ? T.runL[i] : T.runR[i]) : 6, off = (T.halfW + clamp(run - 1.6, 0.4, 5)) * side;
  return { x: T.x[i] + T.nx[i] * off, y: T.y[i] + 2.3, z: T.z[i] + T.nz[i] * off };
}
function endAfter() { endPodium(); after = null; if (view) view.root.visible = true; $('miniCar').style.display = ''; $('hud').classList.remove('after', 'moment'); $('watchBar').classList.remove('on'); $('raceClock').classList.add('hidden'); }
const resultFocus = () => { const b = [...$('resultsList').children].find(q => !q.classList.contains('hidden')); if (b) b.focus(); }; // the keyboard starts on the result's own buttons, not on Save lap above them
let pollReady = false; // a race was finished since the results screen last opened: the build-next question may be asked
const toResults = () => { if (!(mp && mp.racing && !mp.over)) tapeOn = false; audio.quiet(); drawResults(); askSave(); show('results'); resultFocus(); if (pollReady) { pollReady = false; pollShow(resultFocus); } else pollHide(); if (!$('s-results').classList.contains('polled') && $('saveLap').classList.contains('hidden')) coffeeShow($('resultsList')); else coffeeHide(); }; // one ask at a time: the coffee strip only when neither the poll card nor Save lap is up
// A player with no handle and a clean lap here is asked, on the result, to put a name on it: one field, one button, and
// where the lap would stand on the circuit's leaderboard once that has been fetched. saved = what the result shows after
// the name is claimed, until the next race: the place, and the handle's code (the server gives it once).
let saved = null, askFor = null;
async function askSave() {
  const c = S.c, t = bestLap(c.id), where = c.name || c.id;
  $('savedLap').classList.toggle('hidden', !saved);
  if (saved) { $('savedLine').textContent = `Saved as ${saved.handle}.${saved.line}`; $('savedHow').textContent = 'This is your code. Write it down: it is the only way to use this name on another device, and it is shown once.' + (saved.google ? ' Or add Google to it under Player on the main menu.' : ''); $('savedCode').textContent = saved.code; }
  const ask = !account.me && t > 20 && !(mp && mp.watching); $('saveLap').classList.toggle('hidden', !ask); if (!ask) return;
  const nm = $('saveName'), room = cleanName(settings.get('name', '')).replace(/ /g, '_'); if (!nm.value && document.activeElement !== nm && room.length >= 3) nm.value = room;
  const line = rest => { $('saveLine').textContent = `Your best lap here is ${fmtLap(t)}. ${rest}`; };
  line(`Put a name on it to save it on the ${where} leaderboard.`);
  askFor = c; let data = null; try { data = await account.board(c.id); } catch { data = null; }
  if (askFor !== c || !data) return;
  const ahead = data.laps.filter(l => l.time < t).length;
  line(!data.of ? `It would be the first on the ${where} leaderboard. Put a name on it to save it.`
    : ahead < data.laps.length || data.of <= data.laps.length ? `It would be ${placeName(ahead)} of ${data.of + 1} on the ${where} leaderboard. Put a name on it to save it.`
    : `Put a name on it to save it on the ${where} leaderboard.`);
}
$('saveGo').onclick = async () => {
  const c = S.c, t = bestLap(c.id); $('saveMsg').textContent = '';
  try {
    const r = await account.claim($('saveName').value.trim()); stat('handle', { why: 'results' });
    const at = await account.lap(c.id, carId, t), cfg = await account.config(); sendOldLaps(); prefsSync(); menuPlayer();
    saved = { handle: r.handle, code: r.code, google: !!cfg.google, line: at ? ` You are ${placeName(at.place - 1)} of ${at.of} at ${c.name || c.id}.` : '' };
    askSave(); resultFocus();
  } catch (e) { $('saveMsg').textContent = e.message; }
};
// The cars a spectator can follow, in race order, those still racing first.
function watchList() {
  const L = [], T = S.T;
  if (S.rivals) for (const r of S.rivals.list) L.push({ key: r.bot, car: r.R, view: r.view, name: r.name || r.team.driver || r.team.name, done: !!r.finish, dist: raceDistance(T, r.crossings, r.car.s) });
  for (const r of mp.remotes.values()) if (!r.out && r.last) L.push({ key: r.id, car: r.car, view: r.view, name: r.name || r.team.driver || r.team.name, done: mp.finish.has(r.id), dist: raceDistance(T, r.crossings, r.s), far: true });
  return L.sort((x, y) => x.done - y.done || y.dist - x.dist);
}
function watchStep(d) { const a = after, L = watchList(); if (!a || !L.length) return; const i = L.findIndex(w => w.key === a.watch); a.watch = L[(Math.max(0, i) + d + L.length) % L.length].key; a.picked = true; a.snap = true; }
// the yellow tag that counts down once the first player has finished (rooms)
function clockText() {
  const m = mp, left = m && m.racing && m.endAt && !m.over ? Math.max(0, Math.ceil((m.endAt - (clock() + m.offset)) / 1000)) : -1, t = left < 0 ? '' : 'Race ends in ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  const el = $('raceClock'); if (el.textContent !== t) { el.textContent = t; el.classList.toggle('hidden', !t); $('resultsClock').textContent = t; }
}
// One frame once the player is out of the race: the finish shot, then (in a room) following another car. Returns the car the camera is on.
function afterFrame(car, T, dt) {
  const a = after, online = !!(mp && mp.racing), hudEl = $('hud'); a.t += dt;
  const moment = a.why === 'finish' && a.t < MOMENT;
  hudEl.classList.add('after'); hudEl.classList.toggle('moment', moment);
  if (moment) { cams.tv(a.spot, car, dt, a.snap); a.snap = false; return car; }
  if (!online || mp.over) { if (state === 'drive' && !a.podium) { a.podium = true; startPodium(); } if (!online) return car; }
  if (!a.quiet) { a.quiet = true; a.snap = true; audio.quiet(); }
  clockText();
  const L = watchList(); let w = L.find(x => x.key === a.watch);
  if (!w || (w.done && !a.wasDone && L.some(x => !x.done))) { w = L[0]; a.watch = w ? w.key : null; a.snap = true; a.picked = false; } // the car being followed has gone or has finished: on to one still racing
  if (!w) { $('watchBar').classList.remove('on'); cams.orbit(S.car, dt, 0); return car; }
  a.wasDone = w.done;
  if (w.far) locate(T, w.car.x, w.car.z, w.car.idx, w.car);
  const cam = CAMS.find(c => c.id === 'far-chase' && !c.rigid) || CAMS.find(c => !c.rigid) || CAMS[camIdx];
  cams.drive(cam, w.car, T, w.view, dt, a.snap); a.snap = false;
  const label = w.name + (w.done ? ' · finished' : ''); if ($('watchName').textContent !== label) $('watchName').textContent = label;
  $('watchBar').classList.add('on');
  return w.car;
}
// ── the award ceremony (podium.js): the first three, their cars parked in front, before the result. Enter skips it. ──
let podium = null, podiumSeq = 0;
async function startPodium() {
  const top = standings().filter(e => !e.out).slice(0, 3), seq = ++podiumSeq;
  if (!top.length || !top[0].finish || Q.has('nopodium')) return toResults();
  const making = makePodium(S.world.scene, S.T, S.world.sunDir, top, { title: 'Browser GP', place: S.c.name || S.c.id }).catch(() => null);
  const set = await Promise.race([making, wait(3000).then(() => null)]); // the driver's file is fetched when a race starts; if it is still not here, the result is shown without the ceremony
  const stale = seq !== podiumSeq || !after || !race;
  if (!set || stale) { making.then(late => { if (late) late.dispose(); }); if (!stale) toResults(); return; }
  podium = { set, top, first: top[0].finish, seated: [], shot: null };
  top.forEach((e, k) => { // each car is put on its mark, with the driver who is now on the podium taken out of it
    const p = set.spots[k], car = Object.assign(Object.create(S.car), { x: p.x, z: p.z, y: p.y + (S.car.y - S.T.y[S.car.idx] || 0), h: p.h, roll: 0, pitch: 0, vx: 0, vy: 0, delta: 0, ax: 0, ay: 0, idx: p.idx, wrot: [0, 0, 0, 0], wsteer: [0, 0, 0, 0], wz: [0, 0, 0, 0] });
    e.view.root.visible = true; e.view.update(car, S.T, 0);
    for (const name of ['driver', 'helmet']) { const o = e.view.root.getObjectByName(name); if (o && o.visible) { o.visible = false; podium.seated.push(o); } }
  });
  $('podiumPlace').textContent = S.c.fullName || S.c.name || S.c.id; audio.quiet(); show('podium');
}
function endPodium() { podiumSeq++; if (!podium) return; for (const o of podium.seated) o.visible = true; podium.set.dispose(); podium = null; }
// the card under a driver's close-up: place, name, team and time
function podiumCard(k) {
  const el = $('podiumCard'), e = k >= 0 ? podium.top[k] : null; el.classList.toggle('hidden', !e); if (!e) return;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  $('podiumN').textContent = k + 1; $('podiumName').textContent = who(e); $('podiumBar').style.background = e.team.colour;
  $('podiumTeam').textContent = e.team.name; $('podiumTime').textContent = k === 0 ? fmtLap(e.finish) : e.finish ? '+' + (e.finish - podium.first).toFixed(3) : '';
}
function drawResults() {
  const st = standings(), me = st.findIndex(e => e.me), first = st[0], online = !!(mp && mp.racing), live = online && !mp.over;
  const quick = online && !!mp.sched;
  $('resultsBox').classList.toggle('quick', quick);
  $('resultsBox').querySelector('h2').textContent = quick ? 'Quick Match' : 'Race result';
  $('resultsLine').textContent = me < 0 ? `You watched room ${mp ? mp.room : ''}` : st[me].out === 'retire' ? 'You retired from the race' : st[me].out ? 'You did not finish in time' : `You finished ${placeName(me)} of ${st.length} at ${S.c.name || S.c.id}`;
  // a car's time: the winner's in full, the rest behind it. A car that has not finished: a player retired or ran out of
  // time; an AI car is given the time it was on course for.
  const cell = (e, k) => e.finish ? (k === 0 ? fmtLap(e.finish) : '+' + (e.finish - first.finish).toFixed(3)) : e.out === 'retire' ? 'Retired' : e.out ? 'Did not finish' : live ? 'Still racing'
    : first.finish && (e.bot || !online) ? '+' + (Math.max(0, raceT - first.finish) + (raceLaps() * S.T.len - e.dist) / Math.max(30, e.v)).toFixed(3) : 'Did not finish';
  $('resultsTable').innerHTML = '<table><tr><th>Place</th><th>Driver</th><th>Team</th><th>Time</th></tr>' + st.map((e, k) =>
    `<tr${e.me ? ' class="me"' : ''}><td>${k + 1}</td><td><u style="background:${e.team.colour}"></u>${who(e)}${e.me ? ' (you)' : ''}${quick && e.bot ? '<small class="aidriver">AI</small>' : ''}</td><td>${e.team.name}</td><td>${cell(e, k)}${e.me && race && race.pen ? ` <small class="pen">incl. ${race.pen} s penalty</small>` : ''}</td></tr>`).join('') + '</table>';
  const shown = { watch: live && !!after, replay: !live && !!tape && tape.n > TAPE_HZ * 5, room: online && !quick, quick: quick && !live, again: !online || mp.host === mp.id, menu: !online || quick }; // in a room Race again is the host's: it restarts the race for everyone
  if (storyRun) Object.assign(shown, storyShown());
  $('storyEnd').classList.toggle('hidden', !storyRun || !storyRun.place);
  for (const b of $('resultsList').children) b.classList.toggle('hidden', !shown[b.dataset.result]);
  clockText();
}
$('resultsList').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.result.startsWith('story-')) storyResult(b.dataset.result); else if (b.dataset.result === 'quick') { mpLeave(); mpQuickRace(); } else if (b.dataset.result === 'menu' && mp?.sched) { mpLeave(); show('menu'); } else if (b.dataset.result === 'again') { if (mp && mp.racing) mp.ws.send(JSON.stringify({ t: 'restart' })); else startIntro(); } else if (b.dataset.result === 'watch') { show('drive'); last = performance.now(); } else if (b.dataset.result === 'replay') { ownTape().then(tp => { if (tp) { endPodium(); startReplay(tp); } }); } else if (b.dataset.result === 'room') mpToRoom(); else { toGrid(); show('menu'); } };

// ── multiplayer (server/rooms.mjs): a room of up to 8, every player driving their own car in their own browser ──
// mp = the room this player is in: { ws, id, room, host, players, circuit, laps, offset (the server's clock minus this one's),
// racing, slot (place on the grid), startLocal (when the lights go out, on this browser's clock), remotes: id -> the other cars,
// finish: id -> finishing time }
// Each of the other cars (m.remotes) is shown where it is NOW, not where it was when its last report was sent: every report
// carries the room's clock time, its speed and how fast it is turning, and the car is moved on from there (mpWhere).
// That is what lets cars touch: both players see the two cars in nearly the same places.
let mp = null;
const GRIDS = ['random', 'best', 'reverse'], CONTACTS = ['on', 'lap1', 'off'];
const cmode = d => (CONTACTS.includes(d.contactMode) ? d.contactMode : d.contact === false ? 'off' : 'on'); // older room servers send contact as true/false
// Each player tells the room their best lap on the room's circuit, so the host can line the grid up by pace.
const mpBest = m => { m.bestFor = m.circuit; const t = bestLap(m.circuit); if (t > 0 && m.ws.readyState === 1) m.ws.send(JSON.stringify({ t: 'best', circuit: m.circuit, ms: Math.round(t * 1000) })); };
const MP_LAPS = [1, 3, 5, 10], MP_BOTS = [0, 3, 5, 10], MP_SEATS = 14, STALE = 0.4, GONE = 1.5, COAST = 1; // a car whose newest report is older than 0.4 s cannot be touched; it is carried on along the road (mpLate) until 1.5 s, then rolls to a stop over one more second (a paused player, a dropped connection)
const clock = () => performance.timeOrigin + performance.now(); // this browser's clock in ms; clock() + mp.offset = the room's clock
// For measuring only (?lag=150&jit=20&loss=5): every message from the room or from another player reaches the game late,
// by lag ms plus up to jit ms (three times that for 3 messages in 100), and loss percent of the messages on the direct
// links never arrive. Both players open the game with the same numbers, so there and back takes twice the lag.
const NET = Q.has('lag') ? { lag: +Q.get('lag') || 0, jit: +Q.get('jit') || 0, loss: (+Q.get('loss') || 0) / 100, stall: +Q.get('stall') || 0 } : null; // &stall=600: every 6 s the connection stands still for 0.6 s, then everything held arrives at once
const netLate = (got, e, link) => { // link.kept: the room's connection, which loses nothing and keeps its messages in order
  if (!link.kept && Math.random() < NET.loss) return;
  let at = performance.now() + NET.lag + NET.jit * Math.random() * (Math.random() < 0.03 ? 3 : 1); if (NET.stall) { const ph = at % 6000; if (ph < NET.stall) at += NET.stall - ph; } if (link.kept) at = link.at = Math.max(link.at || 0, at);
  const data = e.data; setTimeout(() => got({ data }), at - performance.now());
};
// A there-and-back message to the room: a few quickly on joining (to set the clock), then one every 2 s for as long as
// the connection lasts. Each carries this player's ping so far, and the answer brings everyone's.
function mpPing(m, n, run) { // called with no `run`: a new round of pings begins and any older one stops (a connection that dropped and came back)
  if (run === undefined) run = m.pingRun = (m.pingRun || 0) + 1;
  if (run !== m.pingRun || m.ws.readyState !== 1) return; m.pingN = (m.pingN || 0) + 1; if (n > 1 || m.pingN % 3 === 0) m.ws.send(JSON.stringify({ t: 'ping', c: clock(), ms: Math.round(m.ping) })); // the room is asked every 6 s once the clock is set (room messages are billed); direct links every 2 s
  for (const L of m.links.values()) if (L.open) { try { L.ch.send(JSON.stringify({ t: 'pp', c: clock() })); } catch { /* closing */ } } // and the same straight to each player
  setTimeout(() => mpPing(m, n - 1, run), n > 1 ? 250 : 2000);
}
const pingClass = ms => !(ms >= 0) ? '' : ms < 150 ? 'good' : ms < 350 ? 'fair' : 'poor';
// How long a message takes to another player and back: [ms, direct?]. Over the direct link when it is up; otherwise both
// players' pings to the room added together, since the message goes through the room.
const linkMs = (m, id) => { const L = m.links.get(id); if (L && L.open && !L.relay && L.ping >= 0) return [Math.round(L.ping), true]; const b = m.pings.get(id); return [m.ping >= 0 && b >= 0 ? Math.round(m.ping + b) : -1, false]; };
// ping on screen: beside each player in the room, and under the race tower
function mpNet() {
  const m = mp; if (!m) return;
  for (const el of document.querySelectorAll('#mpPlayers [data-ping]')) {
    const id = +el.dataset.ping, [ms, direct] = id === m.id ? [Math.round(m.ping), false] : linkMs(m, id);
    // your own row: the delay to the lobby server, which only runs the lobby and introduces the players, so it is not
    // rated good or poor. The other rows: the delay to that player, which is what racing them feels like.
    el.innerHTML = !(ms >= 0) ? '' : (id === m.id ? '' : '<s></s><s></s><s></s>') + ms + ' ms'; el.className = 'ping ' + (id === m.id ? '' : pingClass(ms));
    el.title = !(ms >= 0) ? '' : id === m.id ? 'Your delay to the lobby server' : 'The delay between you and this driver, ' + (direct ? 'on a direct link' : 'through the room');
  }
  const quiet = performance.now() - m.pongAt > 15000, others = m.players.filter(p => p.id !== m.id).map(p => linkMs(m, p.id));
  const ms = others.length ? Math.max(...others.map(o => o[0])) : Math.round(m.ping), how = !others.length ? '' : others.every(o => o[1]) ? ' direct' : ' through the room';
  $('towerNet').innerHTML = quiet ? '<b class="poor">No answer from the room</b>' : (others.length ? `<b class="${pingClass(ms)}">Ping ${ms >= 0 ? ms : '–'} ms${how}</b>` : '') + `<span>Room ${m.room || ''}</span>`; // alone in the room there is nobody to have a ping to
}
// ── direct links between players (WebRTC), as in Toot Raft ──
// The room introduces the players to each other; after that each pair talks straight to each other, which is quicker
// than going through the room. Where a direct link cannot be made (some networks block it) or has not come up yet, that
// pair's messages go through the room as before. Of each pair, the player with the lower number makes the call.
// A link: { pc, ch (the channel: fast, nothing re-sent, any order), open, ping, pending, remote }.
const RTC_CFG = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] }, NO_DIRECT = Q.has('relay') || !window.RTCPeerConnection; // ?relay: everything through the room, for tests
const sig = (m, to, d) => { if (m.ws.readyState === 1) m.ws.send(JSON.stringify({ t: 'sig', to, d })); };
function mpLink(m, id) {
  const pc = new RTCPeerConnection(RTC_CFG), L = { pc, ch: null, open: false, ping: -1, pending: [], remote: false, sync: [], dc: null }; // dc = that player's clock minus this one's
  m.links.set(id, L);
  pc.onicecandidate = e => { if (e.candidate) sig(m, id, { c: e.candidate.toJSON() }); };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState !== 'failed' && pc.connectionState !== 'closed') return;
    L.open = false; mpNet(); // the room carries this pair again; the caller tries a fresh link in a moment
    if (m.links.get(id) === L && m.id < id) setTimeout(() => { if (mp === m && m.links.get(id) === L && m.players.some(p => p.id === id)) mpCall(m, id); }, 2000);
  };
  return L;
}
function mpWire(m, id, L, ch) {
  L.ch = ch;
  const hello = n => { if (!L.open) return; try { ch.send(JSON.stringify({ t: 'pp', c: clock() })); } catch { return; } if (n > 1) setTimeout(() => hello(n - 1), 150); };
  ch.onopen = () => { L.open = true; hello(6); mpNet(); }; // a few there-and-back messages at once, to set the two clocks against each other
  ch.onclose = () => { L.open = false; mpNet(); };
  const late = {}; ch.onmessage = e => (NET ? netLate(got, e, late) : got(e));
  const got = e => {
    let d; try { d = JSON.parse(e.data); } catch { return; }
    if (d.t === 'pose') { const r = m.remotes.get(id); if (r && Array.isArray(d.p) && d.p.length <= 16 && d.p.every(Number.isFinite)) mpHeard(m, r, d.p); }
    else if (d.t === 'bots') { if (id === m.driver) mpBots(m, d.l); }
    else if (d.t === 'pp') { try { ch.send(JSON.stringify({ t: 'pq', c: d.c, now: clock() })); } catch { /* closing */ } }
    else if (d.t === 'pq') {
      const rtt = clock() - d.c; if (!(rtt >= 0 && rtt < 5000)) return;
      L.ping = L.ping < 0 ? rtt : L.ping + (rtt - L.ping) * 0.3;
      if (m.sched) {
        // Relay updates are less frequent. Switch only for a sustained advantage
        // large enough to cover the extra wait, and keep probing both paths.
        const peer = m.pings.get(id), via = m.ping + peer;
        if (!(peer >= 0 && m.ping >= 0) || L.ping < via + 55) {
          L.relay = false;
          L.slow = 0;
        } else if (L.ping > via + 110) {
          L.slow = (L.slow || 0) + 1;
          if (L.slow >= 3) L.relay = true;
        } else L.slow = 0;
      }
      // the two players' clocks, read over the direct link: far more exact than each reading the room's clock from far away
      if (Number.isFinite(d.now)) { L.sync.push([rtt, d.now + rtt / 2 - clock()]); if (L.sync.length > 12) L.sync.shift(); L.dc = L.sync.reduce((a, b) => b[0] < a[0] ? b : a)[1]; }
    }
  };
  if (ch.readyState === 'open') ch.onopen();
}
function mpDrop(m, id) { const L = m.links.get(id); m.links.delete(id); if (L) { try { L.pc.close(); } catch { /* closed */ } } }
async function mpCall(m, id) {
  mpDrop(m, id); if (NO_DIRECT) return;
  const L = mpLink(m, id); mpWire(m, id, L, L.pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 }));
  try { await L.pc.setLocalDescription(await L.pc.createOffer()); sig(m, id, { sdp: L.pc.localDescription.toJSON() }); } catch { /* the room carries this pair */ }
}
async function mpSignal(m, from, d) {
  try {
    if (d && d.sdp) {
      let L = m.links.get(from);
      if (d.sdp.type === 'offer') {
        if (NO_DIRECT) return; if (L) mpDrop(m, from);
        L = mpLink(m, from); L.pc.ondatachannel = e => mpWire(m, from, L, e.channel);
        await L.pc.setRemoteDescription(d.sdp); await L.pc.setLocalDescription(await L.pc.createAnswer()); sig(m, from, { sdp: L.pc.localDescription.toJSON() });
      } else if (L) await L.pc.setRemoteDescription(d.sdp);
      if (L) { L.remote = true; for (const c of L.pending.splice(0)) await L.pc.addIceCandidate(c).catch(() => {}); }
    } else if (d && d.c) { const L = m.links.get(from); if (!L) return; if (L.remote) await L.pc.addIceCandidate(d.c).catch(() => {}); else L.pending.push(d.c); }
  } catch { /* a link that cannot be made is not an error: the room carries that pair */ }
}
// the list of players has changed: call the new ones this player is due to call, forget the ones who left
function mpLinks(m) {
  if (m.watching) return;
  for (const id of [...m.links.keys()]) if (!m.players.some(p => p.id === id)) mpDrop(m, id);
  for (const p of m.players) if (p.id > m.id && !m.links.has(p.id)) mpCall(m, p.id);
}
let quickPending = null;
function mpConnect(code, how = 'code', o = {}) {
  if (EIGHT) { $('mpMsg').textContent = 'The eight-speed trial is for solo races only.'; return; }
  // o: { open, circuit } for a new room; fail() = what to do if this room cannot be joined
  if (mp) return;
  if (serverFull()) { $('mpMsg').textContent = roomsOff(); return; }
  if (outdated()) { $('mpMsg').textContent = reloadFirst(); return; }
  $('mpMsg').textContent = 'Connecting';
  const q = new URLSearchParams({ name: myName(), team: carId, paint: paintOf(carId) }); if (code) q.set('room', code); const pw = $('mpPw').value.trim(); if (o.quick) q.set('quick', '1'); else if (code && pw) q.set('pw', pw); else { if (o.open) q.set('open', '1'); if (o.circuit) q.set('circuit', o.circuit); }
  const m = { fail: o.fail || null, chat: [], muted: new Set(), open: false, level: 'normal', drive: '', reset: true, contact: 'on', line: 'free', grid: 'random', seats: MP_SEATS, locked: false, spectators: true, wait: 'auto', warm: false, warmBy: 0, goAt: 0, ready: new Set(), ws: null, id: 0, players: [], remotes: new Map(), finish: new Map(), racing: false, sendT: 0, why: '', rtt: 1e9, ping: -1, pings: new Map(), pongAt: performance.now(), links: new Map(), sync: [], asked: code || o.quick ? how : '', note: o.note || '', back: null };
  m.ws = mpSocket(m, q);
  if (o.quick) quickPending = m;
}
// A connection to the room. The first one makes or joins it. If it drops (a moment without internet is enough), the
// room keeps the seat for 20 s and the game tries again every second with the seat's number and key: the race goes on
// in this browser meanwhile, and the links straight to the other players do not need the room at all.
const MP_GRACE = 20000;
// Watching a public room (server/rooms.mjs): no seat, no car, no WebRTC links. The room sends everything the players get;
// the camera follows their cars as after a finish (afterFrame), left and right change car, Esc goes back to the list.
function mpWatch(code) {
  if (mp) return;
  if (serverFull()) { $('mpMsg').textContent = roomsOff(); return; }
  if (outdated()) { $('mpMsg').textContent = reloadFirst(); return; }
  $('mpMsg').textContent = 'Connecting';
  const m = { watching: true, fail: null, chat: [], muted: new Set(), open: true, level: 'normal', drive: '', reset: true, contact: 'on', line: 'free', grid: 'random', seats: MP_SEATS, locked: false, spectators: true, wait: 'auto', warm: false, warmBy: 0, goAt: 0, ready: new Set(), ws: null, id: 0, players: [], remotes: new Map(), finish: new Map(), racing: false, sendT: 0, why: '', rtt: 1e9, ping: -1, pings: new Map(), pongAt: performance.now(), links: new Map(), sync: [], asked: 'watch', back: null, watchers: 0 };
  m.ws = mpSocket(m, new URLSearchParams({ room: code, watch: '1' }));
}
function spectate() { after = { why: 'watch', t: MOMENT, spot: null, rest: [], watch: null, snap: true }; view.root.visible = false; $('miniCar').style.display = 'none'; tape = null; for (const k in keys) keys[k] = false; }
const specTag = document.createElement('div'); specTag.id = 'specTag'; specTag.className = 'hidden'; document.body.append(specTag);
setInterval(() => { const on = !!(mp && mp.watching && mp.racing && (state === 'drive' || state === 'grid')); specTag.classList.toggle('hidden', !on); if (on) specTag.innerHTML = `Spectating <b>${mp.room}</b><span>← → car · Esc leave</span>`; }, 250);
function mpSocket(m, q) {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/mp?' + q);
  const got = e => { let d; try { d = JSON.parse(e.data); } catch { return; } if (d.t === 'hello') m.ws = ws; if (ws === m.ws || d.t === 'bye') mpGot(m, d); }, late = { kept: true };
  ws.onmessage = e => (NET ? netLate(got, e, late) : got(e));
  ws.onclose = () => {
    if (quickPending === m) quickPending = null;
    if (m.left) return;
    if (mp !== m) { for (const id of [...m.links.keys()]) mpDrop(m, id); $('mpMsg').textContent = m.why || 'The room server could not be reached.'; if (/password/i.test(m.why)) { $('mpPwRow').classList.remove('hidden'); $('mpCode').value = q.get('room') || $('mpCode').value; $('mpPw').focus(); } if (!m.why) askServer(); if (m.fail) m.fail(m.why); return; } // never got in
    if (ws === m.ws) { if (m.sched && m.lobby) return mpEnd(m, 'Disconnected from Quick Match. Try again.'); if (m.why) return mpEnd(m, m.why); m.back = { until: performance.now() + MP_GRACE }; mpAway(true); mpRetry(m); } // the live connection dropped
    else if (m.back) { if (m.why) mpEnd(m, m.why); else setTimeout(() => mpRetry(m), 1000); } // a try that failed: the room said no for good, or try again
  };
  return ws;
}
function mpRetry(m) {
  if (mp !== m || !m.back || m.left) return;
  if (performance.now() > m.back.until) return mpEnd(m, 'The connection to the room was lost.');
  mpSocket(m, m.watching ? new URLSearchParams({ room: m.room, watch: '1' }) : new URLSearchParams({ room: m.room, back: m.id, key: m.key, name: myName(), team: carId, paint: paintOf(carId) }));
}
const mpEnd = (m, msg) => { for (const id of [...m.links.keys()]) mpDrop(m, id); if (mp === m) mpGone(msg); };
const mpAway = on => { $('mpAway').classList.toggle('hidden', !on); };
function mpGot(m, d) {
  if (d.t === 'bye') { m.why = d.why; return; }
  if (d.t === 'kicked') { m.why = 'The host removed you from this room.'; return; }
  if (d.t === 'hello') {
    if (quickPending === m) {
      quickPending = null;
      if (state !== 'multi' || mp) { m.left = true; m.ws.close(); return; }
    }
    m.id = d.id; m.key = d.key; m.offset = d.now - clock(); mp = m; mpPing(m, 8); if (m.note && !d.back) { mpLine(m, { sys: m.note }); m.note = ''; } if (!d.back && !m.watching) stat(m.asked ? 'room_join' : 'room_create', { room: d.room, why: m.asked ? m.asked : undefined }); }
  // the room's clock: the quickest of a few there-and-back messages gives the best reading of how far apart the two clocks are
  if (d.t === 'pong') {
    // the room's clock: of the last dozen there-and-back messages, the quickest gives the best reading (the last dozen, not ever: two computers' clocks drift apart over an hour)
    const rtt = clock() - d.c; m.sync.push([rtt, d.now + rtt / 2 - clock()]); if (m.sync.length > 12) m.sync.shift(); const best = m.sync.reduce((a, b) => b[0] < a[0] ? b : a); m.rtt = best[0]; m.offset = best[1];
    m.ping = m.ping < 0 ? rtt : m.ping + (rtt - m.ping) * 0.3; m.pongAt = performance.now(); m.pings = new Map(d.pings || []); m.pings.set(m.id, Math.round(m.ping)); mpNet(); return;
  }
  if (d.t === 'hello' || d.t === 'room') {
    const own = d.host === m.id && performance.now() - (m.setAt || 0) < 1500; // the host's own presses stand until the server has caught up: on a slow line its answers trail the keys
    if (d.t === 'room' && m.room && !!d.open === m.open && !own) { // who came and who went, for the chat
      const was = new Map(m.players.map(p => [p.id, p.name])), now = new Map(d.players.map(p => [p.id, p.name]));
      for (const [id, n] of was) if (!now.has(id)) mpLine(m, { sys: n + ' left' }); for (const [id, n] of now) if (!was.has(id)) mpLine(m, { sys: n + ' joined' });
    }
    Object.assign(m, { room: d.room, sched: d.sched || 0, host: d.host, players: d.players, circuit: own ? m.circuit : d.circuit, laps: m.racing || own ? m.laps : d.laps, bots: own ? m.bots : d.bots || 0, level: own || m.racing ? m.level : AI_LEVELS[d.level] ? d.level : 'normal', open: own ? m.open : !!d.open, lobby: d.state === 'lobby',
      drive: m.racing || own ? m.drive : roomDrive(d.drive), reset: m.racing || own ? m.reset : d.reset !== false, contact: m.racing || own ? m.contact : cmode(d), line: m.racing || own ? m.line : d.line === 'off' ? 'off' : 'free', grid: own ? m.grid : GRIDS.includes(d.grid) ? d.grid : 'random',
      seats: own ? m.seats : clamp(d.seats | 0 || MP_SEATS, 2, MP_SEATS), locked: !!d.locked, spectators: own ? m.spectators : d.spectators !== false, wait: own ? m.wait : d.wait === 'host' ? 'host' : 'auto' });
    for (const [id, r] of m.remotes) if (!d.players.some(p => p.id === (r.bot ? m.driver : id))) { r.view.root.removeFromParent(); r.dot.remove(); m.remotes.delete(id); } // someone left mid-race; the AI cars go with the player whose browser was driving them
    if (Number.isFinite(d.watchers)) m.watchers = d.watchers;
    if (!m.watching && (d.t === 'hello' || m.bestFor !== m.circuit)) mpBest(m);
    mpLinks(m); drawLobby(); $('s-multi').classList.toggle('watching', !!m.watching); if (d.t === 'hello' && m.watching && m.back) { // a spectator back after a dropped connection (an update of the server drops every one): catch up
      m.back = null; mpAway(false);
      if (d.start && (!m.racing || (d.start.at || 0) !== m.startAt)) { m.goAt = 0; mpStart(d.start); } else if (!d.start && m.racing && d.state !== 'race') mpToRoom();
    } else if (d.t === 'hello' && !d.back) { show('multi'); mpFocus(); if (m.watching) { $('mpMsg').textContent = ''; if (d.start) mpStart(d.start); } }
    if (d.t === 'hello' && d.back) { // back after a dropped connection: catch up with what the room did meanwhile, and say again what it may have missed
      m.back = null; mpAway(false);
      if (d.state !== 'race') { if (m.racing) mpToRoom(); }                                   // the host has taken everyone back to the room
      else if (d.start && d.start.at && m.racing && m.warm) mpGo(m, d.start);                 // the lights were set while this browser was away
      else if (d.start && (!m.racing || (d.start.at || 0) !== m.startAt)) { m.goAt = 0; mpStart(d.start); }          // a race was started, or started again
      else if (race && race.finish) m.ws.send(JSON.stringify({ t: 'finish', time: +race.finish.toFixed(3) }));
      else if (after && after.why === 'retire') m.ws.send(JSON.stringify({ t: 'retire' }));
    }
  } else if (d.t === 'start') { m.goAt = 0; mpStart(d); }
  else if (d.t === 'watchers') m.watchers = d.n | 0;
  else if (d.t === 'idle' && m.watching) return;
  else if (d.t === 'idle') { // the room asks whether anyone is there (server/open.mjs): yes if the player has touched the game lately or the car is moving
    const moving = state === 'drive' && S.car && Math.hypot(S.car.vx, S.car.vy) > 1;
    if (moving || performance.now() - inputAt < 180000) m.ws.send(JSON.stringify({ t: 'here' }));
    else { m.idle = true; mpLine(m, { sys: 'Still there? This room closes in a minute unless someone moves the mouse or presses a key.' }); }
  }
  else if (d.t === 'go') { m.goAt = d.at; mpGo(m, d); }
  else if (d.t === 'ready') { if (Array.isArray(d.ids)) { m.ready = new Set(d.ids); drawWarm(); } }
  else if (d.t === 'sig') mpSignal(m, d.from, d.d);
  else if (d.t === 'chat') mpSaid(m, d);
  else if (d.t === 'bots') { if (d.id === m.driver) mpBots(m, d.l); }
  else if (d.t === 'pose') { const r = m.remotes.get(d.id); if (r && d.p) mpHeard(m, r, d.p); if (d.l && d.id === m.driver) mpBots(m, d.l); }
  else if (d.t === 'finish') { m.finish.set(d.id, d.time); if (state === 'results') drawResults(); }
  else if (d.t === 'retire') { const r = m.remotes.get(d.id); if (r) { r.out = 'retire'; r.view.root.visible = false; r.dot.style.display = 'none'; } if (state === 'results') drawResults(); }
  else if (d.t === 'clock') { if (Number.isFinite(d.at)) m.endAt = d.at; if (state === 'results') drawResults(); }
  else if (d.t === 'over') mpOver(m, d);
}
// The room says the race is over: everyone has finished or retired, or the clock that started with the first finisher
// ran out. A player still driving did not finish. Everyone goes to the result (a finish shot in progress plays out first).
function mpOver(m, d) {
  if (!m.racing || !race) return;
  m.over = true; m.dnf = new Set(Array.isArray(d.dnf) ? d.dnf : []); if (!m.watching) view.root.visible = true;
  if (!after) { for (const k in keys) keys[k] = false; after = { why: 'dnf', t: MOMENT, spot: null, rest: [], watch: null, snap: true }; }
  if (after.why === 'finish' && after.t < MOMENT && state === 'drive') return;
  if (['drive', 'grid', 'results', 'pause', 'settings', 'more', 'assists', 'keys'].includes(state)) { after.podium = true; startPodium(); }
}
// Retire from a room's race and watch the others. The car leaves the track for everyone.
function mpRetire() {
  const m = mp; if (!m || !m.racing || !race || after || m.over) return resume();
  m.ws.send(JSON.stringify({ t: 'retire' })); for (const k in keys) keys[k] = false;
  after = { why: 'retire', t: MOMENT, spot: null, rest: [], watch: null, snap: true }; view.root.visible = false;
  show('drive'); last = performance.now();
}
function mpClear() { if (!mp) return; for (const r of mp.remotes.values()) { r.view.root.visible = true; r.view.root.removeFromParent(); r.dot.remove(); } mp.remotes.clear(); }
function mpGone(msg) { $('s-multi').classList.remove('watching'); mpAway(false); mpClear(); dropRivals(); mp = null; applyDrive(); race = null; $('hud').classList.remove('race'); $('tower').classList.add('hidden'); toGrid(); drawLobby(); $('mpMsg').textContent = msg || ''; show('multi'); mpPoll(true); }
function mpLeave() { const m = mp; if (!m) return; m.left = true; if (m.ws.readyState === 1) m.ws.send(JSON.stringify({ t: 'leave' })); m.ws.close(); mpEnd(m, ''); } // 'leave': the room frees the seat at once
addEventListener('pagehide', () => { if (mp && mp.ws.readyState === 1) mp.ws.send(JSON.stringify({ t: 'leave' })); });
function mpToRoom() { const m = mp; if (!m) return void show('menu'); m.racing = false; m.warm = false; applyDrive(); mpClear(); dropRivals(); race = null; $('hud').classList.remove('race'); $('tower').classList.add('hidden'); if (m.host === m.id) m.ws.send(JSON.stringify({ t: 'lobby' })); toGrid(); drawLobby(); show('multi'); }
// A link that opens the game straight into this room: copied, or handed to the phone's share sheet.
const inviteLink = () => location.origin + '/?room=' + mp.room + (TRIAL ? '&phys=friend' : ''); // a trial-car invite keeps the trial car
$('mpInvite').onclick = async () => {
  const url = inviteLink(), say = t => { $('mpInviteMsg').textContent = t; setTimeout(() => { if ($('mpInviteMsg').textContent === t) $('mpInviteMsg').textContent = ''; }, 4000); };
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Browser GP', text: 'Race me in Browser GP', url }); return; } catch { /* closed the sheet: copy instead */ } }
  try { await navigator.clipboard.writeText(url); say('Send it to your friends.'); const b = $('mpInvite'); b.textContent = 'Copied ✓'; b.classList.add('ok'); setTimeout(() => { b.textContent = 'Copy invite link'; b.classList.remove('ok'); }, 2000); } catch { say(url); }
};
const mpFocus = () => (!mp ? $('mpQuickGo') : mp.sched ? $(mp.players.length === 1 ? 'qmNow' : 'qmLeave') : mp.watching ? $('mpLeave') : mp.host === mp.id ? $('mpStart') : $('mpTeam')).focus(); // where the keyboard starts: Make a room, or in a room Start race (the host) or Your team (a guest)
function openMulti() { drawLobby(); show('multi'); mpFocus(); mpPoll(); }
// the room's circuit strip: the host presses a card to choose; everyone sees the chosen one marked. Built once, so a
// room message does not take the keyboard off the card it is on.
function mpStrip(host) {
  const h = $('mpCircuits');
  if (h.children.length !== circuits.length) circuitCards(h, mp.circuit, null, c => { if (mp && mp.lobby) { mpSet({ circuit: c.id }); $('mpIn').classList.remove('picking'); $('mpPick').textContent = 'Change circuit'; } });
  [...h.children].forEach((b, i) => { const on = circuits[i].id === mp.circuit; if (on && !b.classList.contains('sel')) requestAnimationFrame(() => cardInView(b)); b.classList.toggle('sel', on); b.disabled = !host || !mp.lobby; }); // a newly chosen circuit is brought into view for everyone in the room
}
// Before a room: Quick race and the list of open rooms. The list is asked for every few seconds while this screen is up.
let mpRows = [], mpRowsDrawn = '', mpKnown = false; // mpKnown: the rooms list has come back (or failed) at least once
const circuitOf = id => circuits.find(x => x.id === id) || everyCircuit.find(x => x.id === id) || null;
let quickInfo = {};
const searching = () => quickInfo.deadline > Date.now() ? quickInfo.players : 0;
const seatDots = (seats, n = MP_SEATS) => Array.from({ length: n }, (_, i) => { const t = seats[i] && teamOf(seats[i]); return t ? `<i style="background:${t.colour};border-color:${t.colour}"></i>` : '<i></i>'; }).join('');
const mapInto = (path, id, w, h, pad) => { const c = circuitOf(id); path.removeAttribute('d'); if (c) circuitDef(c).then(def => { if (path.dataset.c === id) path.setAttribute('d', outline(def.pts, w, h, pad)); }).catch(() => { /* no outline: the name is enough */ }); };
onBusy(() => { if (!mp) $('mpMsg').textContent = roomsOff(); }); // the server is full for the day (busy.js)
// The open-rooms list: every 8 s on the Multiplayer screen; the main menu shows only the online count and Quick Match's
// "searching", so there a tick asks every 30 s; a hidden tab never asks (every ask is a billed server request).
let roomsAt = 0;
async function mpPoll(now) { if (!['menu', 'multi'].includes(state) || mp || serverFull()) return; if (now === 'tick' && (document.hidden || (state === 'menu' && Date.now() - roomsAt < 30000))) return; roomsAt = Date.now(); try { const r = await account.rooms(now === true); quickInfo = r.quick || {}; if (r.online && r.online.on > 0) { Object.assign(onlineNow, { n: r.online.on, d: r.online.drv, at: Date.now() }); if (state === 'menu') drawOnline(); } if (state === 'menu') menuOpen(); mpRows = Array.isArray(r.rooms) ? r.rooms.slice(0, 30) : []; } catch { /* the list as it was */ } mpKnown = true; if (state === 'multi' && !mp) drawFind(); }
setInterval(() => mpPoll('tick'), 8000);
function drawFind() {
  const n = searching(), id = n ? quickInfo.circuit : matchTrack(), c = circuitOf(id), name = c ? c.name || c.id : id, key = JSON.stringify([mpRows, id, mpKnown, n]);
  if (key === mpRowsDrawn) return; mpRowsDrawn = key;
  $('mpQuickName').textContent = name; $('mpQuickName').classList.toggle('long', name.length > 9);
  $('mpQuickSub').textContent = '3 laps · 10 cars · ' + (n ? n + ' searching' : 'AI fills empty seats');
  $('mpQuickDots').innerHTML = '';
  const qp = $('mpQuickMap').firstElementChild; if (qp.dataset.c !== id) { qp.dataset.c = id; mapInto(qp, id, 150, 110, 8); }
  const at = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.mpR, .mpW') : null, atCode = at ? at.dataset.code : '', atW = !!at && at.classList.contains('mpW'), wait = mpRows.filter(r => r.state === 'lobby').length, race = mpRows.length - wait;
  $('mpListN').innerHTML = mpRows.length ? `<b>${wait} waiting</b>${race ? ' · ' + race + ' racing' : ''}` : '';
  const h = $('mpRooms'); h.innerHTML = '';
  if (!mpKnown) { h.innerHTML = waitHtml('Looking for open rooms'); return; }
  if (!mpRows.length) { h.innerHTML = '<p>No public rooms yet. Create a room or try Quick Match.</p>'; return; }
  for (const r of mpRows) {
    const rc = circuitOf(r.circuit), busy = r.state !== 'lobby', full = r.players >= MP_SEATS, b = document.createElement('button'); b.className = 'mpR'; b.dataset.code = r.code; b.disabled = busy || full;
    b.innerHTML = `<svg viewBox="0 0 64 44" aria-hidden="true"><path data-c="${r.circuit}"/></svg><span class="what"><b></b><span></span></span><span class="seats"><span class="dots">${seatDots(r.seats)}</span><em>${busy ? 'Racing now' : full ? 'Full' : r.seats.length + ' of ' + MP_SEATS + ' · waiting'}</em></span><span class="j">${busy ? 'After this race' : full ? 'Full' : 'Join'}</span>`;
    b.querySelector('.what b').textContent = rc ? rc.name || rc.id : r.circuit; b.querySelector('.what span').textContent = `${lapsText(r.laps)} · host ${r.host}`;
    mapInto(b.querySelector('path'), r.circuit, 64, 44, 4); b.onclick = () => mpConnect(r.code, 'list');
    const w = document.createElement('button'), row = document.createElement('div'); w.className = 'mpW'; w.dataset.code = r.code; w.textContent = 'Watch'; w.title = 'Watch this room without taking a seat'; w.onclick = () => mpWatch(r.code);
    row.className = 'mpRw'; row.append(b, w); h.append(row);
  }
  if (atCode) { const b = h.querySelector(`${atW ? '.mpW' : '.mpR'}[data-code="${atCode}"]:not([disabled])`); (b || $('mpQuickGo')).focus(); }
}
// Quick race: the fullest open room that is waiting; if it has just filled or started, the next one; with none, a new open room
function menuOpen() {
  $('menuOpen').classList.toggle('hidden', !!mp);
  $('qmCount').textContent = searching() ? searching() + ' searching' : 'Find match';
}
function mpQuickRace() {
  if (mp || busy || quickPending) return;
  openMulti();
  mpConnect('', 'quick', { quick: true });
}
$('menuOpen').onclick = mpQuickRace;
$('qmLeave').onclick = () => { if (mp?.lobby) { mpLeave(); mpFocus(); } };
$('qmNow').onclick = () => {
  if (mp?.sched && mp.lobby && mp.players.length === 1 && mp.ws.readyState === 1) mp.ws.send(JSON.stringify({ t: 'raceNow' }));
};
function queueClock() {
  if (!mp?.sched || !mp.lobby) return;
  const ms = Math.max(0, Math.min(QM_WAIT, mp.sched - clock() - mp.offset));
  $('qmTime').textContent = '0:' + String(Math.ceil(ms / 1000)).padStart(2, '0');
  $('qmProgress').style.width = ms * 100 / QM_WAIT + '%';
  $('qmPing').textContent = mp.ping >= 0 ? Math.round(mp.ping) + ' ms' : '';
}
setInterval(queueClock, 200);
function drawQueue() {
  const n = mp.players.length, ai = QM_SIZE - n, solo = n === 1;
  const c = circuitOf(mp.circuit), path = $('qmPath');
  if (path.dataset.c !== mp.circuit) {
    path.dataset.c = mp.circuit;
    mapInto(path, mp.circuit, 180, 98, 5);
    $('qmCountry').textContent = c?.country || 'Test circuit';
    $('qmName').textContent = c?.name || mp.circuit;
    $('qmName').classList.toggle('long', $('qmName').textContent.length > 10);
  }
  $('qmSummary').innerHTML = n + (solo ? ' player' : ' players') + ' <b>+ ' + ai + (ai === 1 ? ' AI driver' : ' AI drivers') + '</b>';
  const helmet = '<svg viewBox="0 0 32 30" width="26" height="24" fill="currentColor"><path d="M4 22C-2 6 12 0 21 4c4 2 6 4 7 8H14l2 5h13l1 7-22 3z"/><path d="M20 14h8v1h-8z"/></svg>';
  $('qmSeats').innerHTML = Array.from({length: QM_SIZE}, (_, i) => i < n
    ? '<div class="' + (i ? 'qmJoined' : 'qmYou') + '">' + helmet + '<small>' + (i ? 'P' + (i+1) : 'YOU') + '</small></div>'
    : '<div>AI</div>').join('');
  $('qmNote').textContent = solo ? 'Wait for other players or race nine AI drivers now.' : 'New players take AI seats until the countdown ends.';
  if (!solo && document.activeElement === $('qmNow')) $('qmLeave').focus();
  $('qmNow').classList.toggle('hidden', !solo);
  $('qmAuto').classList.toggle('hidden', solo);
  queueClock();
}
// The chat. A line is a player's ready-made message (its number), a typed message, or a note of who came and went.
// Everything is put on the page as text, never as markup.
// chatDown: the log follows its newest line. It stops while the reader has scrolled up to read.
let chatDown = true, chatH = 0, chatAt = -1e9, chatNoteT = 0;
// when the player last touched the game (pointer, key, pad or touch): what the room's 'still there?' goes by
let inputAt = performance.now();
function mpHere() { const m = mp; m.idle = false; if (m.ws.readyState === 1) m.ws.send(JSON.stringify({ t: 'here' })); mpLine(m, { sys: 'The room stays open.' }); }
for (const t of ['pointerdown', 'pointermove', 'wheel', 'keydown']) addEventListener(t, () => { inputAt = performance.now(); if (mp && mp.idle) mpHere(); }, { passive: true, capture: true });
function mpLine(m, line) { m.chat.push(line); if (m.chat.length > 80) m.chat.shift(); if (mp === m) drawChat(); }
function mpSaid(m, d) {
  const p = m.players.find(q => q.id === d.id); if (!p || m.muted.has(d.id)) return; if ($('mpIn').dataset.tab !== 'chat' && d.id !== m.id) $('mpTabChat').textContent = ++mpUnread;
  const text = Number.isInteger(d.q) ? QUICK[d.q] : typeof d.text === 'string' ? d.text.slice(0, 120) : ''; if (text) mpLine(m, { id: p.id, name: p.name, colour: teamOf(p.team).colour, text });
}
function drawChat() {
  const m = mp, h = $('mpLog'); if (!m) return; const top = h.scrollTop; if (!m.chat.length) chatDown = true; h.innerHTML = '';
  if (!m.chat.some(l => !l.sys)) { const el = document.createElement('p'); el.className = 'sys'; el.textContent = 'Say hello. Click a name to mute that driver.'; h.append(el); }
  for (const l of m.chat) {
    const el = document.createElement('p');
    if (l.sys) { el.className = 'sys'; el.textContent = l.sys; if (l.undo) { const u = document.createElement('u'); u.textContent = ' Undo'; u.style.cursor = 'pointer'; u.onclick = () => { m.muted.delete(l.undo); l.sys = l.sys.replace(/ is muted.*/, ' is back'); l.undo = 0; drawChat(); }; el.append(u); } }
    else { const b = document.createElement('b'); b.textContent = l.name; b.style.color = l.colour; if (l.id !== m.id) { b.title = 'Mute ' + l.name; b.onclick = () => { m.muted.add(l.id); mpLine(m, { sys: l.name + ' is muted.', undo: l.id }); }; } else el.className = 'me'; el.append(b, document.createTextNode(l.text)); }
    h.append(el);
  }
  h.scrollTop = chatDown ? h.scrollHeight : top;
}
$('mpLog').onscroll = e => { const h = e.currentTarget; if (h.clientHeight) chatDown = h.scrollHeight - h.scrollTop - h.clientHeight < 24; };
// The log has no height while the room screen is hidden (a race) and loses a line's height while the note shows: its
// place is lost then, so it goes back to the newest line.
new ResizeObserver(() => { const h = $('mpLog'); if (!chatH) chatDown = true; chatH = h.clientHeight; if (chatDown) h.scrollTop = h.scrollHeight; }).observe($('mpLog'));
const chatNote = text => { clearTimeout(chatNoteT); $('mpChatNote').textContent = text; if (text) chatNoteT = setTimeout(() => { $('mpChatNote').textContent = ''; }, 2500); };
// The room passes on one message per player every CHAT_GAP ms, counted from when they reach it, and drops a sooner
// one without saying so. So a sooner one is not sent (150 ms to spare for an uneven line). Returns whether it went.
function chatSend(msg) {
  if (!mp || mp.ws.readyState !== 1) return false; const now = performance.now(); if (now - chatAt < CHAT_GAP + 150) { chatNote('One message a second.'); return false; }
  chatAt = now; mp.ws.send(JSON.stringify(msg)); chatNote(''); return true;
}
QUICK.forEach((text, q) => { const b = document.createElement('button'); b.textContent = text; b.onclick = () => { chatSend({ t: 'chat', q }); }; $('mpTaps').append(b); });
$('mpSay').onsubmit = e => {
  e.preventDefault(); const i = $('mpText'), text = i.value.trim(); if (!text) return; if (!cleanChat(text)) return void chatNote('Links are not sent in chat.');
  if (chatSend({ t: 'chat', text })) { i.value = ''; i.focus(); }
};
function drawLobby() {
  const queue = !!mp?.sched;
  $('s-multi').classList.toggle('queuing', queue);
  $('matchQueue').classList.toggle('hidden', !queue);
  if (queue) return drawQueue();
  if (mp) drawFrInvite();
  const nm = $('mpName'); if (document.activeElement !== nm) nm.value = cleanName(settings.get('name', '')); nm.placeholder = (mp && (mp.players.find(q => q.id === mp.id) || {}).name) || (account.me ? account.me.handle : 'Player'); // not while it is being typed in
  $('mpOut').classList.toggle('hidden', !!mp); $('mpIn').classList.toggle('hidden', !mp); $('mpTop').classList.toggle('hidden', !mp); if (!mp) { mpRowsDrawn = ''; return void drawFind(); }
  const host = mp.host === mp.id, c = circuitOf(mp.circuit), hostName = (mp.players.find(p => p.id === mp.host) || {}).name || 'the host', lock = !host || !mp.lobby;
  $('mpRoom').textContent = mp.room; $('mpTitle').textContent = c ? c.name || c.id : mp.circuit;
  $('mpMeta').innerHTML = lapsText(mp.laps) + ' · ' + MP_CONTACT[mp.contact].short + ' · ' + (mp.open ? '<i>Open to everyone</i>' : mp.locked ? 'Invite only, password' : 'Invite only');
  const others = mp.players.filter(p => p.id !== mp.host), ready = others.filter(p => p.ready), bestOf = p => (p.best ? fmtLap(p.best / 1000) : '');
  const seat = p => { const t = teamOf(p.team), st = !mp.lobby || p.id === mp.host || mp.sched ? '' : `<i class="st${p.ready ? ' ok' : ''}">${p.ready ? 'Ready' : 'Not ready'}</i>`;
    const tags = [st, p.id === mp.host ? 'Host' : '', p.id === mp.id ? 'You' : '', p.best ? 'Best ' + bestOf(p) : ''].filter(Boolean).join(' · ');
    return `<div class="${p.id === mp.id ? 'me' : ''}" data-id="${p.id}"><u style="background:${t.colour}"></u><img src="/teams/${t.id}.png" alt="${t.name}" title="${t.name}"><p><b>${esc(p.name)}</b><small>${tags}</small></p><span class="pg"><i class="ping" data-ping="${p.id}"></i></span>${p.id !== mp.id ? (host && mp.lobby ? `<button class="kick${kickAsk.id === p.id && performance.now() < kickAsk.until ? ' ask' : ''}" data-kick="${p.id}" aria-label="Remove ${esc(p.name)} from the room">${kickAsk.id === p.id && performance.now() < kickAsk.until ? 'Remove?' : 'Remove'}</button>` : '') + `<button class="more" data-more="${p.id}" aria-label="Options for ${esc(p.name)}">⋯</button>` : '<span></span>'}</div>`; };
  const taken = mp.players.length, free = Math.max(0, mp.seats - taken), botsIn = mp.open ? 0 : Math.max(0, Math.min(mp.bots, CARS_MAX - taken));
  $('mpPlayers').classList.toggle('many', taken > 8); $('mpPlayers').innerHTML = mp.players.map(seat).join('') + (free ? `<div class="open">${free === 1 ? 'One open seat' : free + ' open seats'}${botsIn ? ` · ${botsIn} AI cars join the grid` : ''}</div>` : ''); mpNet();
  $('mpCount').textContent = taken + ' of ' + mp.seats + (mp.lobby && others.length && !mp.sched ? ' · ' + ready.length + ' ready' : ''); $('mpTabN').textContent = taken;
  $('mpFr').classList.toggle('hidden', !$('mpFrList').querySelector('.frRow'));
  // the event: the circuit's outline, name and what the race will be
  const evPath = $('mpEvMap').querySelector('path'); evPath.setAttribute('d', c && c.def ? outline(c.def.pts, 64, 44, 3) : ''); if (c && !c.def) circuitDef(c).then(() => { if (mp && mp.circuit === c.id) evPath.setAttribute('d', outline(c.def.pts, 64, 44, 3)); }).catch(() => {}); $('mpEvName').textContent = c ? c.fullName || c.name : mp.circuit;
  $('mpEvSub').textContent = c ? [c.country, c.lengthKm ? c.lengthKm.toFixed(2) + ' km' : ''].filter(Boolean).join(' · ') : '';
  const best = Math.min(...mp.players.map(p => p.best || 1e9)), mins = c && c.lengthKm ? Math.max(1, Math.round(mp.laps * c.lengthKm / 3.2)) : 0; // about 190 km/h a lap on average
  $('mpEvFacts').innerHTML = `<span><b>${lapsText(mp.laps)}</b>race length</span>${mins ? `<span><b>~${mins} min</b>race time</span>` : ''}${best < 1e9 ? `<span><b>${fmtLap(best / 1000)}</b>best in this room</span>` : ''}`;
  $('mpPick').classList.toggle('hidden', lock);
  $('mpCircuitV').textContent = 'Circuit · ' + (c ? c.fullName || c.name : mp.circuit) + (host || mp.sched ? '' : ' · the host chooses');
  // the settings, as rows; a guest reads them, only the host can press them
  $('mpLapsV').textContent = lapsText(mp.laps); $('mpGridV').textContent = MP_GRID[mp.grid].name; $('mpContactV').textContent = MP_CONTACT[mp.contact].name;
  $('mpRulesV').textContent = (mpRule() || { short: (mp.drive ? 'Set' : 'Own settings') + (mp.reset ? '' : ', no reset') }).short; $('mpRulesV').title = (mpRule() || {}).name || ''; $('mpLineV').textContent = mp.line === 'off' ? 'Off for all' : 'Own settings';
  { const fit = Math.max(0, Math.min(mp.bots, CARS_MAX - mp.players.length)); $('mpBotsV').textContent = !mp.bots ? 'None' : fit === mp.bots ? mp.bots + ' cars' : fit ? fit + ' cars (14 max)' : 'None (room full)'; } /* AI cars only fill empty seats */ $('mpLevelV').textContent = AI_LEVELS[mp.level][0]; $('mpSeatsV').textContent = mp.seats;
  $('mpOpenV').textContent = mp.open ? 'Anyone' : 'Invite only'; $('mpLockV').textContent = mp.open ? 'Only for invite-only rooms' : mp.locked ? 'Set' : 'None'; $('mpSpecV').textContent = mp.spectators ? 'Allowed' : 'Not allowed';
  $('mpBots').classList.toggle('hidden', mp.open); $('mpLevel').classList.toggle('hidden', mp.open || !mp.bots); $('mpLock').classList.toggle('hidden', !host && !mp.locked); // an open room is players only, and has no password
  for (const id of ['mpLaps', 'mpGrid', 'mpContact', 'mpRules', 'mpLine', 'mpBots', 'mpLevel', 'mpSeats', 'mpOpen', 'mpSpec']) $(id).disabled = lock;
  $('mpLock').disabled = lock || mp.open; if (lock || mp.open) $('mpPwSet').classList.add('hidden');
  $('mpTeamV').textContent = teamName(carId); $('mpTeam').style.setProperty('--team', teamOf(carId).colour || '');
  // Start for the host (it says who is not ready yet); Ready for everyone else
  const notYet = others.filter(p => !p.ready).map(p => p.name);
  $('mpStart').disabled = lock; $('mpStart').classList.toggle('hidden', !host);
  $('mpStartSub').textContent = !others.length ? 'Or wait for others to join' : notYet.length ? `${ready.length} of ${others.length} ready · waiting for ${notYet.slice(0, 2).join(', ')}${notYet.length > 2 ? ' and ' + (notYet.length - 2) + ' more' : ''}` : 'Everyone is ready';
  const meP = mp.players.find(p => p.id === mp.id) || {}; $('mpReady').classList.toggle('hidden', host || !mp.lobby || !!mp.watching || !!mp.sched); $('mpReady').classList.toggle('on', !!meP.ready);
  $('mpReady').firstChild.textContent = meP.ready ? 'Ready' : 'Ready up'; $('mpReadySub').textContent = meP.ready ? 'Press again if you are not' : `Tell ${hostName} you are set (R)`;
  mpStrip(host); $('s-multi').classList.toggle('mpGuest', !host);
  const help = mpHelp && MP_HELP[mpHelp]; $('mpNote').classList.toggle('help', !!help);
  $('mpNote').textContent = help ? help() : !mp.lobby ? 'A race is on. The host can start the next one when it is over.' : !host ? `Waiting for ${hostName} to start the race.` : mp.open ? 'Start when you are ready. Others can join until you do.' : mp.players.length < 2 ? 'Share the code with your friends. You can also start alone.' : '';
  drawChat();
}
// The name the others see in a room: what the player typed on the Multiplayer screen, else the handle, else "Player".
// Letters, digits, spaces and underscores, 16 at most (the room server holds every name to the same rule). It is kept in
// this browser, and in the lobby a change is sent to the room as it is typed.
const cleanName = s => String(s || '').replace(/[^A-Za-z0-9_ ]/g, '').replace(/ +/g, ' ').trim().slice(0, 16);
const myName = () => cleanName(settings.get('name', '')) || (account.me ? account.me.handle : 'Player');
const myRoomName = () => { const p = mp && mp.players.find(q => q.id === mp.id); return p ? p.name : myName(); };
let nameT = 0;
$('mpName').oninput = e => { settings.set('name', cleanName(e.target.value)); clearTimeout(nameT); nameT = setTimeout(() => { if (mp && mp.lobby && mp.ws.readyState === 1) mp.ws.send(JSON.stringify({ t: 'name', name: myName() })); }, 300); };
$('mpName').onblur = e => { e.target.value = cleanName(settings.get('name', '')); };
// Keep the phone action bar outside the scrolling room so it never covers a control.
if (PHONE) $('mpIn').after($('mpFoot'));
$('mpCreate').onclick = () => mpConnect('');
$('mpPublic').onclick = () => mpConnect('', 'code', { open: true });
$('mpQuickGo').onclick = () => mpQuickRace();
$('mpDiscord').onclick = () => openDiscord($('mpMsg'));
$('mpJoin').onclick = () => { const code = $('mpCode').value.trim().toUpperCase(); if (!/^[A-Z]{4}$/.test(code)) { $('mpMsg').textContent = 'A room code is four letters.'; return; } mpConnect(code); };
// Race length: a press steps through the usual lengths, minus and plus set any number of laps from 1 to LAP_MAX
// The host changes the room: shown at once, then sent. Each press builds on the last press, not on the server's last answer.
function mpSet(o) { if (mp.host !== mp.id) return; const { password, ...keep } = o; Object.assign(mp, keep); if (password !== undefined) mp.locked = !!password; mp.setAt = performance.now(); mp.ws.send(JSON.stringify({ t: 'setup', circuit: mp.circuit, laps: mp.laps, bots: mp.bots, level: mp.level, open: mp.open, drive: mp.drive || 'free', reset: mp.reset, contact: mp.contact, line: mp.line, grid: mp.grid, seats: mp.seats, spectators: mp.spectators, wait: mp.wait, ...(o.password !== undefined ? { password: o.password } : {}) })); drawLobby(); }
$('mpLaps').onclick = e => { const st = e.target.closest('[data-step]'); mpSet({ laps: st ? clamp(mp.laps + +st.dataset.step, 1, LAP_MAX) : next(MP_LAPS, mp.laps) }); };
// a tile steps to the next choice; its two arrows step back and forward
const stepTo = (list, v, e) => { const st = e.target.closest('[data-d]'), n = list.length; return list[(list.indexOf(v) + (st ? +st.dataset.d : 1) + n) % n]; };
$('mpBots').onclick = e => mpSet({ bots: stepTo(MP_BOTS, mp.bots, e) });
$('mpLevel').onclick = e => mpSet({ level: stepTo(Object.keys(AI_LEVELS), mp.level, e) });
$('mpOpen').onclick = () => mpSet({ open: !mp.open, bots: 0 });
// The room's rules, as one choice for the host: which driving level everyone uses, and whether a car may be put back on
// the road. (The room servers keep these as separate settings, with contact and how the race starts: server/open.mjs.)
const MP_RULES = [
  { name: 'Driver\'s choice', short: 'Own settings', drive: '', reset: true, help: 'Each driver uses the assists from their own settings.' },
  { name: 'Full assists for all', short: 'Full for all', drive: 'beginner', reset: true, help: 'Everyone drives with every assist on: the car brakes early for corners, the steering is steadied and a stuck car is put back.' },
  { name: 'Light assists for all', short: 'Light for all', drive: 'standard', reset: true, help: 'Everyone drives with steadied steering, anti-lock brakes, traction control and a late braking assist.' },
  { name: 'No assists, no reset', short: 'None, no reset', drive: 'pro', reset: false, help: 'Only anti-lock brakes and traction control, and no putting the car back on the road.' },
];
const mpRule = () => MP_RULES.find(r => r.drive === (mp.drive || '') && r.reset === (mp.reset !== false));
$('mpRules').onclick = e => { const r = stepTo(MP_RULES, mpRule() || MP_RULES[0], e); mpSet({ drive: r.drive, reset: r.reset }); };
const MP_CONTACT = { on: { name: 'On', short: 'Contact on', help: 'Cars touch and bump each other all race.' }, lap1: { name: 'Off on lap 1', short: 'No contact on lap 1', help: 'Cars pass through each other on the opening lap, so the first corner is not a pile-up. After that they touch.' }, off: { name: 'Off', short: 'No contact', help: 'Cars pass through each other all race.' } };
const MP_GRID = { random: { name: 'Random', help: 'The grid is drawn at random.' }, best: { name: 'Fastest first', help: 'Drivers start in the order of their best lap on this circuit, fastest at the front. Drivers with no lap here start after them.' }, reverse: { name: 'Fastest last', help: 'The fastest drivers on this circuit start at the back and have to come through.' } };
$('mpGrid').onclick = e => mpSet({ grid: stepTo(GRIDS, mp.grid, e) });
$('mpContact').onclick = e => mpSet({ contact: stepTo(CONTACTS, mp.contact, e) });
$('mpLine').onclick = () => mpSet({ line: mp.line === 'off' ? 'free' : 'off' });
$('mpSeats').onclick = e => { const st = e.target.closest('[data-step]'); mpSet({ seats: clamp(mp.seats + (st ? +st.dataset.step : -1), Math.max(2, mp.players.length), MP_SEATS) }); };
$('mpSpec').onclick = () => mpSet({ spectators: !mp.spectators });
$('mpLock').onclick = () => { const f = $('mpPwSet'); f.classList.toggle('hidden'); if (!f.classList.contains('hidden')) $('mpPwNew').focus(); };
$('mpPwSet').onsubmit = e => { e.preventDefault(); const v = $('mpPwNew').value.trim().slice(0, 20); mpSet({ password: v }); $('mpPwNew').value = ''; $('mpPwSet').classList.add('hidden'); chatNote(v ? 'Password set. Share it with the people you invite.' : 'Password removed.'); };
$('mpPick').onclick = () => { const on = $('mpIn').classList.toggle('picking'); if (on) requestAnimationFrame(() => tabRow($('mpCircuitsTabs'))); $('mpPick').textContent = on ? 'Done' : 'Change circuit'; const b = $('mpCircuits').querySelector('.sel') || $('mpCircuits').firstElementChild; if (on && b) requestAnimationFrame(() => { cardInView(b); b.focus(); }); };
const mpReadyNow = on => { if (mp && mp.lobby && mp.host !== mp.id && mp.ws.readyState === 1) mp.ws.send(JSON.stringify({ t: 'ready', on })); };
$('mpReady').onclick = () => { const me = mp && mp.players.find(p => p.id === mp.id); mpReadyNow(!(me && me.ready)); };
// the ⋯ beside a driver: mute for anyone; make host and remove for the host. The host also has Remove on each row:
// pressed once it asks "Remove?" for 3 s, pressed again it removes that player (the room's 'kick')
let kickAsk = { id: 0, until: 0 };
$('mpPlayers').onclick = e => {
  const k = e.target.closest('[data-kick]');
  if (k && mp && mp.host === mp.id) {
    const id = +k.dataset.kick, now = performance.now();
    if (kickAsk.id === id && now < kickAsk.until) { kickAsk = { id: 0, until: 0 }; if (mp.ws.readyState === 1) mp.ws.send(JSON.stringify({ t: 'kick', id })); }
    else { kickAsk = { id, until: now + 3000 }; setTimeout(() => { if (mp && kickAsk.id === id) drawLobby(); }, 3050); }
    drawLobby(); e.stopPropagation(); return;
  }
  const b = e.target.closest('[data-more]'), menu = $('mpMenu'); if (!b || !mp) return; const id = +b.dataset.more, p = mp.players.find(q => q.id === id); if (!p) return;
  const host = mp.host === mp.id, r = b.getBoundingClientRect();
  menu.innerHTML = `<b>${esc(p.name)}</b><button data-a="mute">${mp.muted.has(id) ? 'Unmute in chat' : 'Mute in chat'}</button>` + (host ? `<button data-a="host">Make host</button><button data-a="kick" class="bad">Remove from room</button>` : '');
  menu.style.left = Math.min(innerWidth - 200, r.left) + 'px'; menu.style.top = (r.bottom + 4) + 'px'; menu.dataset.id = id; menu.classList.remove('hidden'); e.stopPropagation();
};
$('mpMenu').onclick = e => {
  const a = e.target.closest('[data-a]'), id = +$('mpMenu').dataset.id; if (!a || !mp) return; $('mpMenu').classList.add('hidden');
  if (a.dataset.a === 'mute') { if (mp.muted.has(id)) mp.muted.delete(id); else mp.muted.add(id); drawChat(); }
  else if (mp.ws.readyState === 1) mp.ws.send(JSON.stringify({ t: a.dataset.a, id }));
};
document.addEventListener('pointerdown', e => { if (!e.target.closest('#mpMenu, [data-more]')) $('mpMenu').classList.add('hidden'); });
// on a phone the room is three tabs: drivers, settings, chat
$('mpTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (!b) return; $('mpIn').dataset.tab = b.dataset.tab; if (b.dataset.tab === 'chat') { mpUnread = 0; $('mpTabChat').textContent = ''; } };
let mpUnread = 0;
$('mpTeam').onclick = () => openTeam('multi');
const MP_HELP = {
  mpLaps: () => 'How many laps the race runs.',
  mpRules: () => (mpRule() || { help: 'The rules this room was set up with.' }).help,
  mpOpen: () => (mp.open ? 'Anyone can join from the list of open rooms.' : 'Only people with the code or the link can join.'),
  mpBots: () => (mp.bots ? `${mp.bots} computer-driven cars join the grid.` : 'No computer-driven cars: players only.'),
  mpLevel: () => 'How fast the computer-driven cars are.',
  mpGrid: () => MP_GRID[mp.grid].help,
  mpContact: () => MP_CONTACT[mp.contact].help,
  mpLine: () => (mp.line === 'off' ? 'Nobody sees the racing line on the road.' : 'Each driver shows the racing line or not, as in their own settings.'),
  mpSeats: () => `At most ${mp.seats} drivers can join.`,
  mpLock: () => (mp.locked ? 'People joining with the code need the password too.' : 'Set a password so only people you tell can join.'),
  mpSpec: () => (mp.spectators ? 'People can watch the race without driving.' : 'Nobody can join just to watch.'),
  mpTeam: () => 'Choose your car and its paint.',
};
let mpHelp = '';
$('mpSide').addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const b = e.target.closest('button'), id = b && MP_HELP[b.id] ? b.id : ''; if (id !== mpHelp) { mpHelp = id; if (mp) drawLobby(); } });
$('mpSide').addEventListener('pointerleave', () => { if (mpHelp) { mpHelp = ''; if (mp) drawLobby(); } });
$('mpRoom').onclick = () => $('mpInvite').click();
$('mpStart').onclick = () => mp.ws.send(JSON.stringify({ t: 'start' }));
$('mpLeave').onclick = () => mpLeave();
// The host has started the race: build the circuit, bring every other player's car in, and line up on the drawn grid.
async function mpStart(d) {
  const m = mp; if (!m) return;
  if (busy) { if (!d.at || clock() + m.offset < d.at + 20000) setTimeout(() => { if (mp === m) mpStart(d); }, 100); return; } // a car still loading in Team Select: start as soon as it is in
  if (state === 'team') show('multi');
  // d.at is missing while the room is in its warm-up (the race has been called, the lights have no time yet: mpGo sets it)
  if (!d.at && m.goAt) d = { ...d, at: m.goAt };
  Object.assign(m, { warm: !d.at, warmBy: d.by || 0, ready: new Set(), drive: roomDrive(d.drive), reset: d.reset !== false, contact: cmode(d), line: d.line === 'off' ? 'off' : 'free', wait: d.wait === 'host' ? 'host' : 'auto' });
  Object.assign(m, { racing: true, lobby: false, startAt: d.at || 0, laps: d.laps, level: AI_LEVELS[d.level] ? d.level : m.level, circuit: d.circuit, driver: d.driver || 0, slot: Math.max(0, d.grid.indexOf(m.id)), startLocal: d.at ? performance.now() + (d.at - (clock() + m.offset)) : 0, over: false, endAt: 0, dnf: null }); m.finish.clear(); auto = false;
  const c = circuitOf(d.circuit) || S.c;
  // AI cars: numbers above 100 on the grid. The browser of the player named as "driver" (the host) runs them, on the full
  // physics, and tells the others where they are, as it does for its own car. Their teams are worked out the same way in
  // every browser: the teams in order, leaving out the driver's own.
  const botIds = d.grid.filter(id => id > 100).sort((a, b) => a - b), mine = m.driver === m.id && botIds.length > 0;
  const driverTeam = (m.players.find(p => p.id === m.driver) || {}).team, spare = TEAMS.filter(t => t !== driverTeam);
  const botTeams = botIds.map((id, k) => spare[k % spare.length]);
  busy = true; loader.open(c.name || c.id, `Multiplayer race · ${d.laps} ${d.laps === 1 ? 'lap' : 'laps'}`);
  try {
    await wait(60); dropRivals(); mpClear(); if (c !== S.c) await openSession(c);
    const suits = Q.has('nolineup') ? [] : figureFiles([carId, ...m.players.map(p => p.team), ...botTeams].filter(Boolean)); // the starting grid's drivers, counted on the bar
    const need = [...botTeams.filter(t => !carViews.has(t)).map(t => '/cars/' + t + '.glb'), ...suits]; if (need.length) await loader.download(need);
    $('miniRivals').innerHTML = '';
    if (mine) {
      const [rv, views] = await Promise.all([makeRivals(S.T, CAR.runoff, S.line, botTeams), Promise.all(botTeams.map(getCar))]);
      dressRivals(rv, views); rv.list.forEach((r, k) => { r.bot = botIds[k]; r.mpSlot = Math.max(0, d.grid.indexOf(r.bot)); r.told = false; });
      rv.mixed = rv.human = !!m.sched;
      rv.key = 'room'; rv.laps = d.laps; S.rivals = rv; S.everyone = [S.tc, ...rv.list.map(r => r.tc)]; await applyLevel();
    }
    const others = m.players.filter(p => p.id !== m.id).map(p => ({ id: p.id, name: p.name, team: p.team, paint: p.paint }));
    if (!mine) botIds.forEach((id, k) => others.push({ id, name: '', team: botTeams[k], bot: true }));
    for (const p of others) {
      // an AI car's model is the one kept for that team, unless this player is driving that team's car, which is then loaded again
      const view = p.bot && p.team !== carId ? await getCar(p.team) : await loadCar(p.team), theirs = p.bot ? null : readPaint(p.paint); if (theirs) paintCar(view.body, p.team, theirs); // another player's car is its own copy, so it can wear their paint
      const g = gridSlot(S.T, Math.max(0, d.grid.indexOf(p.id))), i = Math.round(g.s / S.T.ds) % S.T.N, car = Object.create(S.car);
      Object.assign(car, { x: S.T.x[i] + S.T.nx[i] * g.d, z: S.T.z[i] + S.T.nz[i] * g.d, y: S.T.y[i] + (S.car.y - S.T.y[S.car.idx] || 0), h: S.T.th[i], roll: 0, pitch: 0, vx: 0, delta: 0, ay: 0, ax: 0, idx: -1, s: g.s, d: g.d, wrot: [0, 0, 0, 0], wsteer: [0, 0, 0, 0], wz: [0, 0, 0, 0] });
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'), team = teamOf(p.team); dot.setAttribute('r', 3.6); dot.setAttribute('fill', team.colour); $('miniRivals').append(dot);
      S.world.scene.add(view.root); view.update(car, S.T, 0);
      m.remotes.set(p.id, { id: p.id, name: p.name || '', team, view, car, dot, bot: !!p.bot, via: p.bot ? m.driver : p.id, last: null, af: 0, vy: 0, ex: 0, ey: 0, ez: 0, eh: 0, solid: null, s: g.s, crossings: 0 });
    }
    // the starting grid cards, in the room's grid order: each player under their name, the AI cars as their team's driver
    m.order = d.grid.map(id => id === m.id ? { me: true, team: teamOf(carId) } : id > 100 ? { team: teamOf(botTeams[botIds.indexOf(id)]) } : (p => p ? { name: p.name || '', team: teamOf(p.team) } : null)(m.players.find(p => p.id === id))).filter(Boolean);
    m.lineupOk = false; if (!Q.has('nolineup')) { const want = m.order; preloadLineup(want.map(e => e.team.id)).then(() => { if (m.order === want) m.lineupOk = true; }).catch(() => {}); if (!lineupSet && !lineupWait) lineupWait = makeLineup(S.world.scene.environment).then(s => { lineupSet = s; }).catch(() => {}); }
    applyDrive(); toGrid(); await loader.settle();
  } finally { busy = false; loader.close(); }
  if (mp !== m || !m.racing) return;
  if (m.ws.readyState === 1 && !m.watching) m.ws.send(JSON.stringify({ t: 'ready' })); // this browser has the circuit and the cars: the room counts who is in
  audio.start(); audio.setOn(soundOn); if (m.watching && m.warm) { toGrid(); spectate(); show('drive'); } else if (m.warm) startWarm(); else mpCards(m);
}
// A room's warm-up. Once the host has called the race, each player drives round freely as soon as their game has loaded,
// until everyone is in (or 30 s have gone, or the host says go: the room decides, see server/rooms.mjs). No lights, no
// laps, nothing touches, AI cars wait on the grid. A small panel says who is in and who is still loading.
function startWarm() {
  saved = null; endAfter(); linkWake(); race = null; $('hud').classList.remove('race'); $('tower').classList.add('hidden');
  stuckT = lostT = backT = 0; $('backTag').classList.add('hidden'); raceT = 0; lapStart = -1; lapValid = true; lapQ = 0; lastLap = 0; camSnap = true;
  S.sectors.reset(); drawSectors();
  $('lapT').textContent = '0:00.000'; $('lastT').textContent = '–'; show('drive'); drawWarm();
}
// The room has set the moment the lights go out: everyone to their place on the grid.
function mpGo(m, d) {
  if (mp !== m || !m.racing || !Number.isFinite(d.at) || (!m.warm && d.at === m.startAt)) return;
  m.warm = false; m.startAt = d.at; m.startLocal = performance.now() + (d.at - (clock() + m.offset)); drawWarm();
  if (busy) return; // still loading: mpStart goes straight to the grid when it is done
  for (const k in keys) keys[k] = false; if (touch) touch.release(); toGrid(); mpCards(m);
}
// The starting grid cards before a room's lights, as in a race against the AI, when there is time for them: the room
// gives LEAD_MS (12 s) from the end of the warm-up to the lights, the grid needs 6.4 s of it, the cards share the rest
// (2 s a pair at most, 0.9 at least) and give way to the grid on time even if some pairs are left.
function mpCards(m) {
  const left = (m.startLocal - performance.now()) / 1000 - 6.4, pairs = Math.ceil((m.order || []).length / 2);
  if (!lineupSet || !m.lineupOk || tut || pairs < 1 || left < 1.8) return startGrid();
  startLineup(m.order, Math.min(3, Math.max(0.9, left / pairs)), m.startLocal - 6400);
}
function mpGoNow() { if (mp && mp.warm && mp.host === mp.id && mp.ws.readyState === 1) mp.ws.send(JSON.stringify({ t: 'go' })); }
function drawWarm() {
  const m = mp, on = !!(m && m.racing && m.warm && (state === 'drive' || state === 'pause')); $('mpWarm').classList.toggle('hidden', !on); if (!on) return;
  const host = m.host === m.id, hostName = (m.players.find(p => p.id === m.host) || {}).name || 'the host', left = m.warmBy ? Math.max(0, Math.ceil((m.warmBy - (clock() + m.offset)) / 1000)) : 0;
  const waiting = m.players.filter(p => !(m.ready.has(p.id) || p.id === m.id)).length;
  $('mpWarmT').textContent = 'Warm-up · ' + (m.wait === 'host' ? (host ? 'start when you are ready' : `${hostName} starts the race`) : waiting ? `race starts in 0:${String(left).padStart(2, '0')}` : 'everyone is in');
  $('mpWarmList').innerHTML = m.players.map(p => `<li${m.ready.has(p.id) || p.id === m.id ? ' class="in"' : ''}>${p.name}</li>`).join('');
  $('mpWarmGo').classList.toggle('hidden', !host);
}
$('mpWarmGo').onpointerdown = e => { e.preventDefault(); mpGoNow(); };
// reports of the AI cars, from the player whose browser drives them: [[car number, report], ...]
function mpBots(m, l) {
  if (!Array.isArray(l)) return;
  for (const e of l.slice(0, 10)) { const r = Array.isArray(e) && m.remotes.get(e[0]); if (r && r.bot && Array.isArray(e[1]) && e[1].length <= 16 && e[1].every(Number.isFinite)) mpHeard(m, r, e[1]); }
}
// a car's report: see mpWhere for what each number is
const poseOf = (c, tc, crossings, ts, off) => { const v = tc.sim.simu.DynGCg.vel; return [+c.x.toFixed(2), +c.y.toFixed(3), +c.z.toFixed(2), +c.h.toFixed(4), +c.roll.toFixed(3), +c.pitch.toFixed(3), +c.vx.toFixed(2), +c.delta.toFixed(3), +c.s.toFixed(1), crossings, +v.y.toFixed(2), +v.x.toFixed(2), +v.az.toFixed(3), Math.round(ts), +off.toFixed(1)]; };
// Where a car is at the room's clock time ts, worked out from its last report p = [x, y, z, heading, roll, pitch, forward
// speed, steering, distance round the lap, line crossings, speed along x, speed along z, turning speed, clock time]:
// it is carried on at its own speed, round the curve it was turning, speeding up or slowing as it was.
const W = { x: 0, y: 0, z: 0, h: 0, v: 0, vX: 0, vZ: 0, yaw: 0, live: true };
function mpWhere(r, ts, o) {
  const p = r.last, raw = (ts - p[13]) / 1000, t = clamp(raw, 0, STALE), a = r.af, dh = p[12] * t, c = Math.cos(dh / 2), s = Math.sin(dh / 2), far = 0.5 * a * t * t;
  o.live = raw < STALE; o.h = p[3] + dh; o.v = Math.max(0, p[6] + a * t); o.y = p[1] + r.vy * t;
  o.x = p[0] + (p[11] * s + p[10] * c) * t + Math.sin(p[3] + dh / 2) * far; o.z = p[2] + (p[11] * c - p[10] * s) * t + Math.cos(p[3] + dh / 2) * far;
  if (o.live) { const c2 = Math.cos(dh), s2 = Math.sin(dh); o.vX = p[11] * s2 + p[10] * c2 + Math.sin(o.h) * a * t; o.vZ = p[11] * c2 - p[10] * s2 + Math.cos(o.h) * a * t; o.yaw = p[12]; } else { o.vX = o.vZ = o.yaw = 0; if (!LATE_OLD) mpLate(r, raw, o); }
  return o;
}
// A car whose reports have stopped coming for a moment (a connection that stands still, a very slow one). Up to 0.4 s
// the guess above holds; a curve and a braking carried on for longer than that would take the car off the road or
// backwards. So from where that guess ends the car follows the road instead: along it at the speed it had, slowed to
// what a car can carry at each place (the racing line's speeds), keeping its place across the road. After 1.5 s with
// nothing heard it rolls to a stop over one more second. o comes in holding the guess at 0.4 s.
// ?lateold = as it was before: the car stops dead at 0.4 s (kept for measuring one against the other).
const LATE_OLD = Q.has('lateold'), LATE = {};
function mpLate(r, raw, o) {
  const T = S.T, v = S.line.v, N = T.N, p = r.last; let a = r.late;
  if (!a || a.at !== p[13]) { // where the 0.4 s guess ends, as a place on the road (a sample and metres past it): worked out once per report
    locate(T, o.x, o.z, ((Math.round(p[8] / T.ds) % N) + N) % N, LATE); if (Math.abs(LATE.d) > 40) locate(T, o.x, o.z, -1, LATE); // near where the report says it is round the lap; the whole lap if that is far off
    let i = LATE.idx, off = LATE.s - i * T.ds; if (off > T.len / 2) off -= T.len; if (off < 0) { i = (i - 1 + N) % N; off += T.ds; }
    const k = (i + 1) % N, road = T.th[i] + Math.atan2(Math.sin(T.th[k] - T.th[i]), Math.cos(T.th[k] - T.th[i])) * off / T.ds; // which way the road points there
    a = r.late = { at: p[13], T, i, off, d: LATE.d, v: o.v, y: o.y - LATE.y, turned: Math.atan2(Math.sin(o.h - road), Math.cos(o.h - road)) };
  }
  const extra = raw - STALE, roll = clamp((raw - GONE) / COAST, 0, 1); let left = Math.min(extra, GONE - STALE) + COAST * (roll - roll * roll / 2), i = a.i, off = a.off, now = a.v;
  for (let n = 0; n < 400 && left > 1e-4 && a.v > 0.5; n++) { // sample by sample along the road
    now = Math.min(a.v, v[i]); const room = T.ds - off, step = Math.min(room, now * left); off += step; left -= step / now;
    if (step >= room) { i = (i + 1) % N; off = 0; }
  }
  const j = (i + 1) % N, f = clamp(off / T.ds, 0, 1), mix = A => A[i] + (A[j] - A[i]) * f, th = T.th[i] + Math.atan2(Math.sin(T.th[j] - T.th[i]), Math.cos(T.th[j] - T.th[i])) * f;
  o.x = mix(T.x) + mix(T.nx) * a.d; o.z = mix(T.z) + mix(T.nz) * a.d; o.y = mix(T.y) + a.y;
  o.h = th + a.turned * Math.exp(-extra / 0.25); o.v = now * (1 - roll); // it straightens up along the road over a quarter of a second
}
// A report has come in. The car is not jumped to where the new report puts it: the difference from where it was being
// shown (ex, ey, ez, eh) is kept and faded out over a few frames.
// A critically damped spring keeps the speed of a correction continuous across
// packet arrivals. Integrate in real time so a burst does not consume a frame per packet.
function smoothRemote(r, ts) {
  const dt = clamp((ts - (r.smoothAt ?? ts)) / 1000, 0, 0.5);
  r.smoothAt = ts;
  if (!dt) return;
  const rate = 24, fade = Math.exp(-rate * dt);
  for (const key of correctionAxes) {
    const speed = r.ease[key], b = speed + rate * r[key];
    r[key] = (r[key] + b * dt) * fade;
    r.ease[key] = (speed - rate * b * dt) * fade;
  }
}
const correctionAxes = ['ex', 'ey', 'ez', 'eh'];
function mpHeard(m, r, p) {
  const ts = clock() + m.offset, q = r.last, L = m.links.get(r.via), real = p.length >= 14;
  if (p.length >= 15 && L && L.dc != null) p[13] = p[13] - p[14] - L.dc + m.offset; // the time of the report, by the clocks set over the direct link
  if (q && p[13] <= q[13]) return; // a report that arrives after a newer one (the direct link does not keep them in order)
  if (p.length < 14) { p[10] = Math.sin(p[3]) * p[6]; p[11] = Math.cos(p[3]) * p[6]; p[12] = 0; p[13] = ts - 60; }
  if (m.sched) {
    r.ease ??= { ex: 0, ey: 0, ez: 0, eh: 0 };
    smoothRemote(r, ts);
  }
  let ox = 0, oy = 0, oz = 0, oh = 0; if (q) { const w = mpWhere(r, ts, W); ox = w.x; oy = w.y; oz = w.z; oh = w.h; }
  r.last = p; r.s = p[8]; r.crossings = p[9]; if (real && r.hist && tapeOn) r.hist.push(p); // kept for the replay: tapeTrue
  const gap = q ? (p[13] - q[13]) / 1000 : 0;
  if (gap > 0.01 && gap < 0.25) { r.af = clamp((p[6] - q[6]) / gap, -60, 30); r.vy = clamp((p[1] - q[1]) / gap, -15, 15); } else r.af = r.vy = 0;
  if (!q) return;
  const w = mpWhere(r, ts, W), dh = oh - w.h; r.ex += ox - w.x; r.ey += oy - w.y; r.ez += oz - w.z; r.eh += Math.atan2(Math.sin(dh), Math.cos(dh));
  if (Math.hypot(r.ex, r.ez) > 6) {
    r.ex = r.ey = r.ez = r.eh = 0;
    if (r.ease) for (const key of correctionAxes) r.ease[key] = 0;
  } // put back on the track, or a long gap: show it where it is
}
// every frame of a race: tell the room where this car is (30 times a second) and draw the others where they are now
function mpFrame(now, dt) {
  const m = mp, c = S.car, ts = clock() + m.offset;
  if (now - m.sendT > 32) {
    m.sendT = now; m.tick = (m.tick || 0) + 1; const rv = S.rivals, direct = [], via = [];
    for (const r of m.remotes.values()) {
      if (r.bot) continue;
      const L = m.links.get(r.id);
      // Skip superseded positions on a congested channel. Race events still go through.
      if (L?.open && (!L.relay || m.ws.readyState !== 1)) {
        if (!m.sched || L.ch.bufferedAmount < 4096) direct.push(L);
      } else via.push(r.id);
    }
    // straight to each linked player 30 times a second; through the room (players with no direct link, and spectators) 10 times
    // a second, with this car and the AI cars in one message: every room message is billed, and the late-car rule (mpLate) covers the gaps
    const roomNow = (via.length || m.watchers) && m.tick % 3 === 0 && m.ws.readyState === 1 && (!m.sched || m.ws.bufferedAmount < 4096);
    const viaRoom = {}, out = o => {
      const msg = direct.length ? JSON.stringify(o) : null;
      for (const L of direct) { try { L.ch.send(msg); } catch { /* channel closed */ } }
      if (roomNow) Object.assign(viaRoom, o.t === 'bots' ? { l: o.l } : { p: o.p });
    };
    if ((direct.length || roomNow) && (!after || after.why === 'finish')) out({ t: 'pose', p: poseOf(c, S.tc, race ? race.crossings : 0, ts, m.offset) }); // a car that retired or ran out of time is off the track
    if (rv && m.driver === m.id) { // this browser drives the AI cars: tell the others where they are, and when each one finishes
      if (direct.length || roomNow) out({ t: 'bots', l: rv.list.map(r => [r.bot, poseOf(r.car, r.tc, r.crossings, ts, m.offset)]) });
      for (const r of rv.list) if (r.finish && !r.told) { r.told = true; m.ws.send(JSON.stringify({ t: 'finish', b: r.bot, time: +r.finish.toFixed(3) })); }
    }
    if (viaRoom.p || viaRoom.l) m.ws.send(JSON.stringify({ t: 'pose', ...viaRoom, to: via }));
  }
  // the AI cars mind the other players' cars as they mind each other: where each one is along and across the road
  if (S.rivals) { S.rivals.extra.length = 0; for (const r of m.remotes.values()) if (!r.bot && r.last && !r.out) { const q = r.car; locate(S.T, q.x, q.z, q.idx, q); S.rivals.extra.push(q); } }
  const fade = Math.exp(-dt / 0.1), k = Math.min(1, dt * 20);
  for (const r of m.remotes.values()) {
    if (!r.last || r.out) continue;
    if (r.ease) smoothRemote(r, ts);
    else { r.ex *= fade; r.ey *= fade; r.ez *= fade; r.eh *= fade; }
    const w = mpWhere(r, ts - H * 1000, W), q = r.car, p = r.last; // H: this player's own car is drawn one step back too
    q.x = w.x + r.ex; q.y = w.y + r.ey; q.z = w.z + r.ez; q.h = w.h + r.eh; q.vx = w.v; q.ax = r.af || 0; q.roll += (p[4] - q.roll) * k; q.pitch += (p[5] - q.pitch) * k; q.delta += (p[7] - q.delta) * k;
    const turn = q.vx * dt / 0.358; for (let i = 0; i < 4; i++) q.wrot[i] += turn; q.wsteer[0] = q.wsteer[1] = q.delta;
    r.view.update(q, S.T, dt); const d = S.map.at(q.x, q.z); r.dot.setAttribute('cx', d[0]); r.dot.setAttribute('cy', d[1]);
    if (r.wake) { const W = r.wake.DynGCg.pos; W.x = q.z; W.y = q.x; W.az = q.h; r.wake.DynGC.vel.x = mp.finish.has(r.id) ? 0 : q.vx; } // TORCS's x is the game's z; a car that has finished tows nobody
  }
}
// The controller on screen (a setting, off unless asked for: it is for recording a video): a small drawing of a pad whose
// sticks move, triggers fill and buttons light as the player's own controller is used. Nothing is shown without a pad.
const PV = { 0: 'pvA', 1: 'pvB', 2: 'pvX', 3: 'pvY', 4: 'pvLB', 5: 'pvRB', 8: 'pvBack', 9: 'pvStart', 12: 'pvUp', 13: 'pvDown', 14: 'pvLeft', 15: 'pvRight' };
function padView() {
  const p = opts.padView ? padNow() : null; $('padView').classList.toggle('hidden', !p); if (!p) return;
  for (const i in PV) $(PV[i]).classList.toggle('on', !!(p.buttons[i] && p.buttons[i].pressed));
  const trig = (id, b) => { const v = b ? b.value : 0, el = $(id); el.setAttribute('y', (18 - 15 * v).toFixed(1)); el.setAttribute('height', (15 * v).toFixed(1)); };
  trig('pvLT', p.buttons[6]); trig('pvRT', p.buttons[7]);
  const stick = (id, cx, cy, x, y) => { const el = $(id); el.setAttribute('cx', (cx + 6 * (x || 0)).toFixed(1)); el.setAttribute('cy', (cy + 6 * (y || 0)).toFixed(1)); };
  stick('pvLS', 40, 47, p.axes[0], p.axes[1]); stick('pvRS', 93, 66, p.axes[2], p.axes[3]);
}
// Names over the other cars in a race, as the official game shows them: a small tag above each car with its driver's
// name (in a room, another player's car: the name they chose), fading out between 90 and 140 m, and within 100 m the
// distance to it. A car close by that is not in the picture (behind, or beside the cockpit) gets an arrow near the
// bottom of the screen instead, pointing to where it is, with its name and distance: the official game's proximity
// arrows. Both are drawn by the page over the picture, so they are placed after the camera has moved for this frame,
// and both go with the one setting (Names over cars).
const tagAt = new THREE.Vector3(), TAG_UP = 1.35, TAG_NEAR = 90, TAG_FAR = 140, TAG_M = 100, PROX = 35, tagList = [], proxList = [];
function nameTags() {
  const box = $('tags'), arrows = $('prox'); let n = 0; tagList.length = proxList.length = 0;
  const want = (root, name, colour) => {
    tagAt.copy(root.position); tagAt.y += TAG_UP; const far = tagAt.distanceTo(camera.position), gap = Math.hypot(root.position.x - S.car.x, root.position.z - S.car.z); // gap: car to car
    if (far > TAG_FAR && gap > PROX) return;
    tagAt.applyMatrix4(camera.matrixWorldInverse); const vx = tagAt.x, vz = tagAt.z; let seen = vz < -1; // vz: behind the camera when above nought
    if (seen) { tagAt.applyMatrix4(camera.projectionMatrix); seen = Math.abs(tagAt.x) <= 1 && Math.abs(tagAt.y) <= 1.1; }
    if (!seen) { if (gap < PROX && !after) proxList.push({ name, colour, gap, turn: Math.atan2(vx, vz) }); return; } // turn: 0 = straight behind, a quarter turn = level with the camera, to the right when above nought
    const m = !after && gap < TAG_M ? Math.round(gap) : 0;
    if (far <= TAG_FAR) tagList.push({ name, colour, far, m, x: (tagAt.x + 1) / 2 * innerWidth, y: (1 - tagAt.y) / 2 * innerHeight, w: name.length * 7 + 20 + (m ? 34 : 0) });
  };
  camera.updateMatrixWorld();
  if (opts.tags && mp && mp.racing) for (const r of mp.remotes.values()) if (!r.out && r.view.root.visible) want(r.view.root, r.name || r.team.driver || r.team.name, r.team.colour);
  if (opts.tags && S.rivals) for (const r of S.rivals.list) want(r.view.root, r.name || r.team.driver || r.team.name, r.team.colour);
  tagList.sort((a, b) => a.far - b.far); // nearest first: a tag that would lie over a nearer car's tag is left out, so a pack far ahead is not a pile of names
  for (let i = 0; i < tagList.length; i++) {
    const t = tagList[i]; let clear = true; for (let k = 0; k < i && clear; k++) { const o = tagList[k]; if (o.shown && Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 4 && Math.abs(o.y - t.y) < 22) clear = false; }
    if (!(t.shown = clear)) continue;
    const el = box.children[n++] || box.appendChild(Object.assign(document.createElement('i'), { innerHTML: '<b></b><em></em>' })), words = t.m ? t.m + ' m' : '';
    if (el.firstChild.textContent !== t.name) el.firstChild.textContent = t.name; if (el.lastChild.textContent !== words) el.lastChild.textContent = words;
    el.style.cssText = `border-color:${t.colour};opacity:${Math.min(1, (TAG_FAR - t.far) / (TAG_FAR - TAG_NEAR)).toFixed(2)};transform:translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px) translate(-50%,-100%)`;
  }
  for (let i = n; i < box.children.length; i++) box.children[i].style.display = 'none';
  proxList.sort((a, b) => a.gap - b.gap); n = 0;
  for (const p of proxList.slice(0, 3)) { // the three nearest: more would be a crowd of arrows
    const el = arrows.children[n++] || arrows.appendChild(Object.assign(document.createElement('i'), { innerHTML: '<svg viewBox="0 0 24 24"><path d="M12 22 2 4l10 4 10-4z"/></svg><span><b></b><em></em></span>' })), tag = el.lastChild, words = Math.max(1, Math.round(p.gap)) + ' m';
    el.firstChild.style.transform = `rotate(${(-p.turn * 180 / Math.PI).toFixed(0)}deg)`; // the arrow is drawn pointing down: straight behind
    if (tag.firstChild.textContent !== p.name) tag.firstChild.textContent = p.name; if (tag.lastChild.textContent !== words) tag.lastChild.textContent = words;
    el.className = p.gap < 6 ? 'near' : p.gap < 15 ? 'mid' : ''; tag.style.borderColor = p.colour;
    const side = (p.turn < 0 ? -1 : 1) * Math.max(0.2, Math.abs(Math.sin(p.turn)) * 0.36); // never in the middle, where the player's own car is: a car straight behind is shown a little to the side it is on
    el.style.cssText = `transform:translate(${(innerWidth * (0.5 + side)).toFixed(1)}px,${(innerHeight - (dashKind === 'round' ? (PHONE ? 168 : 206) : 150) - (1 - Math.cos(p.turn)) * 70).toFixed(1)}px) translate(-50%,-50%)`; // level with the top of the dials; higher up the further round to the side
  }
  for (let i = n; i < arrows.children.length; i++) arrows.children[i].style.display = 'none';
}
// Contact with the other players' cars, after each step of this player's own car. Each browser moves only its own car:
// here the others are stand-ins (contact.js) put where they are at this step's moment. The other player's browser does the
// same the other way round, so each car gets its own half of the bump.
// mpTs = the room's clock at this frame; mpBack = how far behind that moment the physics is, in seconds.
let mpTs = 0, mpBack = 0; const mpCars = [];
function mpTouch(dt) {
  mpBack -= dt; const ts = mpTs - mpBack * 1000, me = S.car, mine = S.tc.sim.simu.DynGCg.pos, rv = S.rivals; mpCars.length = 0;
  if (after && !rv) return; // out of the race, with no AI cars to look after: nothing here touches anything
  const lap1 = mp.contact === 'lap1', past = n => !lap1 || n >= 2; // 'lap1': no contact for a car still on the opening lap, so the first corner is not a pile-up
  if (!after && past(race.crossings)) mpCars.push(S.tc); // a car that has finished, retired or run out of time touches nobody
  if (rv) for (const r of rv.list) if (past(r.crossings)) mpCars.push(r.tc); // AI cars driven here are real cars: they bump this car, each other and the other players' stand-ins
  for (const r of mp.remotes.values()) {
    if (!r.last || r.out || mp.finish.has(r.id) || !past(r.crossings)) continue; const w = mpWhere(r, ts, W); if (!w.live) continue;
    const x = w.x + r.ex, z = w.z + r.ez; if (!rv && (Math.abs(x - me.x) > 8 || Math.abs(z - me.z) > 8)) continue;
    (r.solid || (r.solid = makeStandIn(S.tc))).set(z, x, mine.z + w.y + r.ey - me.y, w.h + r.eh, w.vZ, w.vX, w.yaw); mpCars.push(r.solid);
  }
  if (mpCars.length > 1) collideCars(mpCars);
}

// Leaderboards. Down the left the circuits (outline, name, how many drivers are on each board); beside them the chosen
// circuit's board (boardview.js): the shared one if it can be reached, else the laps set in this browser.
// Enter on a circuit goes to Race here; Race here opens the circuit screen with that circuit chosen.
let boardFor = null, boardSeq = 0, boardHover = 0;
// Every circuit's outline for the list, in one small file made by the build (vite.config.js), asked for once.
let outlinesAsk = null;
const outlines = () => outlinesAsk || (outlinesAsk = fetch('/circuits/outlines.json').then(r => r.ok ? r.json() : {}).catch(() => ({})));
// The last board seen on each circuit, kept in this browser: the screen shows it at once and the server's answer
// replaces it when it comes. A few circuits are kept; the oldest goes first.
const SEEN = 'apex.boardSeen', SEEN_MAX = 8;
const seenKey = id => id + '|' + (account.me ? account.me.handle : ''); // the answer holds the player's own place, so one copy per name
const boardSeen = id => { try { return (JSON.parse(localStorage.getItem(SEEN)) || {})[seenKey(id)] || null; } catch { return null; } };
function keepBoard(id, data) {
  try { const all = JSON.parse(localStorage.getItem(SEEN)) || {}, k = seenKey(id); delete all[k]; all[k] = data; const ids = Object.keys(all); for (const k of ids.slice(0, Math.max(0, ids.length - SEEN_MAX))) delete all[k]; localStorage.setItem(SEEN, JSON.stringify(all)); } catch { /* storage full or blocked: nothing kept */ }
}
// Asked for once the pointer or keys rest on Leaderboards in the menu (passing over it on the way to another item asks
// for nothing), so the answer is often here by the time it opens.
let warmWait = 0;
function warmBoard() { account.board(S.c.id).catch(() => {}); account.boards().catch(() => {}); outlines(); }
function openBoard(c, back) {
  pick = c || S.c; $('s-board').dataset.back = back || 'menu'; const nav = $('boardCircuits'), seq = ++boardSeq; nav.innerHTML = '';
  for (const c of circuits) {
    const b = document.createElement('button'); b.dataset.c = c.id; b.innerHTML = `<svg viewBox="0 0 46 30" aria-hidden="true"><path/></svg><div><b>${c.id === 'cota' ? 'COTA' : c.name || c.id}</b><span>${c.countryCode ? c.country : 'Test circuit'}</span></div><em></em>`;
    const look = () => { if (pick === c && boardFor === c) return; pick = c; for (const q of nav.children) q.classList.toggle('sel', q === b); drawBoard(c); };
    // a pointer has to rest on a row for a moment: passing over rows on its way does not load each one's board. Nor does
    // the screen opening under a pointer that has not moved (the menu's Leaderboards button sits where a row appears).
    b.onfocus = look; b.onpointermove = () => { clearTimeout(boardHover); boardHover = setTimeout(look, 140); }; b.onpointerleave = () => clearTimeout(boardHover);
    b.onclick = () => { clearTimeout(boardHover); look(); $('boardRace').focus(); };
    c === pick && b.classList.add('sel'); nav.append(b);
    if (c.def) b.querySelector('path').setAttribute('d', outline(c.def.pts, 46, 30, 3)); else outlines().then(o => { if (o[c.id]) b.querySelector('path').setAttribute('d', o[c.id]); else return circuitDef(c).then(() => b.querySelector('path').setAttribute('d', outline(c.def.pts, 46, 30, 3))); }).catch(() => { /* the row keeps its name without an outline */ });
  }
  account.boards().then(r => { if (seq === boardSeq) for (const b of nav.children) { const n = (r.boards[b.dataset.c] || {}).of || 0; b.querySelector('em').textContent = n ? n + (n === 1 ? ' driver' : ' drivers') : ''; } }).catch(() => { /* no counts without the shared leaderboard */ });
  boardFor = null; $('s-board').classList.toggle('inroom', inRoom() && !PHONE); drawBoard(pick); show('board');
}
// The leader's car in the garage behind the board, as the official game's Time Trial leaderboard, with a banner: place,
// name, lap time, team. Their own copy of the car (the shared ones may be racing); the player's car comes back on the menu.
const boardCars = new Map();
async function boardLeader(c, top) {
  const el = $('boardLeader'); el.classList.toggle('hidden', !top); if (!top) return;
  const t = teamOf(top.team) || teamOf(carId);
  $('blName').textContent = top.handle; $('blTime').textContent = fmtLap(top.time); $('blTeam').textContent = t.name; $('blLogo').src = '/teams/' + t.id + '.png'; el.style.setProperty('--team', t.colour);
  if (!inRoom() || PHONE) return;
  let v = boardCars.get(t.id); if (!v) { v = t.id === carId ? view : await loadCar(t.id); boardCars.set(t.id, v); }
  if (state !== 'board' || boardFor !== c || !inRoom() || teamView === v) return;
  if (teamView && teamView !== view && teamView !== v) teamView.root.removeFromParent();
  studio.show(v, t, S.world.scene.environment, true); teamView = v;
}
async function drawBoard(c) {
  boardFor = c; const me = account.me, box = $('boardTable'), own = bestLap(c.id);
  $('boardTitle').textContent = c.fullName || c.name || c.id; $('boardSub').textContent = 'Loading the leaderboard'; $('boardFoot').innerHTML = ''; $('boardLink').classList.toggle('hidden', !c.countryCode); $('boardLink').textContent = 'Copy link';
  const seen = boardSeen(c.id); if (seen) paintBoard(c, seen); else box.innerHTML = waitHtml('Loading the leaderboard');
  let data = null; try { data = await account.board(c.id); } catch { data = null; }
  if (boardFor !== c) return; // the player has moved to another circuit meanwhile
  if (!data && seen) { $('boardSub').textContent = 'The last board seen here. The shared leaderboard cannot be reached right now.'; return; }
  if (!data) { // the shared leaderboard cannot be reached: this browser's own laps, in the same form
    const laps = topLaps(c.id); $('boardSub').textContent = 'Your own laps in this browser. The shared leaderboard cannot be reached right now.';
    box.innerHTML = laps.length ? boardHtml({ rows: laps.map(l => ({ handle: 'You', team: carId, time: l.t, at: l.at })), teams }) : '<p class="none">No lap set here yet. Drive a clean lap and it will show up.</p>'; return;
  }
  keepBoard(c.id, data);
  if (seen && JSON.stringify(seen) === JSON.stringify(data)) return; // what is on screen already
  if (document.activeElement && document.activeElement.id === 'boardName') return; // the player is typing a name into the kept board
  paintBoard(c, data);
}
function paintBoard(c, data) {
  const me = account.me, box = $('boardTable'), own = bestLap(c.id);
  const ask = !me && own > MIN_LAP, rows = data.laps.map(l => ({ ...l, mark: !!me && l.handle === me.handle, you: !!me && l.handle === me.handle }));
  // a player with a lap here and no handle sees that lap where it would stand, marked as not saved, and a field to save it
  let shown = false; if (ask) { const k = rows.filter(l => l.time < own).length; if (k < rows.length || data.of <= rows.length) { rows.splice(k, 0, { handle: 'You (not saved)', team: carId, time: own, unsaved: true, mark: true }); shown = true; } }
  const at = rows.findIndex(l => l.mark), extra = at < 0 && data.me ? { ...data.me, you: true } : null;
  const room = cleanName(settings.get('name', '')).replace(/ /g, '_');
  const save = ask ? `<div class="save"><p class="note">Your best lap here, ${fmtLap(own)}, is not saved. Put a name on it and it goes on this board.</p><div class="field"><input id="boardName" maxlength="16" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Your name, 3 to 16 letters, digits or _" aria-label="Your name on the leaderboard" value="${room.length >= 3 ? room : ''}"><button id="boardGo" class="primary">Save lap</button></div><p id="boardMsg" class="note" role="status"></p></div>` : '';
  $('boardSub').textContent = boardSub(data.of); box.innerHTML = save + boardHtml({ rows, extra, teams, click: true }); fitScreen();
  boardLeader(c, data.laps[0]);
  // under the board: what the player needs for the next place, or how to get on it
  $('boardFoot').innerHTML = at >= 0 ? (shown ? 'Not saved yet. ' : `You are ${placeName(at)} of ${data.of}. `) + nextLine(at + 1, rows[at].time, rows[at - 1])
    : extra ? `You are ${placeName(extra.place - 1)} of ${data.of}. ` + nextLine(extra.place, extra.time, data.ahead)
    : me ? (own ? 'Your best lap here is ' + fmtLap(own) + '.' : 'Set a clean lap here to get on the board.')
    : ask ? '' : 'Set a clean lap here, then put a name on it to get on this board.';
}
// Save lap on the board: the name is claimed, the lap sent, and the Player screen shows the name's code (it is shown once)
$('boardTable').onclick = async e => {
  const who = e.target.closest('button.who'); if (who) return openProfile(who.dataset.h, 'board');
  if (!e.target.closest('#boardGo')) return;
  const c = boardFor, t = bestLap(c.id); $('boardMsg').textContent = '';
  try { const r = await account.claim($('boardName').value.trim()); stat('handle', { why: 'board' }); await account.lap(c.id, carId, t); sendOldLaps(); prefsSync(); menuPlayer(); openAccount(r.code); }
  catch (err) { $('boardMsg').textContent = err.message; }
};
$('boardRace').onclick = () => openSingle(pick);
// Copy link: the address of this circuit's board on the page anyone can open (with the player's own row marked, if they have a name)
$('boardLink').onclick = async () => {
  const b = $('boardLink'), url = location.origin + '/leaderboard?c=' + boardFor.id + (account.me ? '&d=' + encodeURIComponent(account.me.handle) : '');
  try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } catch { b.textContent = 'Could not copy'; }
};

// settings
let CAMS = Object.keys(CAM_NAMES).map(id => ({ id, name: CAM_NAMES[id] })), camIdx = 0, soundOn = settings.get('sound', true) && !Q.has('mute');
let settingsBack = 'menu'; // where Settings was opened from: the main menu, or the pause menu in the middle of a session
function openSettings(from = 'menu') { settingsBack = from; optText(); show('settings'); }
function toggleSound() { soundOn = !soundOn; settings.set('sound', soundOn); audio.setOn(soundOn); }
let camToastT = 0, padBack = false;
const mirrors = makeMirrors(renderer), MIRROR_CAMS = new Set(['cockpit', 'tvpod', 'tvpod-offset', 'nose-alt']);
function nextCamera() { camIdx = (camIdx + 1) % CAMS.length; settings.set('camera', CAMS[camIdx].id); $('camName').textContent = CAMS[camIdx].name; $('camName').classList.add('on'); camToastT = performance.now() + 1400; camSnap = true; }

// ── before the start: fly over the circuit, then the grid and five lights ──
const SHOTS = [{ from: 0.30, span: 0.05, lead: 0.03, side: 130, height: 95, rise: -25, fov: 38 }, { from: 0.62, span: 0.045, lead: 0.035, side: -110, height: 60, rise: 30, fov: 34 }, { from: 0.965, span: 0.02, lead: 0.03, side: 34, height: 26, rise: -14, fov: 40 }];
const SHOT_T = 4.2;
let seqT = 0, lightsOn = 0, lightsOutAt = 0;
function startIntro() {
  if (!mp) settings.set('raced', true); // the menu then offers Race again
  toGrid(); audio.start(); audio.setOn(soundOn);
  const c = S.c; $('introPlace').textContent = [c.city, c.country].filter(Boolean).join(', '); $('introName').textContent = c.fullName || c.name;
  $('introFacts').textContent = [c.lengthKm.toFixed(3) + ' km', c.turns && c.turns + ' turns'].filter(Boolean).join('   ');
  lineupFor = null;
  if (S.rivals && !mp) { const rv = S.rivals; preloadLineup(gridOrder().map(e => e.team.id)).then(() => { lineupFor = rv; }).catch(() => {}); if (!lineupSet && !lineupWait) lineupWait = makeLineup(S.world.scene.environment).then(s => { lineupSet = s; }).catch(() => { /* no driver file: straight to the lights */ }); }
  storyCard();
  seqT = 0; show('intro');
}
// ── the starting grid (lineup.js): after the fly-over, the drivers two at a time, from the front of the grid to the back ──
const PAIR_T = 2;
let lineupSet = null, lineupWait = null, lineupFor = null, lineup = null; // the room, once it has loaded; the field whose suits have all arrived; and the showing in progress: { order, k (pair), t (seconds into it) }
const gridOrder = () => [...S.rivals.list].map(r => ({ team: r.team, slot: r.slot })).concat({ me: true, team: teamOf(carId), slot: storyRun ? storyRun.slot : 1e9 }).sort((a, b) => a.slot - b.slot); // the player starts last, except in a story race
const code3 = e => who(e).normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
function startLineup(order = gridOrder(), pairT = PAIR_T, until = 0) { // until: in a room, the moment (performance.now) the grid must take over
  const c = S.c; lineup = { order, k: -1, t: 0, pairT, until };
  $('luPlace').textContent = (c.fullName || c.name) + ', ' + lapsText(mp && mp.racing ? mp.laps : raceLaps());
  $('luSlots').innerHTML = order.map((e, i) => `<li${e.me ? ' class="me"' : ''} style="top:${(i / order.length * 100).toFixed(2)}%"><i>${i + 1}</i><b>${e.me ? 'You' : ''}</b></li>`).join('');
  scenePass.scene = lineupSet.scene; lens.uniforms.amt.value = 0; $('luFade').style.opacity = '1'; show('lineup'); lineupPair(0);
}
function lineupPair(k) {
  const L = lineup, pair = [L.order[2 * k], L.order[2 * k + 1]]; L.k = k; L.t = 0; lineupSet.show(pair[0].team, pair[1] && pair[1].team);
  pair.forEach((e, j) => {
    const el = $(j ? 'luR' : 'luL'); el.classList.toggle('hidden', !e); if (!e) return;
    const place = placeName(2 * k + j), n = parseInt(place); el.querySelector('.pos').innerHTML = `${n}<sup>${place.slice(String(n).length)}</sup>`;
    el.querySelector('img').src = '/teams/' + e.team.id + '.png'; el.querySelector('em').textContent = e.team.name; const name = who(e), b = el.querySelector('b'); b.textContent = name; b.style.setProperty('--n', Math.max(6, name.length)); el.classList.toggle('me', !!e.me); // a long name is set smaller, to stay clear of the slots
    el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); // the card comes in afresh for each pair
    const li = $('luSlots').children[2 * k + j]; li.classList.add('on'); if (!e.me) li.querySelector('b').textContent = code3(e);
  });
}
// The globe behind the circuit picker (turned to the circuit looked at) and GP World (turned to today's track).
let globe = null, globeFov = 0;
function globeOn(name) {
  if (!globe) { globe = makeGlobe(); globe.places((everyCircuit || []).filter(c => c.startLonLat).map(c => ({ id: c.id, lon: c.startLonLat[0], lat: c.startLonLat[1] }))); }
  if (scenePass.scene !== globe.scene) { globeFov = camera.fov; scenePass.scene = globe.scene; lens.uniforms.amt.value = 0; }
  if (name === 'world') globe.aim(daily.circuit, { dist: 2.4, x: 0, y: -0.12 }); else globe.aim(pick && pick.id, { dist: 4.9, x: 0.34, y: 0.06 });
}
function globeOff() { if (!globe || scenePass.scene !== globe.scene) return; scenePass.scene = S.world.scene; camera.fov = globeFov; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
function lineupOff() { lineup = null; if (lineupSet && scenePass.scene === lineupSet.scene) scenePass.scene = S.world.scene; }
const playMode = () => mp && mp.racing ? 'room' : S.rivals ? 'ai' : 'solo';
function startGrid() {
  saved = null;
  endAfter(); if (S.rivals || (mp && mp.racing)) preloadPodium([carId]);
  linkWake();
  if (!(mp && mp.watching)) stat('drive', { mode: playMode(), circuit: S.c.id, team: carId, ctl: PHONE ? 'touch' : pad.used ? 'pad' : 'keys', cam: CAMS[camIdx].id, room: mp && mp.racing ? mp.room : undefined });
  if (S.rivals) { S.rivals.laps = raceLaps(); S.rivals.level = S.rivals.mixed ? 1 : AI_LEVELS[aiLevel()][1]; } // which plan the rivals drive by was settled when they were brought to the grid (applyLevel)
  const online = !!(mp && mp.racing); race = S.rivals || online ? { crossings: 0, finish: 0, warn: 0, pen: 0, offArmed: true, onT: 0 } : null; $('hud').classList.toggle('race', !!race); $('tower').classList.toggle('hidden', !race); $('towerNet').classList.toggle('hidden', !online); if (race) drawTower();
  stuckT = lostT = backT = 0; $('backTag').classList.add('hidden'); seqT = 0; lightsOn = 0; lightsOutAt = online ? 6 : 5.2 + 0.4 + Math.random() * 1.8; raceT = 0; // online the lights go out at the same moment for everyone
  lapStart = -1; lapValid = true; lapQ = 0; lastLap = 0; best = bestLap(S.c.id); camSnap = true;
  S.sectors.reset(); drawSectors();
  if (race) tapeBegin(); else tape = null;
  rec.begin({ circuit: S.c.id, len: +S.T.len.toFixed(1), car: carId, drive: JSON.stringify(astNow()), laps: raceLaps(), contact: opts.contact, room: online, level: S.rivals ? aiLevel() : '', pace: S.rivals ? S.rivals.level : 0, pro: !!(S.rivals && S.rivals.pro), help: S.rivals && S.rivals.pro && S.rivals.pro.help || null,
    ai: S.rivals ? S.rivals.list.map(r => ({ id: r.id, name: r.name || (r.team && r.team.driver), slot: r.slot, pace: +r.pace.toFixed(4), pro: !!r.pro })) : [] });
  setLights(0); $('lapT').textContent = '0:00.000'; $('lastT').textContent = '–'; $('bestT').textContent = best ? fmtLap(best) : '–';
  storyGrid();
  show('grid'); if (mp && mp.racing && mp.watching) spectate();
}
function setLights(n) { lightsOn = n; S.world.startLights(n); [...$('lights').children].forEach((el, q) => el.classList.toggle('on', q < n)); }

// ── driving ──
const keys = {}, tin = {}, help = {};
// A phone's buttons are heard as keys: pressed through key() like a key press, let go like a key release.
const FAKE = { preventDefault() {} };
const touch = PHONE ? makeTouch($('touch'), { down: c => key(c, FAKE), up: c => { keys[c] = false; } }) : null;
for (const b of $('watchBar').querySelectorAll('button[data-k]')) b.onclick = e => { e.stopPropagation(); key(b.dataset.k, FAKE); keys[b.dataset.k] = false; }; // spectating by touch: the arrow and Enter keys as buttons
const rec = makeRec(); /* on this computer's own copy of the game, every race is recorded for reading afterwards (rec.js) */
let race = null; // in a race against rivals: { crossings: times the player has crossed the line, finish: the time the player completed it }
let after = null; // set once the player is out of the race (finishRace)
let stuckT = 0, lostT = 0, backT = 0; // Beginner level: how long the car has been stuck, or off the road; the race time at which the "put back" note goes
// The player's own driving, for the record (record.js): counted each frame, banked at each lap, at the finish and when
// the driving stops. Auto drive and the slow-down lap after the flag are not the player's driving.
const drove = { m: 0, s: 0 };
function bankDrive() { if (drove.s >= 1) { record.add(drove); drove.m = drove.s = 0; } }
addEventListener('pagehide', bankDrive);
const AUTO_LAPS = Q.has('autolaps') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname); // for checks on this computer only: laps driven by auto drive count
let auto = Q.has('auto'), raceT = 0, lapStart = -1, lapValid = true, lapQ = 0, best = 0, lastLap = 0, camSnap = true, toastT = 0, toastNo = 0;
function input() {
  if (after && after.why === 'watch') { tin.accelAxis = tin.brakeAxis = tin.wheel = 0; tin.help = null; return tin; } // a spectator's own car stays parked, out of sight
  if (after) { if (S.rivals) S.rivals.guest = null; tin.help = null; return S.tc.autoInput(S.line.v, tin, after.t < 2 ? 0.8 : 0.55, S.line, null); } // the slow-down lap drives itself
  if (auto) { // in a race the driver that takes over has the rivals' manners: it goes round cars or follows them, it does not ram them
    const rv = S.rivals; if (rv && !rv.guest) rv.guest = { car: S.car, off: 0, want: 0, cap: Infinity };
    tin.help = null; return S.tc.autoInput(S.line.v, tin, 1, S.line, rv ? rv.guest : null);
  }
  if (S.rivals) S.rivals.guest = null;
  tin.wheel = tin.steer = tin.accelAxis = tin.brakeAxis = undefined;
  tin.left = !!(keys.ArrowLeft || keys.KeyA); tin.right = !!(keys.ArrowRight || keys.KeyD);
  tin.accel = !!(keys.ArrowUp || keys.KeyW); tin.brake = !!(keys.ArrowDown || keys.KeyS || keys.Space);
  const gp = padNow();
  if (gp) {
    const b = gp.buttons, ax = gp.axes[0] || 0;
    if (Math.abs(ax) > 0.06) tin.steer = ax;
    if (b[7] && b[7].value > 0.03) tin.accelAxis = b[7].value;
    if (b[6] && b[6].value > 0.03) tin.brakeAxis = b[6].value;
  }
  const D = astNow(); help.line = S.line; help.brake = D.brake > 0; help.steer = D.steer; help.pace = BRAKE_AST[D.brake][1] || 0.9; help.keys = D.steer === 1 && !OLDKEYS; tin.help = help.brake || D.steer ? help : null;
  if (S.tc.human) { S.tc.human.HCtx.ParamAbs = D.abs; S.tc.human.HCtx.ParamAsr = D.tc; } // anti-lock brakes and traction control: TORCS's own, switched per assist // the driving level's help (torcsCar.js)
  return tin;
}
// how the lap just finished was driven, for the leaderboard (server/open.mjs cleanLapInfo): input, driving level, drive, sectors
function lapInfo() {
  const p = PROFICIENCY.find(([, name]) => name === profNow()), last = S.sectors.view().last;
  return { ctl: PHONE ? 'touch' : pad.used ? 'pad' : 'keys', lvl: p ? p[0] : 'custom', drv: opts.awd ? 'awd' : 'rwd', s: last && last.counted ? last.sectors : undefined };
}
// Align samples to the lap clock, even when a physics tick falls between tape frames.
function daySample(car,t) {
  if (!dayTape) return;
  if (t > 300 || !lapValid) { dayTape = null; return; }
  const lag = t - dayTape.n / TAPE_HZ;
  if (lag < 0) return;
  const sh = Math.sin(car.h), ch = Math.cos(car.h), vy = car.vy || 0;
  dayTape.add([{ x:car.x - (sh*car.vx + ch*vy)*lag, y:car.y, z:car.z - (ch*car.vx - sh*vy)*lag,
    h:car.h - (car.r || 0)*lag, roll:car.roll, pitch:car.pitch, delta:car.delta, v:car.vx,
    dist:car.s, rpm:car.rpm, thr:car.thr, gear:car.gear, brake:car.brk > 0.05 || car.ax < -6 }]);
}
function lapDone(time) {
  rec.mark('lap', { t: +raceT.toFixed(3), time: +time.toFixed(3), clean: lapValid });
  stat('lap', { mode: playMode(), circuit: S.c.id, team: carId, time: +time.toFixed(3), n: lapValid ? 1 : 0 });
  bankDrive(); record.add({ laps: 1, clean: lapValid ? 1 : 0 });
  lastLap = time; const pb = lapValid && time > MIN_LAP && (!best || time < best); // a time of 20 s or less is no lap of any circuit: shown, never kept as a best
  // what the servers answer is added to the note under the lap time, while that lap's note is still up
  const lapNo = ++toastNo, bits = { board: '', today: '' }, c = S.c, tell = () => { if (lapNo === toastNo && toastT && S.c === c) $('lapToast').lastElementChild.textContent = (pb ? 'New best lap' : '+' + (time - best).toFixed(3) + ' to your best') + bits.board + bits.today; };
  if (lapValid) {
    addLap(c.id, time);
    if (pb) { best = time; account.lap(c.id, carId, time, lapInfo()).then(r => { if (r) { bits.board = ` · ${r.place} of ${r.of} on the leaderboard`; tell(); } }); }
    if (DAILY && time > MIN_LAP) daily.lap(c.id, carId, time, dayTape).then(r => { if (r) { bits.today = ` · today's track: ${placeName(r.place - 1)} of ${r.of}`; tell(); } }); // today's track: the best clean lap of the day
  }
  S.ghost.finish(time, lapValid);
  $('lastT').textContent = fmtLap(time); $('bestT').textContent = best ? fmtLap(best) : '–';
  const el = $('lapToast'); el.firstElementChild.textContent = fmtLap(time);
  el.lastElementChild.textContent = !lapValid ? (auto ? 'Auto drive lap: not counted' : 'Lap did not count: all four wheels left the track or the car drove itself') : pb ? 'New best lap' : '+' + (time - best).toFixed(3) + ' to your best';
  el.className = 'on ' + (!lapValid ? 'bad' : pb ? 'best' : ''); toastT = performance.now() + 4500;
}
// Slipstream, by TORCS's own rule (torcs/aero.js): a car close behind another, going the same way, meets less air, and
// so does the car in front, a little. In TORCS every car is in one simulation; here each has its own, so each is told
// which others are about: the AI cars driven in this browser, and in a room the other players' cars (a small stand-in
// each, moved to where that car is drawn every frame). Linked afresh at each start.
// What the player sees of it (tow.js): streaks of air past the car and a small tag by the dials, as strong as the tow
// is at that moment (car.towK from the aero: 1 = clean air). towTest = a strength forced by a test, or -1.
const tow = makeTow(); let towNow = 0, towTest = -1;
function towShow(car, dt) {
  if (tow.mesh.parent !== view.root) view.root.add(tow.mesh);
  const air = S.tc.sim.simu.towK, want = towTest >= 0 ? towTest : state === 'drive' && !after && car.vx > 15 && air < 0.95 ? Math.min(1, (0.95 - air) / 0.45) : 0;
  towNow += (want - towNow) * Math.min(1, dt * 5); tow.update(towNow, car.vx, dt); $('towTag').classList.toggle('on', towNow > 0.12); $('rdState').classList.toggle('on', towNow > 0.12); $('rdIcons').classList.toggle('on', towNow > 0.12);
}
const wakeOf = () => ({ DynGCg: { pos: { x: 0, y: 0, az: 0 } }, DynGC: { vel: { x: 0 } }, aero: { Cd: S.tc.sim.simu.aero.Cd } });
function linkWake() {
  const here = [S.tc, ...(S.rivals ? S.rivals.list.map(r => r.tc) : [])].map(t => t.sim.simu), far = mp && mp.racing ? [...mp.remotes.values()].map(r => r.wake = wakeOf()) : [];
  for (const c of here) c.wake = here.filter(o => o !== c).concat(far);
}
function simStep(dt) {
  const car = S.car, T = S.T;
  if (state === 'grid') { S.tc.step(input(), true); if (S.rivals) S.rivals.step(car, true, 0); rec.step(0, 0, car, T, tin, auto, S.rivals && S.rivals.list, 0, 1); return; }
  const gone = after && after.why !== 'finish'; // retired or out of time: this player's car is off the track
  raceT += dt; if (!gone) S.tc.step(input());
  const warm = !!(mp && mp.warm); // a room's warm-up: the AI cars wait on the grid, nothing touches, no lap is timed
  if (S.rivals) { if (warm) S.rivals.step(car, true, 0); else S.rivals.step(gone ? null : car, false, raceT); if (opts.contact && !(mp && mp.racing)) collideCars(after ? after.rest : S.everyone); } // in a room, mpTouch does the contact
  if (mp && mp.racing && !warm && mp.contact !== 'off') mpTouch(dt);
  if (after) return; // this player's race is run: no more laps are timed
  rec.step(raceT, 1, car, T, tin, auto, S.rivals && S.rivals.list, race ? race.crossings : 0, S.tc.sim.simu.towK);
  // Back on the road (automatic): a car that has been trying to move and going nowhere for 3 s (against a barrier, beached), or that has
  // had all four wheels off the road for 6 s, is put back in the middle of the road, as the R key does.
  if (astNow().back && !auto && !tut && !(mp && mp.racing)) { // never in a room (Gourav, 12 Dec): the car stays where it is
    const slow = Math.hypot(car.vx, car.vy) < 2, trying = tin.accel || tin.brake || (tin.accelAxis || 0) > 0.2 || (tin.brakeAxis || 0) > 0.2;
    lostT = car.grassWheels === 4 ? lostT + dt : 0; stuckT = slow && trying && raceT > 4 ? stuckT + dt : 0;
    if (stuckT > 3 || lostT > 6) { rec.mark('back', { t: +raceT.toFixed(3), why: stuckT > 3 ? 'stuck' : 'off the road' }); stuckT = lostT = 0; S.tc.place(S.car.s, 0); if (lapStart >= 0) lapValid = false; backNote('Back on the road'); }
  }
  // Track limits in a race, as the official game has them: each time all four wheels leave the road at speed is one
  // warning; the third brings the black and white flag, and every one after it adds 5 s to the race time. A trip counts
  // once, and the next counts only after a second back on the road.
  if (race && !race.finish && !auto && !tut && !(mp && mp.warm) && raceT > 3) {
    if (car.grassWheels === 4 && race.offArmed && car.vx > 15) { race.offArmed = false; race.warn++; trackLimits(); }
    else if (car.grassWheels === 0) { race.onT += dt; if (race.onT > 1) race.offArmed = true; } else race.onT = 0;
  }
  if ((car.grassWheels === 4 || (auto && !AUTO_LAPS)) && lapValid && lapStart >= 0) lapValid = false; // all four wheels off the road: this lap is not kept (nothing on screen says so: Gourav asked for the message to go)
  if (lapStart >= 0) { S.ghost.sample(raceT - lapStart, car); daySample(car,raceT - lapStart); }
  S.sectors.update(car.s, raceT, lapValid);
  // A crossing of the line ends a lap only if the car has been round it: through each quarter of the lap in turn since the
  // last crossing that counted (lapQ). Without that, backing over the line and coming forward again was a lap of half a second.
  const q = Math.min(3, Math.floor(4 * car.s / T.len)); if (q === lapQ + 1) lapQ = q;
  if (!warm && car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0 && (lapStart < 0 || lapQ === 3)) {
    if (lapStart >= 0) { S.sectors.finish(raceT, lapValid); lapDone(raceT - lapStart); }
    lapStart = raceT; lapValid = true; lapQ = 0; S.ghost.begin(); S.sectors.start(raceT);
    dayTape = DAILY && S.c.id === daily.circuit ? makeTape({ cars:[{}], shape:shapeOf(S.c.def.pts) }) : null;
    daySample(car,0);
    if (race && ++race.crossings === raceLaps() + 1) finishRace();
  }
}
const gp = {};
function drawGhost() {
  const elapsed = raceT - lapStart;
  const on = !race && !mp && lapStart >= 0 && (dayGhost && dayGhost.head.circuit === S.c.id
    ? elapsed <= (dayGhost.n - 1) / dayGhost.hz && poseAt(dayGhost,0,elapsed,gp)
    : opts.ghost && S.ghost.pose(elapsed, gp));
  ghostView.root.visible = !!on; $('miniGhost').style.display = on ? '' : 'none';
  if (!on) return;
  ghostView.root.position.set(gp.x, gp.y, gp.z); ghostView.root.rotation.set(gp.pitch, gp.h, gp.roll); ghostView.rig.position.z = view.rig.position.z;
  const m = S.map.at(gp.x, gp.z); $('miniGhost').setAttribute('cx', m[0]); $('miniGhost').setAttribute('cy', m[1]);
}
let hudT = 0, towerT = 0;
// The three sector cells, the gap to the best lap and the optimal lap, in the lap box (sums: src/sectors.js). A cell is
// purple for the best that sector has ever been, green for better than the best lap's, yellow for slower; a lap that will
// not count shows no colours and no gap. The gap is shown only when the lap it is measured against is the best lap on
// show (a best lap from before sectors were kept has no times round the lap to measure against).
function drawSectors() {
  const v = S.sectors.view(), el = $('secs').children;
  for (let i = 0; i < 3; i++) {
    const s = v.sectors[i], e = el[i], cls = s.live ? 'live' : (s.time == null ? '' : s.state === 'none' ? 'done' : s.state) + (s.old ? ' old' : ''), txt = s.live ? 'S' + (i + 1) + ' ' + Math.max(0, v.running).toFixed(1) : s.time == null ? 'S' + (i + 1) : fmtSector(s.time);
    if (e.className !== cls) e.className = cls; if (e.textContent !== txt) e.textContent = txt;
    if (s.live) { const a = i ? S.sectors.lines[i - 1] : 0, b = i < 2 ? S.sectors.lines[i] : S.T.len; e.style.setProperty('--p', (clamp((S.car.s - a) / (b - a), 0, 1) * 100).toFixed(1) + '%'); } // the bar along the top of the sector being driven fills as the car goes through it
  }
  const g = $('lapGap'), show = v.gap != null && v.counts && Math.abs(v.best - best) < 0.002;
  g.textContent = show ? (v.gap < 0 ? '-' : '+') + Math.abs(v.gap).toFixed(2) : ''; g.className = v.gap < 0 ? 'down' : 'up';
  // an optimal lap slower than the best lap on show (a best from before sectors were kept) says nothing
  const o = v.optimal == null || (best && v.optimal > best + 0.0005) ? '–' : fmtLap(v.optimal);
  if ($('optT').textContent !== o) $('optT').textContent = o;
  const p = show && v.predicted != null ? fmtLap(v.predicted).slice(0, -1) : '–'; if ($('predT').textContent !== p) $('predT').textContent = p; // the lap this one is heading for: the best lap and the gap so far
  $('lap').classList.toggle('off', v.on && !v.counts);
}
function roundDash(car, f) {
  const pct = Math.round(f * 100) + '%';
  // The right rim falls with each upshift. The green band on the left leads the fill up to the shift point.
  const sweep = (f * RD.sweep).toFixed(1) + ' 360';
  rdBack.classList.toggle('tow', towNow > .12);
  rdBand.setAttribute('stroke-dasharray', sweep);
  rdTach.setAttribute('stroke-dasharray', sweep);
  rdRim.setAttribute('stroke-dasharray', (Math.min(f + .29, RD.rim) * RD.sweep).toFixed(1) + ' 360');
  if ($('rdRev').textContent !== pct) $('rdRev').textContent = pct;
  $('rdBrk').style.width = (clamp(car.brk || 0, 0, 1) * RD.pedal).toFixed(1) + 'px';
  $('rdThr').style.width = (clamp(car.thr || 0, 0, 1) * RD.pedal).toFixed(1) + 'px';
}
function updateGear(car) {
  const gTxt = String(car.gear < 0 ? 'R' : car.gear === 0 ? 'N' : car.gear);
  if (gTxt !== $('gear').textContent) { // roll the number: up on an upshift, down on a downshift
    const was = $('gear').textContent, win = $('gearWin'); $('gearOld').textContent = was; $('gear').textContent = gTxt;
    win.classList.remove('up', 'down'); void win.offsetWidth; win.classList.add(car.gear > (was === 'R' ? -1 : was === 'N' ? 0 : +was) ? 'up' : 'down');
  }
}
function hud(now) {
  const car = S.car, sp = Math.hypot(car.vx, car.vy), round = dashKind === 'round';
  $('speed').firstElementChild.textContent = Math.round(sp * 3.6);
  $('rpmT').textContent = round ? Math.round(car.rpmReal || 0) : Math.round((car.rpmReal || 0) / 10) * 10;
  const f = clamp((car.rpm - 4000) / 8500, 0, 1);
  if (round) {
    roundDash(car, f);
    updateGear(car); // Start the roll on the same frame as the lights, before the 80 ms HUD throttle.
  } else {
    $('revs').firstElementChild.style.width = f * 100 + '%';
    $('revs').classList.toggle('hot', car.rpm > 11300);
  }
  const lit = round ? (f - .8) / (RD.rim - .8) : (f - .72) / (.94 - .72);
  const n = car.gear > 0 ? Math.round(clamp(lit, 0, 1) * 7) : 0, sh = $('shift');
  if (sh.dataset.n !== String(n)) {
    sh.dataset.n = n;
    [...sh.children].forEach((d, k) => d.classList.toggle('on', k < n));
    sh.classList.toggle('max', n === 7);
    rdBack.querySelector('.up').classList.toggle('on', n === 7);
  }
  $('autoTag').classList.toggle('hidden', !auto);
  drawMap(car); if (tut) coach(now);
  storyHud(now);
  if (S.rivals) for (const r of S.rivals.list) { const q = S.map.at(r.car.x, r.car.z); r.dot.setAttribute('cx', q[0]); r.dot.setAttribute('cy', q[1]); }
  if (now - hudT < 80) return; hudT = now;
  if (race && now - towerT > 200) { towerT = now; drawTower(); if (mp && mp.racing) clockText(); }
  drawLiveScreen(now);
  if (!round) updateGear(car);
  view.screen({ gear: $('gear').textContent, kmh: Math.round(sp * 3.6), lap: race ? Math.min(raceLaps(), Math.max(1, race.crossings)) + '/' + raceLaps() : '', revs: clamp((car.rpm - 4000) / 8500, 0, 1) });
  if (lapStart >= 0) { $('lapT').textContent = fmtLap(raceT - lapStart); drawSectors(); }
  if (toastT && now > toastT) { $('lapToast').className = ''; toastT = 0; }
  if (backT && raceT > backT) { $('backTag').classList.add('hidden'); backT = 0; }
  if (mp && mp.warm && now - warmT > 250) { warmT = now; drawWarm(); }
  if (camToastT && now > camToastT) { $('camName').classList.remove('on'); camToastT = 0; }
}

// ── the driving lessons ──
// A first visit goes from the title straight onto the track, alone, with five short lessons shown one at a time. Each
// has a bar that fills as the player does the thing; two of them move on by themselves after a few seconds. Then a
// card offers an easy first race. Enter skips the lessons; "How to drive" on the main menu runs them again.
// p(car, lesson, seconds since the last frame) returns how much to add to the lesson's bar (0..1 fills it).
const LESSONS = [
  { name: 'Accelerate', get keys() { return `Hold ${caps('accel')}.`; }, pad: 'Hold the right trigger.', touch: 'Hold <kbd>Go</kbd> under your right thumb.', more: 'Keep it down along the straights.', p: c => c.vx * 3.6 >= 100 ? 1 : 0, show: c => clamp(c.vx * 3.6 / 100, 0, 1) },
  { name: 'Steer', get keys() { return `Turn with ${caps('left', 'right')}.`; }, pad: 'Turn with the left stick.', touch: 'Turn with the two arrows under your left thumb.', more: 'Follow the line painted on the road.', p: (c, L, dt) => tin.left || tin.right || Math.abs(tin.steer || 0) > 0.2 ? dt / 0.8 : 0 },
  { name: 'Brake', get keys() { return `Slow down with ${caps('brake')}.`; }, pad: 'Slow down with the left trigger.', touch: 'Slow down with <kbd>Brake</kbd>.', more: 'Where the line turns red you are too fast for the corner. At the Beginner and Standard levels the car also brakes for you.', p: (c, L, dt) => c.brk > 0.2 && c.vx > 10 ? dt / 0.8 : 0 },
  { name: 'Back on the road', get keys() { return `Spun or stuck? Press ${caps('reset')}.`; }, pad: 'Spun or stuck? Press Back.', touch: 'Spun or stuck? Tap the round arrow at the top.', more: 'It puts the car back on the road.', p: (c, L, dt) => tut.keys.KeyR ? 1 : dt / 9 },
  { name: 'Camera', get keys() { return `Press ${caps('camera')} for another view.`; }, pad: 'Press Y for another view.', touch: 'Tap the camera at the top for another view.', get more() { return PHONE ? '' : keyText('map') + ' changes the map in the corner.'; }, p: (c, L, dt) => tut.keys.KeyC ? 1 : dt / 9 }
];
let tut = null;
function startLessons() {
  if (busy) return; dropRivals(); auto = false; tut = { i: -1, fill: 0, t: 0, doneAt: 0, keys: {} };
  $('coach').classList.remove('hidden', 'done'); $('coachSkip').textContent = PHONE ? 'Tap here to skip the lessons' : pad.used ? 'Start: pause' : 'Enter: skip the lessons'; coachText(); startGrid();
}
function coachText() {
  const L = LESSONS[tut.i];
  $('coachN').textContent = L ? `Lesson ${tut.i + 1} of ${LESSONS.length}` : 'The start'; $('coachT').textContent = L ? L.name : 'Wait for the lights';
  $('coachP').innerHTML = L ? `${PHONE ? L.touch : pad.used ? L.pad : L.keys} ${L.more}` : 'Five red lights come on one by one. When they all go out, go.';
  $('coachBar').firstElementChild.style.width = '0%'; $('coach').classList.remove('done');
}
function coach(now) {
  const dt = Math.min(0.1, (now - (tut.t || now)) / 1000); tut.t = now;
  if (tut.i < 0) { if (state === 'drive') { tut.i = 0; tut.keys = {}; coachText(); } return; }
  if (state !== 'drive') return;
  const L = LESSONS[tut.i];
  if (tut.doneAt) { if (now - tut.doneAt > 900) { tut.doneAt = 0; tut.fill = 0; tut.keys = {}; if (++tut.i >= LESSONS.length) endLessons(); else coachText(); } return; }
  tut.fill = Math.min(1, tut.fill + L.p(S.car, L, dt));
  $('coachBar').firstElementChild.style.width = Math.round((L.show && tut.fill < 1 ? L.show(S.car) : tut.fill) * 100) + '%';
  if (tut.fill >= 1) { tut.doneAt = now; $('coach').classList.add('done'); $('coachBar').firstElementChild.style.width = '100%'; }
}
function endLessons() {
  tut = null; settings.set('tutored', true); $('coach').classList.add('hidden'); for (const k in keys) keys[k] = false; audio.quiet(); toGrid();
  $('readyLine').textContent = astOn(opts.ast) ? `You are driving with ${astOn(opts.ast)} of 7 assists on. When you want more of the control yourself, switch some off in Settings, Assists.` : 'All assists are off: braking and steering are all yours.';
  show('ready'); $('readyList').firstElementChild.focus();
}
// A phone has no lessons (the card lay over the race): its first visit opens the first-race card, with one line on the buttons.
function phoneFirst() {
  settings.set('tutored', true); toGrid();
  $('readyLine').textContent = 'Steer with the two arrows under your left thumb. Brake and Go are under your right. With the braking assist on, the car also brakes for the corners.';
  show('ready');
}
$('readyList').onclick = async e => {
  const b = e.target.closest('button'); if (!b || busy) return; const a = b.dataset.ready;
  if (a === 'first') { // five cars, easy, two laps: kept as this player's settings, bar the two laps
    opts.rivals = 5; settings.set('rivals', 5); opts.level = 'easy'; settings.set('level', 'easy'); opts.laps = 2; optText();
    await setupRivals(); startIntro();
  } else if (a === 'setup') openSingle(); else show('menu');
};

// ── the player's own keys (keymap.js) ──
// The Keys screen: one row per action, its main and second key. Pick a key, then press the new one; Esc cancels.
function html(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
function drawKeys() {
  $('keyRows').innerHTML = ACTIONS.map(([id, name]) => `<div class="kRow"><span>${name}</span>` + [0, 1].map(k => {
    const c = keysOf(id)[k], on = capture && capture.id === id && capture.k === k;
    return `<button data-a="${id}" data-k="${k}"${on ? ' class="wait"' : c ? '' : ' class="none"'} aria-label="${name}, ${k ? 'second' : 'main'} key">${on ? 'Press a key' : c ? `<kbd>${html(label(c))}</kbd>` : 'None'}</button>`;
  }).join('') + '</div>').join('');
  $('keysDefault').disabled = isDefault();
}
const slotButton = (id, k) => $('keyRows').querySelector(`[data-a="${id}"][data-k="${k}"]`);
function openKeys() { capture = null; $('keysNote').textContent = ''; drawKeys(); show('keys'); }
// the controls tester (controls.js), opened from the Keyboard / Controller / Touch chip in the menu bar
let controls = null; // made on first use (pad is declared further down)
const openControls = name => (controls || (controls = makeControls({ $, padNow, pad, PHONE, openKeys, ACTIONS, keysOf, label, getState: () => state, show }))).open(name);
$('menuDev').onclick = () => openControls();
$('menuDev').onmouseenter = () => $('menuDev').focus(); $('menuDev').onfocus = () => { $('menuHelp').textContent = $('menuDev').dataset.help; };
// Install the game as an app: the browser's own box, or on an iPhone the Share steps (src/install.js)
const installShow = () => $('menuInstall').classList.toggle('hidden', !installWay());
const installSteps = on => { $('installCard').classList.toggle('hidden', !on); if (on) $('installOk').focus(); else if (state === 'menu') $('menuInstall').focus(); };
onInstallChange(installShow); installShow();
$('menuInstall').onclick = () => installNow(() => installSteps(true));
$('menuInstall').onmouseenter = () => $('menuInstall').focus(); $('menuInstall').onfocus = () => { $('menuHelp').textContent = $('menuInstall').dataset.help; };
$('installOk').onclick = () => installSteps(false);
$('installCard').onclick = e => { if (e.target === $('installCard')) installSteps(false); };
addEventListener('keydown', e => { if (e.code === 'Escape' && !$('installCard').classList.contains('hidden')) { e.stopImmediatePropagation(); installSteps(false); } }, true);
function startCapture(id, k) {
  capture = { id, k }; drawKeys(); slotButton(id, k).focus();
  $('keysNote').textContent = PHONE ? 'Press the new key. Tap it again to cancel.' : 'Press the new key. Esc cancels.';
}
function endCapture(line) {
  const c = capture; capture = null; drawKeys(); $('keysNote').textContent = line; optText();
  if (c && state === 'keys') slotButton(c.id, c.k).focus();
}
function takeKey(e) {
  const code = e.code;
  if (code === 'Escape') return endCapture('');
  if (e.ctrlKey || e.metaKey || (e.altKey && !/^Alt/.test(code))) { $('keysNote').textContent = 'Press the key on its own, without Ctrl, Alt or Cmd.'; return; }
  if (kept(code)) { $('keysNote').textContent = keptWhy(code) + '. Press another key, or Esc to cancel.'; return; }
  capUp = code; endCapture(setKey(capture.id, capture.k, code));
}
$('keyRows').onclick = e => { const b = e.target.closest('button[data-a]'); if (!b) return; const id = b.dataset.a, k = +b.dataset.k; if (capture && capture.id === id && capture.k === k) endCapture(''); else startCapture(id, k); };
$('keysDefault').onclick = () => { resetKeys(); capture = null; drawKeys(); optText(); $('keysNote').textContent = 'Every key is back to the default.'; slotButton('accel', 0).focus(); };
// Settings: the keyboard's keys as they are now
function keyList() {
  const row = (k, d) => `<dt>${html(k)}</dt><dd>${d}</dd>`;
  $('keyList').innerHTML = row(keyText('accel'), 'Throttle') + row(keyText('brake'), 'Brake, and reverse when stopped') + row(keyText('left', 'right'), 'Steer')
    + row(keyText('reset'), 'Back on track (the lap will not count)') + row(keyText('camera'), 'Next camera') + row('Esc', 'Pause');
}
keyList();
readLayout(() => { optText(); if (state === 'keys') drawKeys(); if (tut) coachText(); }); // the letters printed on the player's own keyboard

// ── keys ──
// One place for every key, whether it came from the keyboard or from a controller button standing in for it.
// e = the keyboard event (absent for a controller).
function key(code, e) {
  if (paddock.dialog.open) { if (code === 'Escape') paddock.dialog.close(); return; }
  inputAt = performance.now(); if (mp && mp.idle) mpHere();
  if (capture) { if (code === 'Escape') endCapture(''); return; } // a controller's B while the Keys screen waits for a key
  if (driveAsk()) { askKey(code); return; } // the drive choice is open over the menu
  if (state === 'today' && code === 'Escape') { $('dayBack').click(); return; }
  if (state === 'replay') { rpKey(code, e); return; }
  if (state === 'multi' && mp?.sched && mp.lobby && code === 'Escape') { $('qmLeave').click(); return; }
  if (code === 'KeyR' && state === 'multi' && !mp?.sched && mp && mp.lobby && !mp.watching && mp.host !== mp.id) { $('mpReady').click(); return; } // a guest readies up
  if (mp && mp.watching && mp.racing && (state === 'drive' || state === 'grid')) { // a spectator: change car, see the result once it is over, or go
    if (code === 'Escape') mpLeave(); else if (code === 'ArrowLeft' || code === 'ArrowRight') watchStep(code === 'ArrowLeft' ? -1 : 1); else if ((code === 'Enter' || code === 'Space') && state === 'drive') toResults(); else if (code === 'KeyM') toggleSound();
    return;
  }
  if (after && state === 'drive') { // out of the race: Enter skips the finish shot or opens the result, left and right change the car being watched
    if (code === 'Escape') { audio.quiet(); pausedFrom = state; show('pause'); }
    else if (code === 'Enter' || code === 'Space') { e && e.preventDefault(); if (after.why === 'finish' && after.t < MOMENT) after.t = MOMENT; else if (mp && mp.racing) toResults(); }
    else if (code === 'ArrowLeft' || code === 'ArrowRight') watchStep(code === 'ArrowLeft' ? -1 : 1);
    else if (code === 'KeyM') toggleSound(); else if (code === 'KeyN') nextMap(); else if (code === 'KeyF') { showFps = !showFps; $('fps').textContent = ''; }
    return;
  }
  if (state === 'drive' || state === 'grid') {
    if (e) keys[code] = true;
    if (code === 'KeyC') nextCamera();
    if (code === 'KeyN') nextMap();
    if (tut) { if (code === 'Enter') { e && e.preventDefault(); endLessons(); return; } tut.keys[code] = true; }
    if (code === 'KeyM') toggleSound();
    if (code === 'KeyL') { opts.line = !opts.line; settings.set('line', opts.line); }
    if (code === 'KeyP' && !(mp && mp.racing)) auto = !auto; // no Auto drive in a race against other players
    if (code === 'KeyF') { showFps = !showFps; $('fps').textContent = ''; }
    if (code === 'KeyR' && state === 'drive' && mp && mp.racing) backNote(`${keyText('reset')} (back on the road) does not work in multiplayer rooms`); // Gourav, 12 Dec: no putting the car back by hand in a room
    else if (code === 'KeyR' && state === 'drive') { S.tc.place(S.car.s, 0); if (lapStart >= 0) lapValid = false; }
    if (code === 'Enter' && mp && mp.warm && mp.host === mp.id) mpGoNow(); // the host starts the race from the warm-up
    if (code === 'Escape') { for (const k in keys) keys[k] = false; audio.quiet(); pausedFrom = state; show('pause'); }
    return;
  }
  // preventDefault: otherwise the same key press also presses whichever button the next screen focuses
  if (state === 'title') { if (code === 'Enter' || code === 'Space') { e && e.preventDefault(); $('titleGo').click(); } return; }
  if (state === 'intro' || state === 'lineup') { if (code === 'Enter' || code === 'Space' || code === 'Escape') { e && e.preventDefault(); startGrid(); } return; }
  if (state === 'podium') { if (code === 'Enter' || code === 'Space' || code === 'Escape') { e && e.preventDefault(); toResults(); } return; }
  if (state === 'story' && code === 'Escape' && storyRoom.esc()) return;
  // minus and plus change the number on the tile that has the keyboard, where it has one (race length)
  if (/^(Minus|NumpadSubtract|Equal|NumpadAdd)$/.test(code)) { const a = document.activeElement, st = a && a.querySelector && a.querySelector(`[data-step="${/Minus|Subtract/.test(code) ? -1 : 1}"]`); if (st && !a.disabled) st.click(); return; }
  // the circuit screen: up from any card goes to Continue, and down from the buttons goes back to the chosen card (the
  // nearest card below them is another circuit, and a card that has the keyboard is the chosen one)
  const at = document.activeElement;
  if (state === 'single' && code === 'ArrowUp' && at && at.closest('#circuitList')) $('toSetup').focus();
  else if (state === 'single' && code === 'ArrowDown' && at && at.closest('#pickGo')) { const b = document.querySelector('#circuitList button.sel:not([hidden])') || document.querySelector('#circuitList button:not([hidden])'); if (b) b.focus(); }
  else if (state === 'team' && /^Arrow/.test(code) && at && at.closest('#paintBox')) paintKeys(code, at);
  else if (state === 'news' && (code === 'ArrowLeft' || code === 'ArrowRight')) wnGo(wn.i + (code === 'ArrowLeft' ? -1 : 1));
  else if (state === 'menu' && (code === 'ArrowLeft' || code === 'ArrowRight') && at && at.id === 'menuNews') newsGo(news.i + (code === 'ArrowLeft' ? -1 : 1));
  else if (state === 'assists' && (code === 'ArrowLeft' || code === 'ArrowRight') && at && at.closest('.arow')) { if (!at.disabled) stepAst(at.dataset.a, code === 'ArrowLeft' ? -1 : 1); }
  else if (state==='team' && at?.closest('#teamRow') && /^Arrow/.test(code)) {
    const row=[...$('teamRow').children],dir=['ArrowLeft','ArrowUp'].includes(code)?-1:1;
    const b=row[(row.indexOf(at)+dir+row.length)%row.length]; b.focus();previewTeam(b.dataset.team);
  }
  else if (code === 'ArrowDown') moveFocus(0, 1); else if (code === 'ArrowUp') moveFocus(0, -1); else if (code === 'ArrowRight') moveFocus(1, 0); else if (code === 'ArrowLeft') moveFocus(-1, 0);
  else if (code === 'Enter' && !e) { const b = document.activeElement; if (b && b.tagName === 'BUTTON' && b.closest('.screen.on')) b.click(); else moveFocus(0, 1); } // a keyboard's Enter presses the button by itself
  else if (code === 'Escape') { if (state === 'pause') resume(); else if (state === 'team') {if($('s-team').classList.contains('painting')) $('paintDone').click();else closeTeam();} else { const back = state === 'settings' ? settingsBack : $('s-' + state).dataset.back; if (state === 'board' && back === 'single') openSingle(pick); else if (back) show(back); } }
}
addEventListener('keydown', e => {
  if (capture) { e.preventDefault(); if (!e.repeat) takeKey(e); return; }
  if (e.target.tagName === 'INPUT') { // typing: only Enter, Esc and up/down are the game's
    usePad(false);
    if (e.code === 'Enter') { e.preventDefault(); const b = e.target.parentElement.querySelector('button'); if (b) b.click(); else key('ArrowDown', e); } else if (e.code === 'Escape' || e.code === 'ArrowUp' || e.code === 'ArrowDown') { e.preventDefault(); key(e.code, e); } // a field with no button of its own (the name): Enter moves on
    return;
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat && (state === 'drive' || state === 'grid')) return;
  usePad(false); let code = e.code;
  // driving: the player's key stands for the default key of its place (keymap.js); out of the race only sound and map follow it
  if (state === 'drive' || state === 'grid') {
    const c = inside(code);
    if (after) { if (c === 'KeyM' || c === 'KeyN') code = c; } else { if (c !== code) e.preventDefault(); if (!c) return; code = c; }
  }
  key(code, e);
});

// ── controller ──
// Menus: d-pad or left stick moves, A selects, B goes back, Start pauses and resumes.
// Driving: left stick steers, the triggers are throttle and brake (read in input()), Y camera, X driving line, Back puts the
// car on the track, Start pauses. Button numbers are the browser's standard layout, the same on Xbox and PlayStation pads.
const pad = { was: [], dir: '', dirT: 0, used: false, rest: [false, false], index: -1 };
// The connected controller, in the browser's standard numbering (0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back,
// 9 Start, 12-15 the d-pad; axes 0 and 1 the left stick). Windows hands a browser nearly every pad that way. A Mac
// passes some USB pads through in their own order (gamepad.mapping is then empty). One such order is known and turned
// round here: the ShanWan-built pads' (maker number 2563, sold under many names): 15 buttons and 10 axes, with the d-pad
// as one eight-way axis (9) and the triggers as axes 3 (RT) and 4 (LT) that rest at -1 (and as buttons 9 and 8: so RT used
// to arrive as Start). Any other pad is taken as it comes: a PlayStation pad in Firefox has the same count of buttons
// and axes in a different order, so the maker's number is what decides.
// A computer can list more than one thing as a controller (a wheel, a headset, a second pad). The one read is the one
// with a button down, and it stays the one until another has a button down.
const padBtn = (pressed, value = pressed ? 1 : 0) => ({ pressed, value });
function padNow() {
  const all = navigator.getGamepads ? [...navigator.getGamepads()].filter(g => g && g.connected !== false) : [], held = g => g.buttons.some(b => b.pressed);
  let p = all.find(g => g.index === pad.index); const busy = all.find(held);
  if (busy && !(p && held(p))) p = busy;
  if (!p) p = all.find(g => g.mapping === 'standard') || all[0] || null;
  if (!p) return null;
  if (p.index !== pad.index) { pad.index = p.index; pad.rest = [false, false]; }
  if (p.mapping === 'standard' || !/2563/.test(p.id) || p.buttons.length !== 15 || p.axes.length !== 10) return p;
  const b = i => p.buttons[i].pressed, hat = Math.round((p.axes[9] + 1) * 3.5), at = (...n) => padBtn(n.includes(hat)); // hat: 0 up, then clockwise in eighths; 8 = let go
  // a trigger's axis reads 0 until the pad first reports it, which would be half throttle: its button is used until the axis has been seen at rest
  const trig = (k, axis, btn) => { const v = p.axes[axis]; if (v < -0.8) pad.rest[k] = true; return pad.rest[k] ? padBtn(v > 0, (v + 1) / 2) : padBtn(b(btn)); };
  return { buttons: [padBtn(b(0)), padBtn(b(1)), padBtn(b(3)), padBtn(b(4)), padBtn(b(6)), padBtn(b(7)), trig(0, 4, 8), trig(1, 3, 9), padBtn(b(10)), padBtn(b(11)), padBtn(b(13)), padBtn(b(14)), at(7, 0, 1), at(3, 4, 5), at(5, 6, 7), at(1, 2, 3)], axes: [p.axes[0], p.axes[1], p.axes[2], p.axes[5]] };
}
// A hint string ('↑ ↓ choose · Enter select') drawn as key caps or pad buttons, each with its word, the way the F1 game shows them
const CAP = /^(Enter|Esc|[↑↓←→◀▶▲▼]|[ⒶⒷⓍⓎ])$/, ARROW = /^[↑↓←→◀▶▲▼]$/, PADKEY = { 'Ⓐ': 'a', 'Ⓑ': 'b', 'Ⓧ': 'x', 'Ⓨ': 'y' };
function drawHints(text) {
  const el = $('hints'); el.textContent = '';
  for (const part of text ? text.split(' · ') : []) {
    const w = part.split(' '), it = document.createElement('i');
    while (w.length > 1 && CAP.test(w[0])) {
      const k = w.shift(), cap = document.createElement('kbd');
      if (PADKEY[k]) { cap.className = 'pad p' + PADKEY[k]; cap.textContent = PADKEY[k].toUpperCase(); }
      else if (ARROW.test(k)) { let a = k; while (w.length > 1 && ARROW.test(w[0])) a += w.shift(); cap.textContent = a; cap.className = 'arrows'; }
      else cap.textContent = k;
      it.append(cap, ' ');
    }
    const word = document.createElement('span'); word.textContent = w.join(' '); it.append(word); el.append(it);
  }
}
const PAD_HINTS = { hub: 'Ⓐ open · Ⓑ back', profile: 'Ⓑ back', replay: 'Ⓐ play · ◀ ▶ 5 s · ▲ ▼ car · Ⓑ back', news: 'Ⓑ back', ready: 'Ⓐ select', title: '', menu: 'Ⓐ select', single: 'Ⓐ select · Ⓑ back', setup: 'Ⓐ change · Ⓑ back', team: '◀ ▶ choose team · ▲ paint · Ⓐ select · Ⓑ back', board: 'Ⓑ back', settings: 'Ⓐ change · Ⓑ back', more: 'Ⓐ change · Ⓑ back', keys: 'Ⓐ change · Ⓑ back', pause: 'Ⓐ select · Ⓑ resume', results: 'Ⓐ select', podium: 'Ⓐ skip', lineup: 'Ⓐ skip' };
function usePad(on) {
  if (pad.used === on) return; pad.used = on;
  drawHints((on ? PAD_HINTS : HINTS)[state] || ''); $('titleGo').textContent = PHONE ? 'Tap to start' : on ? 'Press Ⓐ to start' : 'Press Enter to start';
}
function pollPad(now) {
  const p = padNow(); if (!p) return;
  const down = i => !!(p.buttons[i] && p.buttons[i].pressed), hit = i => down(i) && !pad.was[i], ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  if (state === 'drive' || state === 'grid') {
    if (hit(9)) key('Escape'); if (hit(3)) key('KeyC'); if (hit(2)) key('KeyL'); if (hit(8)) key('KeyR'); padBack = down(11); // right stick pressed in: look back while held
    if (after) { if (hit(0)) key('Enter'); if (hit(14)) key('ArrowLeft'); if (hit(15)) key('ArrowRight'); }
    if (Math.abs(ax) > 0.3 || down(7) || down(6)) usePad(true);
  } else if (state === 'controls' && controls && controls.page === 'pad') { // the controls tester's controller page: the pad only lights the picture; LB / RB turn the page, B held for a second goes back
    usePad(true); if (hit(4)) controls.step(-1); if (hit(5)) controls.step(1);
    if (down(1)) { pad.holdB = pad.holdB || now; if (now - pad.holdB > 1000) { pad.holdB = 0; key('Escape'); } } else pad.holdB = 0;
  } else {
    const dir = down(12) || ay < -0.6 ? 'ArrowUp' : down(13) || ay > 0.6 ? 'ArrowDown' : down(14) || ax < -0.6 ? 'ArrowLeft' : down(15) || ax > 0.6 ? 'ArrowRight' : '';
    if (dir && (dir !== pad.dir || now > pad.dirT)) { pad.dirT = now + (dir !== pad.dir ? 380 : 140); usePad(true); key(dir); } // held: again after a pause, then steadily
    pad.dir = dir;
    if (hit(0)) { usePad(true); key('Enter'); } else if (hit(1)) { usePad(true); key('Escape'); } else if (hit(9)) { usePad(true); key(state === 'pause' ? 'Escape' : 'Enter'); }
  }
  for (let i = 0; i < p.buttons.length; i++) pad.was[i] = down(i);
}
addEventListener('gamepadconnected', () => usePad(true));
addEventListener('keyup', e => { if (e.code === capUp) { e.preventDefault(); capUp = ''; } const c = inside(e.code); if (c) keys[c] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (capture) endCapture(''); });
let pausedFrom = 'drive';
const resume = () => { show(pausedFrom); last = performance.now(); };
$('pauseList').onclick = e => { const b = e.target.closest('button'); if (!b) return; const a = b.dataset.pause; if (a === 'resume') resume(); else if (a === 'settings') openSettings('pause'); else if (a === 'retire') mpRetire(); else if (a === 'restart') { if (!(mp && mp.racing)) startIntro(); else if (mp.host === mp.id) mp.ws.send(JSON.stringify({ t: 'restart' })); } else if (mp && mp.racing) mpLeave(); else if (storyRun) { toGrid(); openStory(); } else { toGrid(); show('menu'); } };
if (PHONE) {
  $('titleGo').textContent = 'Tap to start'; $('hints').classList.add('hidden');
  // the first tap also asks for the whole screen, held sideways (an iPhone has no such thing: it plays inside the browser's bars)
  $('titleGo').addEventListener('click', () => { const d = document.documentElement; try { const p = d.requestFullscreen && d.requestFullscreen({ navigationUI: 'hide' }); if (p) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {}); } catch { /* not allowed here */ } });
  $('s-title').addEventListener('click', e => { if (!e.target.closest('#titleGo')) $('titleGo').click(); }); // the whole title screen is the button
  $('phoneBack').onclick = () => key('Escape'); $('coachSkip').onclick = () => { if (tut) endLessons(); };
  // a tap anywhere stands for Enter where a key press skips: the fly-over, the starting grid cards, the podium, the finish shot
  addEventListener('pointerdown', e => { if (e.target.closest('#touch, button, input, a, #coachSkip')) return; if (state === 'intro' || state === 'lineup' || state === 'podium' || (after && state === 'drive')) key('Enter', FAKE); });
}
$('titleGo').onclick = () => { audio.start(); audio.setOn(soundOn); audio.quiet(); if (!settings.get('tutored', false) && settings.get('newsSeen', null) === null) settings.set('newsSeen', NEWS[0].id); if (Q.has('duel') && !mp) { openSingle(); openSetup(); } else if (!settings.get('tutored', false) && !Q.has('notutor') && !mp) { if (PHONE) phoneFirst(); else startLessons(); } else if (newsDue()) openNews('menu', 0, true); else show('menu'); }; // ?duel: straight to the race settings, set to one on one against the quickest Pro car, also on a first visit (the lessons and their easy first race would change those settings) // a first visit goes straight to the lessons

// ── loop ──
const H = 0.002, MAXN = 34; let acc = 0, last = performance.now(), frames = 0, fpsT = last, fps = 0, perfN = 0, perfSum = 0, roomPerf = { key: null, n: 0, sum: 0 };
// The physics runs in fixed 2 ms steps and a frame rarely ends exactly on one, so the car is drawn part-way between its last two steps.
let R = null;
function renderCar(car, a) { if (!R || Object.getPrototypeOf(R) !== car) R = Object.create(car); return between(car, a, R); }
function between(car, a, R) {
  const p = car.prev; let dh = car.h - p.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  R.x = p.x + (car.x - p.x) * a; R.y = p.y + (car.y - p.y) * a; R.z = p.z + (car.z - p.z) * a; R.h = p.h + dh * a;
  R.roll = p.roll + (car.roll - p.roll) * a; R.pitch = p.pitch + (car.pitch - p.pitch) * a;
  return R;
}
// Watches frame times. Too many late frames: one step less sharp. A long clean run: try one step sharper again.
// Auto graphics. Always aims at 60 frames a second, whatever the screen's own rate (a 120 Hz screen running at 90 is fine).
// Each second of driving is judged on its slowest tenth of frames; nothing is judged in the first 20 s of a drive or after a
// step, a step down needs 3 bad seconds of the last 5, a step up 30 good seconds in a row. Steps never switch the sun's shadow
// off (that rebuilds every lit shader, a long hitch): the lowest steps keep a small shadow. Only the Low setting has none.
const perf = { sec: [], secT: 0, bad: [], good: 0, holdUntil: 0, noUpUntil: 0, wentUpAt: 0, drive: false, interval: 16.7 };
// Every five seconds of driving, tell the server the game came from how the frames went (see vite.config.js).
const rep = { gaps: [], t: 0, gpu: '', off: !(Q.has('perf') || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) }; // the report goes to the dev server on this computer only; the public site has nowhere to put it
function report(now, gap) {
  if (state !== 'drive' || rep.off) return;
  rep.gaps.push(gap); if (!rep.t) rep.t = now; if (now - rep.t < 5000) return;
  const g = rep.gaps.sort((a, b) => a - b), n = g.length, avg = g.reduce((a, b) => a + b, 0) / n;
  if (!rep.gpu) { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); rep.gpu = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }
  const body = { fps: +(1000 / avg).toFixed(1), frameMs: { typical: +g[n >> 1].toFixed(1), slow1in20: +g[Math.floor(n * 0.95)].toFixed(1), slow1in100: +g[Math.floor(n * 0.99)].toFixed(1), worst: +g[n - 1].toFixed(1) },
    screenFrameMs: +perf.interval.toFixed(2), window: innerWidth + 'x' + innerHeight, drawnAt: Math.round(innerWidth * PR) + 'x' + Math.round(innerHeight * PR), sharpnessStep: level, screenPixelRatio: devicePixelRatio,
    kmh: Math.round(S.car.vx * 3.6), circuit: S.c.id, camera: CAMS[camIdx].id, gpu: rep.gpu, cores: navigator.hardwareConcurrency, browser: navigator.userAgent.replace(/^.*?\) /, '') };
  rep.gaps = []; rep.t = now;
  fetch('/__perf', { method: 'POST', body: JSON.stringify(body), keepalive: true }).then(r => { if (!r.ok) rep.off = true; }).catch(() => { rep.off = true; });
}
function watchFrames(now, gap) {
  if (document.hidden || gap > 250) return;
  report(now, gap);
  const driving = state === 'drive';
  if (driving !== perf.drive) { perf.drive = driving; perf.holdUntil = now + 20000; perf.sec = []; perf.secT = now; perf.bad = []; perf.good = 0; } // a drive (re)starts: shaders, rivals and pictures settle first
  if (!driving || topStep() < 1 || gfx === 'low') return;
  perf.sec.push(gap); if (now - perf.secT < 1000) return;
  const g = perf.sec.sort((a, b) => a - b), slow = g[Math.floor(g.length * 0.9)]; perf.sec = []; perf.secT = now;
  if (now < perf.holdUntil) return;
  perf.bad.push(slow > 21); if (perf.bad.length > 5) perf.bad.shift(); perf.good = slow < 14 ? perf.good + 1 : 0;
  const nBad = perf.bad.filter(Boolean).length;
  if (nBad >= 3 && level < topStep()) { if (now - perf.wentUpAt < 15000) perf.noUpUntil = now + 120000; level = Math.min(topStep(), level + (slow > 40 && nBad === 5 ? 2 : 1)); }
  else if (perf.good >= 30 && level > 0 && now > perf.noUpUntil) { level--; perf.wentUpAt = now; }
  else return;
  perf.bad = []; perf.good = 0; perf.holdUntil = now + 8000; applyStep();
}
let showFps = Q.has('fps'), worst = 0, prevNow = performance.now();
function frame(now) {
  pollPad(now);
  if (!podium) view.driver?.showHelmet(!(state === 'drive' && CAMS[camIdx].id === 'cockpit')); // the cockpit camera sits at the driver's eyes, inside his helmet
  watchFrames(now, now - last);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  frames++; worst = Math.max(worst, now - prevNow); prevNow = now;
  if (now - fpsT > 1000) { fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now;
    const roomRace = !!(mp && mp.racing && !mp.warm && mp.goAt);
    if (state === 'drive' && !roomRace && perfN < 20 && !document.hidden) { perfSum += fps; if (++perfN === 20) stat('perf', { fps: Math.round(perfSum / 20), q: level, circuit: S.c.id }); } /* once a visit: the frame rate over the first 20 s of driving */
    // and once per room race, from the lights: the frame rate with the number of cars on track (players and AI), so the
    // admin page shows whether big rooms run slower on players' own computers
    if (roomRace && state === 'drive' && !document.hidden) { const key = mp.room + ':' + mp.goAt; if (roomPerf.key !== key) roomPerf = { key, n: 0, sum: 0 };
      if (roomPerf.n < 20) { roomPerf.sum += fps; if (++roomPerf.n === 20) stat('perf', { fps: Math.round(roomPerf.sum / 20), q: level, circuit: S.c.id, room: mp.room, n: 1 + mp.remotes.size + (S.rivals && mp.host === mp.id ? S.rivals.list.length : 0) }); } }
    if (showFps) $('fps').textContent = Math.round(fps) + ' fps, slowest frame ' + worst.toFixed(0) + ' ms, drawing at ' + Math.round(innerWidth * PR) + ' x ' + Math.round(innerHeight * PR); worst = 0; }
  if (!S || land.on) return; // behind the still pictures nothing needs drawing
  // The menu's garage frames the shared camera onto part of its picture (studio.js); every way out of the room must give
  // the whole window back, or the race is drawn shifted and stretched. Loading a circuit from the menu did not.
  if (camera.view && camera.view.enabled && !(studio && scenePass.scene === studio.scene)) { camera.clearViewOffset(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  if (globe && scenePass.scene === globe.scene) { globe.frame(camera, dt); composer.render(dt); return; }
  if (ROOM.includes(state) && inRoom()) { studio.frame(camera, S.car, S.T.y[S.car.idx] || 0, dt, null, true); composer.render(dt); return; }
  if (state === 'lineup' && lineup) {
    const L = lineup, T = L.pairT; L.t += dt;
    if (L.until && performance.now() >= L.until) startGrid(); // a room's lights do not wait
    else if (L.t >= T) { if (2 * (L.k + 1) < L.order.length) lineupPair(L.k + 1); else if (!L.until) startGrid(); else L.t = T - 0.15; } // a room's last pair stays up until the grid's time
    if (state === 'lineup') { // after the last pair the grid is drawn this same frame, so the race display never shows over a driver card
      lineupSet.frame(camera, dt, L.t / T); $('luFade').style.opacity = Math.max(0, 1 - L.t / 0.18, (L.t - T + 0.14) / 0.14).toFixed(3); // a blink of dark between pairs
      composer.render(dt); return;
    }
  }
  if (state === 'team') {
    // a car still on its way: how much has arrived, as a number, a bar, and the glowing shape filling up from tail to nose
    const coming = teamPick && !carViews.has(teamPick), pct = coming ? carPct.get(teamPick) || 0 : null;
    $('teamSave').disabled=!!coming || busy; $('teamLoad').classList.toggle('hidden', !coming);
    if (coming) { const t = teamOf(teamPick), n = Math.round(pct * 100); $('teamLoadMsg').textContent = pct >= 1 ? 'Building the ' + (t.car || 'car') : 'Loading the ' + (t.car || 'car'); $('teamLoadPct').textContent = n + '%'; $('teamLoadBar').style.width = n + '%'; }
    studio.frame(camera, S.car, S.T.y[S.car.idx] || 0, dt, pct, false, {angle:turnAngle, painting:$('s-team').classList.contains('painting'), phone:PHONE || innerWidth<=900}); composer.render(dt); return;
  }
  if (state === 'podium' && podium) {
    const k = podium.set.frame(camera, dt); lens.uniforms.amt.value = 0; if (k !== podium.shot) { podium.shot = k; podiumCard(k); }
    const m = podium.set.mid; S.world.follow(m.x, m.y, m.z); composer.render(dt);
    if (podium && podium.set.done) toResults();
    return;
  }
  if (state === 'replay' && play) { replayFrame(dt); composer.render(dt); rpGrab(); return; }
  const T = S.T; let car = S.car;
  if (state === 'intro') {
    seqT += dt; const k = Math.floor(seqT / SHOT_T);
    if (k >= SHOTS.length) { // on a slow line, with a suit still on its way: straight to the lights
      if (lineupSet && S.rivals && lineupFor === S.rivals && !mp && !tut && !Q.has('nolineup')) { startLineup(); lineupSet.frame(camera, 0, 0); composer.render(dt); return; }
      startGrid(); // and the grid is drawn this same frame
    } else cams.flyover(T, SHOTS[k], (seqT - k * SHOT_T) / SHOT_T);
  }
  // A room's race carries on behind the result, the pause menu and the settings for a player who is out of it: the cars
  // being watched keep moving, and the host's browser keeps driving the AI cars.
  const behind = !!after && !!mp && mp.racing && !mp.over && (state === 'results' || state === 'pause' || state === 'settings' || state === 'more' || state === 'assists' || state === 'keys');
  if (state === 'grid' || state === 'drive' || behind) {
    if (state === 'grid') {
      seqT += dt; if (mp && mp.racing) seqT = lightsOutAt - (mp.startLocal - now) / 1000; // online: counted down to the moment the room set
      const n = Math.min(5, Math.floor(seqT - 0.2)); if (seqT < lightsOutAt && n > lightsOn) { setLights(n); audio.beep && audio.beep(520, 0.09); }
      if (seqT >= lightsOutAt) { setLights(0); audio.beep && audio.beep(1040, 0.35); state = 'drive'; show('drive'); }
    }
    acc += dt; if (mp && mp.racing) { mpTs = clock() + mp.offset; mpBack = acc; }
    let n = 0; while (acc >= H && n++ < MAXN) { simStep(H); acc -= H; } if (acc > H) acc = 0;
    car = renderCar(car, acc / H);
    view.update(car, T, dt); towShow(car, dt); drawGhost(); S.lineView.update(S.car, opts.line && !after && !(mp && mp.racing && mp.line === 'off'));
    if (S.rivals) { const far = STEPS[level].plainFar; for (const r of S.rivals.list) { r.view.update(between(r.car, acc / H, r.R), T, dt); r.view.plain(far > 0 && camera.position.distanceToSquared(r.view.root.position) > far * far); } }
    if (mp && mp.racing) mpFrame(now, dt);
    tapeStep(dt);
    if (after) car = afterFrame(car, T, dt);
    else if (state === 'grid' && seqT < 2.2) cams.grid(car, T, seqT / 2.2); else if (state === 'drive' && (keys.KeyQ || padBack)) { cams.back(car, T, dt); camSnap = true; } else { cams.drive(CAMS[camIdx], car, T, view, dt, camSnap || (state === 'grid' && seqT < 2.3)); camSnap = false; }
    if (!after || (after.why === 'finish' && after.t < MOMENT)) audio.update(S.car, dt);
    if (state === 'drive' || state === 'grid') { hud(now); nameTags(); padView(); if (!after) radioWatch(now); }
    if (state === 'drive' && !after && !auto) { drove.m += Math.abs(S.car.vx) * dt; drove.s += dt; }
  } else if (podium) { podium.set.rest(camera, dt); lens.uniforms.amt.value = 0; car = podium.set.mid; } // behind the result: the podium
  else if (state === 'single') cams.side(car, dt);
  else if (state !== 'intro') cams.orbit(car, dt, state === 'title' || state === 'boot' ? 0 : -2.7);
  S.world.follow(car.x, car.y, car.z);
  // live mirrors on the player's car, in the onboard views that show them
  const mirrorOn = opts.mirrors && !Q.has('nomirrors') && !PHONE && STEPS[level].shadow !== 0 && (state === 'drive' || state === 'grid') && !after && MIRROR_CAMS.has(CAMS[camIdx].id) && !(keys.KeyQ || padBack);
  if (mirrorOn) { if (mirrors.root !== view.root) mirrors.attach(view.root); mirrors.draw(S.world.scene, S.car); } else if (mirrors.root) mirrors.detach();
  composer.render(dt);
  if (mirrorOn && CAMS[camIdx].id === 'cockpit') mirrors.hud(renderer.domElement.width, renderer.domElement.height); // the cockpit's own mirrors are out of sight: one on the screen
}
// team radio: what the engineer says, and when (silent until the voice clips exist)
let capT = 0, offT = -99, hitT = -99, wasOff = false;
function radioWatch(now) {
  const car = S.car; let key = null;
  if (car.hit > 0.55 && raceT - hitT > 12) { hitT = raceT; offT = raceT; key = 'hit'; }
  else if (car.off && !wasOff && Math.abs(car.vx) > 20 && raceT - offT > 15) { offT = raceT; key = 'off'; }
  wasOff = car.off;
  if (key) { const r = audio.radio(key, key === 'hit'); if (r) { $('radio').textContent = '“' + r.text + '”'; $('radio').classList.add('on'); capT = now + r.seconds * 1000 + 600; } }
  if (capT && now > capT) { $('radio').classList.remove('on'); capT = 0; }
}

// ── replays (replay.js) ──
// Every race is kept as a tape while it is driven: where each car was, 20 times a second, from the grid to the end. From
// the result the race can be watched again with any camera, and shared: the tape is sent to the server and comes back as
// a short link that opens it in the game. Nothing is sent unless the player presses Share.
let tape = null, tapeT = 0, tapeNext = 0, tapeOn = false, play = null;
const tapeWho = e => cleanChat(cleanName(e)) || '';
function tapeBegin() {
  const L = [{ me: true, team: carId, paint: paintOf(carId), name: tapeWho(mp && mp.racing ? myRoomName() : account.me ? account.me.handle : ''), get: () => ({ car: S.car, dist: raceDistance(S.T, race.crossings, S.car.s), gone: false }) }];
  if (S.rivals) for (const r of S.rivals.list) L.push({ team: r.id, bot: true, name: tapeWho(r.name || ''), get: () => ({ car: r.car, dist: raceDistance(S.T, r.crossings, r.car.s), gone: false }) });
  if (mp && mp.racing) for (const r of mp.remotes.values()) L.push({ team: r.team.id, bot: r.bot, paint: r.bot ? '' : (mp.players.find(p => p.id === r.id) || {}).paint || '', name: tapeWho(r.name), key: r.id, get: () => ({ car: r.car, dist: raceDistance(S.T, r.crossings, r.s), gone: !!r.out || !r.last }) });
  tape = makeTape({ circuit: S.c.id, shape: shapeOf(S.c.def.pts), name: S.c.name || S.c.id, laps: raceLaps(), at: Date.now(), cars: L.map(e => ({ team: e.team, name: e.name, paint: e.paint || '', me: !!e.me, bot: !!e.bot })) });
  tape.src = L; tapeT = tapeNext = 0; tapeOn = true;
  if (mp) for (const r of mp.remotes.values()) r.hist = [];
}
// one frame of a race: a sample every twentieth of a second of race time (the grid included)
function tapeStep(dt) {
  if (!tape || !tapeOn || !race) return; tapeT += dt; // no race yet (a room's warm-up or its restart): nothing to record
  while (tapeT >= tapeNext) {
    const lag = tapeT - tapeNext; tapeNext += 1 / TAPE_HZ; // the sample's moment has just passed: each car is put back to where it was then
    const when = mp && mp.racing ? clock() + mp.offset - lag * 1000 : 0;
    tape.add(tape.src.map(e => { const o = e.get(), c = o.car, sh = Math.sin(c.h), ch = Math.cos(c.h), vy = c.vy || 0; return { x: c.x - (sh * c.vx + ch * vy) * lag, y: c.y, z: c.z - (ch * c.vx - sh * vy) * lag, h: c.h - (c.r || 0) * lag, roll: c.roll, pitch: c.pitch, delta: c.delta, v: c.vx, dist: o.dist - c.vx * lag, rpm: c.rpm || 0, thr: c.thr || 0, gear: c.gear || 0, brake: (c.brk || 0) > 0.05 || (c.ax || 0) < -6, hidden: o.gone }; }), when);
    if (tapeT > 7200) { tapeOn = false; break; } // two hours: enough
  }
}
// the race's results, written into the tape's header when it is packed
function tapeResults() {
  const lights = lightsOutAt;
  return tape.src.map(e => {
    let fin = 0; if (e.me) fin = race && race.finish; else if (e.key !== undefined) fin = mp && mp.finish.get(e.key); else { const r = S.rivals && S.rivals.list.find(q => q.id === e.team); fin = r && r.finish; }
    return fin ? +(fin + lights).toFixed(3) : 0;
  });
}

// Watching a tape. t: seconds from its start. Cars are drawn by the race's own car models when the replay is of the race
// just driven, and by models loaded for it when it came from a link.
const RP_SPEEDS = [0.25, 0.5, 1, 2, 4];
async function startReplay(tp, from) {
  if (busy) return;
  if (!tp.smooth && !Q.has('roughreplay')) smoothTape(tp); // ?roughreplay: the samples as recorded, for comparing
  const own = tp.own, h = tp.head, cars = [], extra = [], used = new Set();
  busy = true;
  try {
    for (let k = 0; k < h.cars.length; k++) {
      const c = h.cars[k]; let v = null;
      if (own) v = own[k] || null;
      if (!v) { v = used.has(c.team) ? await loadCar(c.team) : await getCar(c.team); if (used.has(c.team)) extra.push(v); used.add(c.team); }
      const p = readPaint(c.paint); if (p && v !== view) { paintCar(v.body, c.team, p); v.rpPaint = c.team; }
      const q = Object.create(S.car); Object.assign(q, { roll: 0, pitch: 0, vx: 0, vy: 0, ax: 0, ay: 0, delta: 0, wrot: [0, 0, 0, 0], wsteer: [0, 0, 0, 0], wz: [0, 0, 0, 0], slipF: 0, slipR: 0, shiftT: 0, off: false, kerb: false, idx: -1 });
      S.world.scene.add(v.root); cars.push({ v, q, name: c.name || teamOf(c.team).driver || teamOf(c.team).name, team: teamOf(c.team), me: c.me, pose: {} });
    }
  } finally { busy = false; }
  ghostView.root.visible = false; S.lineView.update(S.car, false);
  const me = Math.max(0, h.cars.findIndex(c => c.me));
  play = { tp, cars, extra, t: from ?? Math.max(0, (+h.lights || 0) - 3), len: (tp.n - 1) / tp.hz, speed: 1, on: true, k: me, cam: 'dir', spot: null, snap: true, from: state, shots: planShots(tp) };
  $('s-replay').classList.toggle('dayReplay', !!tp.dailyLap);
  $('rpDayGhost').classList.toggle('hidden', !tp.dailyLap);
  $('rpExit').textContent = tp.dailyLap ? 'Top 10' : 'Exit';
  if (tp.dailyLap) {
    play.cam = 'tvpod';
    $('rpDayGhost').textContent = 'Race ' + h.cars[0].name + '’s ghost';
    $('rpCircuit').textContent = h.cars[0].name + ' · ' + h.name;
  } else $('rpCircuit').textContent = (h.name || '') + (h.laps ? ' · ' + h.laps + ' laps' : '');
  $('rpGame').classList.toggle('hidden', !tp.link); $('rpExit').classList.toggle('hidden', !!tp.link); rpShown = null; rpIdle = performance.now(); rpLaps(play);
  show('replay'); rpDraw(); stat('replay', { why: tp.dailyLap ? 'day_watch' : own ? 'watch' : 'link', circuit: h.circuit });
}
function endReplay(goGhost = false) {
  const p = play; if (!p) return; if (clipRec) rpClipStop(); photoWant = false; $('s-replay').classList.remove('rec', 'photo');
  play = null; audio.quiet();
  for (const c of p.cars) { if (c.v.rpPaint) { paintCar(c.v.body, c.v.rpPaint, null); c.v.rpPaint = null; } if (!p.tp.own) c.v.root.removeFromParent(); }
  for (const v of p.extra) { v.root.removeFromParent(); v.root.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  if (view) { view.root.visible = true; if (!view.root.parent) S.world.scene.add(view.root); }
  for (const c of p.cars) c.v.root.visible = true;
  if (p.tp.own && p.from === 'results') { view.update(S.car, S.T, 0); if (S.rivals) for (const r of S.rivals.list) r.view.update(r.car, S.T, 0); toResults(); }
  else if (p.tp.dailyLap) {
    if (goGhost === true && daily.circuit === S.c.id) raceToday(p.tp);
    else { toGrid(); show('today'); openToday(true); }
  }
  else if (p.tp.link) { toGrid(); rpToGame(); } // a replay link: on to the game itself
  else { toGrid(); show('menu'); }
}
// Director: trackside cameras, and the director picks the car (director.js); TV: the same cameras on the car chosen
const rpCams = () => { const c = play.cars[play.k]; return [{ id: 'dir', name: 'Director' }, { id: 'tv', name: 'TV' }, ...driveCams(c.v.info)]; };
const trackside = cam => cam === 'dir' || cam === 'tv';
function replayFrame(dt) {
  const p = play, T = S.T; if (p.want != null) { p.t = p.want; p.want = null; p.snap = true; if (!p.scrub) p.spot = null; }
  if (p.on) p.t = Math.min(p.len, p.t + dt * p.speed); if (p.t >= p.len) {
    if (p.tp.dailyLap && !p.counted && !p.scrub) { p.counted = true; stat('replay', { why:'day_finish', circuit:S.c.id }); }
    p.on = false;
  }
  const step = p.on ? dt * p.speed : 0;
  for (let k = 0; k < p.cars.length; k++) {
    const c = p.cars[k], o = poseAt(p.tp, k, p.t, c.pose), q = c.q;
    q.x = o.x; q.y = o.y; q.z = o.z; q.h = o.h; q.roll = o.roll; q.pitch = o.pitch; q.delta = o.delta; q.vx = o.v; q.rpm = o.rpm; q.thr = o.thr; q.gear = o.gear; q.ax = o.brake ? -10 : 0;
    const turn = q.vx * step / 0.358; for (let i = 0; i < 4; i++) q.wrot[i] += turn; q.wsteer[0] = q.wsteer[1] = q.delta;
    c.v.root.visible = !o.hidden; c.v.update(q, T, p.on ? dt : 0);
  }
  if (p.cam === 'dir' && !p.photo) { const sh = shotAt(p.shots, p.t); if (sh.k !== p.k && !p.cars[sh.k].pose.hidden) { p.k = sh.k; p.spot = null; p.snap = true; } } // a cut
  const c = p.cars[p.k], q = c.q; locate(T, q.x, q.z, p.snap || q.idx < 0 ? -1 : q.idx, q); // after a cut or a jump the whole road is searched: the car may be anywhere since it was last followed
  if (p.photo) photoCam(p, q);
  else if (trackside(p.cam)) {
    const ahead = s => { let d = s - q.s; if (d < -T.len / 2) d += T.len; if (d > T.len / 2) d -= T.len; return d; };
    // a new spot when the car has gone past or is far off, or when something has stood between camera and car for half a second
    // a camera is kept at least 2.5 s (a cut sooner reads as the picture flickering); after that a new one when the car
    // has gone 70 m past it or is far off, or when something has stood between camera and car for a second
    // after that a new one when the car has gone 70 m past it or is far off; at once when something has stood between
    // camera and car for a third of a second (a blocked view is worse than an early cut)
    if (p.scrub) { if (!p.spot || Math.hypot(p.spot.x - q.x, p.spot.z - q.z) > 220) { p.spot = spotAhead(q.idx, 90, false, 13); p.snap = true; } p.hidden = 0; p.look = 0; p.held = 0; }
    else { p.look = (p.look || 0) + dt; p.held = (p.held || 0) + dt; if (p.spot && p.look > 0.1) { p.hidden = (p.spot.roof ? roofed(q) : sees(p.spot, q.x, q.y + 0.8, q.z)) ? 0 : (p.hidden || 0) + p.look; p.look = 0; }
    if (!p.spot || p.hidden >= 0.33 || (p.held > 2.5 && (ahead(p.spot.s) < -70 || ahead(p.spot.s) > 260))) { p.spot = tvSpot(q.idx, p.hidden >= 0.33 ? 70 : 120 + Math.random() * 60); p.snap = true; p.hidden = 0; p.look = 0; p.held = 0; } }
    cams.tv(p.spot, q, dt, p.snap, rpBeside(p));
  } else { const cam = rpCams().find(x => x.id === p.cam) || rpCams()[1]; cams.drive(cam, q, T, c.v, dt, p.snap); }
  p.snap = false;
  c.v.driver?.showHelmet(p.cam !== 'cockpit');
  if (p.on && p.speed === 1) audio.update(q, dt); else audio.quiet();
  // the sun's shadows are drawn in a 200 m box; a trackside camera can stand 150 m from the car, so the box is put halfway
  // between them (round the car alone, the ground in front of the camera had no shadows and looked flat)
  if (trackside(p.cam) && p.spot && !p.photo) S.world.follow((q.x + p.spot.x) / 2, (q.y + p.spot.y) / 2, (q.z + p.spot.z) / 2); else S.world.follow(q.x, q.y, q.z);
  rpTags();
  rpDraw();
}
// every driver's name over his car (nearest first; a tag that would lie over a nearer car's tag is left out), the car
// being followed marked
function rpTags() {
  const p = play, box = $('rpTags'), list = []; camera.updateMatrixWorld();
  p.cars.forEach((c, k) => {
    if (c.pose.hidden || !c.v.root.visible) return;
    tagAt.set(c.q.x, c.q.y + TAG_UP, c.q.z); const far = tagAt.distanceTo(camera.position); if (far > 260) return;
    tagAt.applyMatrix4(camera.matrixWorldInverse); if (tagAt.z > -1) return; tagAt.applyMatrix4(camera.projectionMatrix); if (Math.abs(tagAt.x) > 1 || Math.abs(tagAt.y) > 1.1) return;
    list.push({ name: c.name, colour: c.team.colour, on: k === p.k, far, x: (tagAt.x + 1) / 2 * innerWidth, y: (1 - tagAt.y) / 2 * innerHeight, w: c.name.length * 8 + 22 });
  });
  list.sort((a, b) => a.far - b.far); let n = 0;
  for (let i = 0; i < list.length; i++) {
    const t = list[i]; if (list.slice(0, i).some(o => o.shown && Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 4 && Math.abs(o.y - t.y) < 22)) continue; t.shown = true;
    const el = box.children[n++] || box.appendChild(document.createElement('i')); if (el.textContent !== t.name) el.textContent = t.name;
    el.className = t.on ? 'on' : ''; el.style.cssText = `border-color:${t.colour};transform:translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px) translate(-50%,-100%)`;
  }
  for (let i = n; i < box.children.length; i++) box.children[i].style.cssText = 'display:none';
}
// the car nearest the one shown, if within 25 m, so the trackside camera frames the two together
function rpBeside(p) { const q = p.cars[p.k].q; let best = null, g = 25; p.cars.forEach((c, k) => { if (k === p.k || c.pose.hidden) return; const d = Math.hypot(c.q.x - q.x, c.q.z - q.z); if (d < g) { g = d; best = c.q; } }); return best; }
// where a trackside camera stands, metres up the road from sample i, on the side with more room, inside the barrier
function spotAhead(i0, metres, flip = false, up = 4.2) {
  const T = S.T, i = ((i0 + Math.round(metres / T.ds)) % T.N + T.N) % T.N, side = (!T.runL || T.runL[i] >= T.runR[i] ? 1 : -1) * (flip ? -1 : 1), run = T.runL ? (side > 0 ? T.runL[i] : T.runR[i]) : 6, off = (T.halfW + clamp(run * 0.5, 0.6, 3)) * side; // well inside the barrier and above it, so walls and fences are not in the way
  return { x: T.x[i] + T.nx[i] * off, y: T.y[i] + up, z: T.z[i] + T.nz[i] * off, s: i * T.ds };
}
// Is the line from a camera spot to a point clear of stands, buildings, fences, walls, boards, trees and hills (not cars,
// road, kerbs or grass)? A height map of the circuit's surroundings (sight.js), made the first time it is asked.
const SIGHT = /^(stand|building|fence|fence-posts|wall|barrier|trees|adverts|pit|Mesh)$/; let sightOf = null, sightGrid = null;
// a car with something more than 3 m above it: in a tunnel
const roofed = q => sightGrid && sightGrid.tallest(q.x, q.z, 1) > q.y + 3;
function sees(a, x, y, z) {
  if (sightOf !== S.world) { sightOf = S.world; sightGrid = sightMap(S.world.scene, o => SIGHT.test(o.name || 'Mesh')); }
  return a ? sightGrid.sees(a, x, y, z) : true;
}
// A trackside camera for the car about to be shown. Spots are tried in this order: 6, 9, 13 and 20 m up, `metres` up the
// road and a little either side of that, both sides of the road. A spot is only taken if it stands in open air (1 m clear
// above anything within 2 m: never inside a stand, building or tree) and sees the car now; the first that also sees the
// car all through the next 4 s of the replay is taken, else the one that sees it most. If none sees the car, a crane
// 30-45 m up, 35 m behind the car. Under a roof (a tunnel) a low camera in it.
function tvSpot(i0, metres) {
  const T = S.T, q = play && play.cars[play.k].q, best = { spot: null, seen: -1 }; sees(null); // builds the map if needed
  const open = sp => sightGrid.tallest(sp.x, sp.z, 2) < sp.y - 1;
  // under a roof (a tunnel): a low camera in it, 45 m up the road, looking along it (the map cannot see under roofs)
  if (q && roofed(q)) { const spot = spotAhead(i0, 45, false, 2.4); spot.roof = true; return spot; }
  const carSeen = sp => !q || sees(sp, q.x, q.y + 0.8, q.z);
  for (const y of [6, 9, 13, 20]) for (const m of [metres, metres - 30, metres + 30, metres - 60, 45]) for (const flip of [false, true]) {
    if (m < 35) continue;
    const spot = spotAhead(i0, m, flip, y); if (!open(spot) || !carSeen(spot)) continue;
    // where the car will really be over the next 4 s (the replay knows), else the middle of the road up to 30 m past
    let seen = 0, all = 0;
    if (play) for (let dt = 0.25; dt <= 4; dt += 0.25) { const o = poseAt(play.tp, play.k, Math.min(play.len, play.t + dt), {}); all++; if (sees(spot, o.x, o.y + 0.8, o.z)) seen++; }
    else { const i1 = (i0 + Math.round(m / T.ds)) % T.N; for (let d = -m; d <= 30; d += 12) { const i = (i1 + Math.round(d / T.ds) + T.N) % T.N; all++; if (sees(spot, T.x[i], T.y[i] + 0.8, T.z[i])) seen++; } }
    if (seen === all) return spot;
    if (seen / all > best.seen) { best.seen = seen / all; best.spot = spot; }
  }
  if (best.spot) return best.spot;
  for (const y of [30, 45]) for (const flip of [false, true]) { const spot = spotAhead(i0, -35, flip, y); if (open(spot) && carSeen(spot)) return spot; }
  return spotAhead(i0, -35, false, 45);
}
const fmtClock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
let rpTowerAt = 0, rpShown = null, rpIdle = 0;
// the seek bar: the knob follows the pointer at once; the race is moved there at most once a frame (replayFrame), and
// while the bar is held the trackside cameras take a plain spot instead of searching for the best one (which costs a
// frame or more), so dragging stays smooth; the proper camera is found when the bar is let go
const seekEl = $('rpSeek'), seekAt = e => { const r = seekEl.getBoundingClientRect(); return clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1); };
function rpKnob(f) { const pc = (f * 100).toFixed(3) + '%'; seekEl.querySelector('.knob').style.left = pc; seekEl.querySelector('.done').style.width = pc; seekEl.setAttribute('aria-valuenow', Math.round(f * 100)); }
function rpScrub(f) { const p = play; p.want = f * p.len; rpKnob(f); $('rpTime').textContent = fmtClock(p.want); }
function rpTip(f) { const t = seekEl.querySelector('.tip'); t.style.left = (f * 100).toFixed(2) + '%'; t.textContent = fmtClock(f * (play ? play.len : 0)); }
seekEl.addEventListener('pointerdown', e => { const p = play; if (!p || clipRec || e.button > 0) return; e.preventDefault(); seekEl.focus(); try { seekEl.setPointerCapture(e.pointerId); } catch { /* a made-up pointer (the checks) */ } seekEl.classList.add('drag'); p.scrub = { on: p.on }; p.on = false; const f = seekAt(e); rpTip(f); rpScrub(f); });
seekEl.addEventListener('pointermove', e => { const p = play; if (!p) return; const f = seekAt(e); rpTip(f); if (p.scrub) rpScrub(f); });
function rpScrubEnd() { const p = play; seekEl.classList.remove('drag'); if (!p || !p.scrub) return; const was = p.scrub.on; p.scrub = null; if (p.want != null) { p.t = p.want; p.want = null; } p.on = was && p.t < p.len; p.spot = null; p.snap = true; rpDraw(); }
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) seekEl.addEventListener(t, rpScrubEnd);
// the lap marks along the bar: where the leader started each lap
function rpLaps(p) {
  const el = seekEl.querySelector('.laps'), laps = p.tp.head.laps || 0, len = S.T.len, o = {}; el.textContent = ''; if (laps < 2) return;
  let lap = 1;
  for (let t = 0; t <= p.len && lap < laps; t += 0.5) { let d = 0; for (let k = 0; k < p.cars.length; k++) { poseAt(p.tp, k, t, o); if (!o.hidden) d = Math.max(d, o.dist || 0); } if (d >= lap * len) { lap++; const f = (t / p.len * 100).toFixed(2) + '%', i = document.createElement('i'), b = document.createElement('b'); i.style.left = b.style.left = f; b.textContent = 'L' + lap; el.append(i, b); } }
}
// the controls step aside while the race plays and nobody touches anything, like a video player; any move brings them back
function rpCalm(p) { const calm = p.on && !p.scrub && !clipRec && !p.photo && performance.now() - rpIdle > 3500 && !$('rpBar').matches(':hover'); $('s-replay').classList.toggle('calm', calm); }
for (const t of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(t, () => { rpIdle = performance.now(); if (state === 'replay' && play) rpCalm(play); }, { passive: true, capture: true });
function rpDraw() {
  const p = play; if (!p) return; const h = p.tp.head, c = p.cars[p.k], len = S.T.len;
  $('rpPlay').classList.toggle('paused', !p.on); $('rpPlay').setAttribute('aria-label', p.on ? 'Pause' : p.t >= p.len ? 'Watch again' : 'Play');
  if (!p.scrub) { rpKnob(p.t / Math.max(0.001, p.len)); $('rpTime').textContent = fmtClock(p.t); }
  $('rpLen').textContent = fmtClock(p.len);
  $('rpEnd').classList.toggle('hidden', !(p.tp.link && p.t >= p.len && !p.on && !p.scrub && !clipRec));
  rpCalm(p);
  $('rpSpeed').textContent = (p.speed < 1 ? p.speed : p.speed + '') + '×';
  $('rpCam').textContent = p.cam === 'dir' ? 'Director' : p.cam === 'tv' ? 'TV' : CAM_NAMES[p.cam] || p.cam;
  if (rpShown !== c) { rpShown = c; $('rpName').textContent = c.name; $('rpWho').style.setProperty('--team', c.team.colour); $('rpLogo').src = '/teams/' + c.team.id + '.png'; }
  const now = performance.now(); if (now - rpTowerAt < 250) return; rpTowerAt = now;
  const order = p.cars.map((x, k) => ({ x, k, d: x.pose.dist || 0 })).filter(e => !e.x.pose.hidden).sort((a, b) => b.d - a.d);
  const lap = clamp(Math.floor(order.length ? order[0].d / len : 0) + 1, 1, h.laps || 1);
  $('rpLap').textContent = 'Lap ' + lap + (h.laps ? ' / ' + h.laps : '');
  const ol = $('rpTower'); ol.textContent = '';
  $('rpPos').textContent = 'P' + (Math.max(0, order.findIndex(e => e.k === p.k)) + 1);
  for (const e of order) { const li = document.createElement('li'), u = document.createElement('u'), b = document.createElement('b'); u.style.background = e.x.team.colour; b.textContent = e.x.name; li.append(u, b); if (e.k === p.k) li.className = 'me'; li.onclick = () => { p.k = e.k; p.snap = true; p.spot = null; }; ol.append(li); }
}
function rpSeek(t) { const p = play; if (clipRec) return; p.t = clamp(t, 0, p.len); p.snap = true; p.spot = null; if (p.t < p.len) p.on = p.on || false; rpDraw(); }
function rpKey(code, e) {
  const p = play; if (!p) return;
  if (clipRec) { if (code === 'Escape') rpClipStop(); else if (code === 'ArrowUp' || code === 'ArrowDown') rpCar(code === 'ArrowUp' ? -1 : 1); else if (code === 'KeyC') rpCamStep(); else if (code === 'KeyM') toggleSound(); return; }
  if (p.photo) { if (code === 'Escape') photoEnd(); else if (code === 'Enter' || code === 'Space') { e && e.preventDefault(); photoWant = true; } else if (code === 'ArrowUp' || code === 'ArrowDown') rpCar(code === 'ArrowUp' ? -1 : 1); return; }
  if (code === 'Space' || code === 'Enter') { e && e.preventDefault(); if (document.activeElement && document.activeElement.closest('#rpBar') && code === 'Enter') return; rpToggle(); }
  else if (code === 'ArrowLeft' || code === 'ArrowRight') rpSeek(p.t + (code === 'ArrowLeft' ? -5 : 5));
  else if (code === 'ArrowUp' || code === 'ArrowDown') rpCar(code === 'ArrowUp' ? -1 : 1);
  else if (code === 'KeyC') rpCamStep();
  else if (code === 'KeyM') toggleSound();
  else if (code === 'Escape') endReplay();
}
function rpToggle() { if (clipRec) return; audio.start(); audio.setOn(soundOn); const p = play; if (p.t >= p.len) { p.t = 0; p.snap = true; p.spot = null; } p.on = !p.on; rpDraw(); }
function rpCar(d) { const p = play; if (p.cam === 'dir') p.cam = 'tv'; // picking a car by hand: the director stops choosing
  rpPick(d); }
function rpPick(d) { const p = play, ord = p.cars.map((x, k) => ({ k, d: x.pose.dist || 0, hid: x.pose.hidden })).filter(e => !e.hid).sort((a, b) => b.d - a.d), i = ord.findIndex(e => e.k === p.k); p.k = ord[(Math.max(0, i) + d + ord.length) % ord.length].k; p.snap = true; p.spot = null; rpDraw(); }
function rpCamStep() { const p = play, L = rpCams(), i = L.findIndex(c => c.id === p.cam); p.cam = L[(i + 1) % L.length].id; p.snap = true; p.spot = null; rpDraw(); }
$('rpPlay').onclick = rpToggle; $('rpBack').onclick = () => rpSeek(play.t - 10); $('rpFwd').onclick = () => rpSeek(play.t + 10);
$('rpPlayGame').onclick = $('rpEndGame').onclick = () => { if (play) endReplay(); };
$('rpAgain').onclick = () => { const p = play; if (!p) return; p.t = Math.max(0, (+p.tp.head.lights || 0) - 3); p.snap = true; p.spot = null; p.on = true; rpDraw(); };
$('rpSpeed').onclick = () => { if (clipRec) return; const p = play, i = RP_SPEEDS.indexOf(p.speed); p.speed = RP_SPEEDS[(i + 1) % RP_SPEEDS.length]; rpDraw(); };
$('rpCam').onclick = rpCamStep; $('rpPrev').onclick = () => rpCar(-1); $('rpNext').onclick = () => rpCar(1);
$('rpExit').onclick = () => endReplay();
$('rpDayGhost').onclick = () => endReplay(true);
// Save clip: up to 30 seconds of the replay from where it stands, at 1x, as a video file on the player's own device. The
// picture is copied from the game's canvas each frame right after it is drawn (the canvas is cleared once the frame is shown).
let clipRec = null, photoWant = false, rpNoteT = 0;
function rpNote(text) { const n = $('rpNote'); n.textContent = text; n.classList.remove('hidden'); clearTimeout(rpNoteT); rpNoteT = setTimeout(() => n.classList.add('hidden'), 6000); }
const fileStem = () => 'browser-gp-' + String(play.tp.head.circuit || 'race').toLowerCase().replace(/[^a-z0-9-]/g, '');
async function rpClipStart() {
  const p = play; if (!p || clipRec || p.photo) return;
  if (p.t >= p.len - 0.5) { rpNote('The replay has ended. Go back a little, then save a clip.'); return; }
  const gl = renderer.domElement, [w, h] = clipSize(gl.width, gl.height), c = { r: null, t: 0, t0: null, last: -1, stem: fileStem(), circuit: p.tp.head.circuit };
  clipRec = c; p.on = false; $('rpLink').classList.add('hidden'); rpDraw();
  let r = null; try { r = await makeClip(w, h); } catch { r = null; }
  if (clipRec !== c || play !== p) { if (r) r.cancel(); if (clipRec === c) clipRec = null; return; }
  if (!r) { clipRec = null; rpNote('This browser cannot record video.'); rpDraw(); return; }
  c.r = r; p.speed = 1; p.on = true; audio.start(); audio.setOn(soundOn);
  $('rpRecT').textContent = '0.0 s'; $('rpRecBar').style.width = '0'; $('s-replay').classList.add('rec'); rpDraw();
}
async function rpClipStop() {
  const c = clipRec; if (!c || c.stopping) return; c.stopping = true; $('s-replay').classList.remove('rec');
  if (!c.r) { clipRec = null; return; }
  rpNote('Saving the clip…');
  try {
    const blob = await c.r.finish(c.t), name = c.stem + '-replay.' + c.r.ext;
    saveFile(blob, name); rpNote('Clip saved: ' + name + ' (' + (blob.size / 1e6).toFixed(1) + ' MB, ' + c.t.toFixed(1) + ' s)');
    stat('replay', { why: 'clip', circuit: c.circuit });
  } catch { rpNote('The clip could not be saved.'); }
  finally { if (clipRec === c) clipRec = null; if (play) rpDraw(); }
}
// after each replay frame is drawn: the clip's next frame, and a photo when one was asked for
function rpGrab() {
  const gl = renderer.domElement, p = play;
  if (photoWant) { photoWant = false; photoSave(gl); }
  const c = clipRec; if (!c || !c.r || c.stopping) return;
  if (c.t0 === null) c.t0 = p.t;
  const t = Math.max(0, p.t - c.t0);
  if (c.last < 0 || t - c.last >= 1 / CLIP_FPS - 0.002) { if (c.r.add(gl, t)) c.last = t; }
  c.t = t; $('rpRecT').textContent = t.toFixed(1) + ' s'; $('rpRecBar').style.width = (t / CLIP_MAX * 100).toFixed(1) + '%';
  if (t >= CLIP_MAX || !p.on) rpClipStop();
}
$('rpClip').onclick = rpClipStart; $('rpStop').onclick = rpClipStop;
// Photo: the replay stops, the screen's buttons go, and the picture is saved at the screen's full drawing size. Until Back,
// a drag turns the camera round the car and the wheel moves it nearer or further.
function photoSave(gl) {
  const cv = document.createElement('canvas'); cv.width = gl.width; cv.height = gl.height;
  const ctx = cv.getContext('2d'); ctx.drawImage(gl, 0, 0); drawMark(ctx, cv.width, cv.height);
  const name = fileStem() + '-photo.png';
  cv.toBlob(b => { if (!b) { $('rpPhotoMsg').textContent = 'The photo could not be saved.'; return; } saveFile(b, name); $('rpPhotoMsg').textContent = 'Saved ' + name + '. Drag to turn the camera, scroll to move.'; }, 'image/png');
}
function rpPhoto() {
  const p = play; if (!p || clipRec) return; p.on = false;
  if (!p.photo) {
    const q = p.cars[p.k].q, o = new THREE.Vector3(camera.position.x - q.x, camera.position.y - q.y - 0.6, camera.position.z - q.z), d = Math.max(0.1, o.length());
    const r = d * Math.tan(camera.fov * Math.PI / 360) / Math.tan(20 * Math.PI / 180); // the same size on screen at 40 degrees
    p.photo = { yaw: Math.atan2(o.x, o.z), pitch: clamp(Math.asin(o.y / d), -0.04, 1.35), r: clamp(r, 2.6, 60) };
    camera.fov = 40; camera.updateProjectionMatrix(); $('rpPhotoMsg').textContent = 'Drag to turn the camera, scroll to move.';
    $('rpLink').classList.add('hidden'); $('s-replay').classList.add('photo');
  }
  photoWant = true; rpDraw();
}
function photoEnd() { const p = play; if (!p || !p.photo) return; p.photo = null; p.snap = true; p.spot = null; $('s-replay').classList.remove('photo'); rpDraw(); }
function photoCam(p, q) {
  const o = p.photo, cp = Math.cos(o.pitch);
  camera.position.set(q.x + Math.sin(o.yaw) * cp * o.r, q.y + Math.max(0.35, 0.6 + Math.sin(o.pitch) * o.r), q.z + Math.cos(o.yaw) * cp * o.r); // never below the road the car is on
  camera.lookAt(q.x, q.y + 0.6, q.z); lens.uniforms.amt.value = 0;
}
$('rpPhoto').onclick = rpPhoto; $('rpPhotoSave').onclick = () => { photoWant = true; }; $('rpPhotoBack').onclick = photoEnd;
{
  let drag = null;
  $('s-replay').addEventListener('pointerdown', e => { if (!play || !play.photo || e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; e.currentTarget.setPointerCapture(e.pointerId); });
  $('s-replay').addEventListener('pointermove', e => { const o = play && play.photo; if (!drag || !o || e.pointerId !== drag.id) return; o.yaw -= (e.clientX - drag.x) * 0.006; o.pitch = clamp(o.pitch + (e.clientY - drag.y) * 0.005, -0.04, 1.35); drag.x = e.clientX; drag.y = e.clientY; });
  const up = e => { if (drag && e.pointerId === drag.id) drag = null; };
  $('s-replay').addEventListener('pointerup', up); $('s-replay').addEventListener('pointercancel', up);
  $('s-replay').addEventListener('wheel', e => { const o = play && play.photo; if (!o) return; e.preventDefault(); o.r = clamp(o.r * Math.exp(e.deltaY * 0.0012), 2.6, 60); }, { passive: false });
}
// Share: the tape goes to the server once, and the link it gives is kept for this tape
async function shareReplay(tp) {
  const box = $('rpLink'), msg = $('rpMsg'); box.classList.remove('hidden'); msg.textContent = 'Uploading the replay…'; $('rpUrl').value = '';
  try {
    if (!tp.code) {
      const file = tp.file;
      const r = await fetch('/api/replay', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });
      const d = await r.json().catch(() => ({})); if (!r.ok || !d.code) throw new Error(d.error || 'The replay could not be saved. Try again later.');
      tp.code = d.code; stat('replay', { why: 'share', circuit: tp.head.circuit });
    }
    const url = location.origin + '/?replay=' + tp.code; $('rpUrl').value = url; msg.textContent = 'Anyone with this link can watch this race.';
    try { await navigator.clipboard.writeText(url); msg.textContent = 'Link copied. Anyone with it can watch this race.'; } catch { /* the field holds it to copy by hand */ }
  } catch (e) { msg.textContent = e.message; }
}
$('rpShare').onclick = () => { if (play) shareReplay(play.tp); };
$('rpCopy').onclick = async () => { const u = $('rpUrl'); u.select(); try { await navigator.clipboard.writeText(u.value); $('rpMsg').textContent = 'Link copied.'; } catch { document.execCommand && document.execCommand('copy'); } };
// The tape with every other player's car (and the AI cars another player's game drove) redrawn from that game's own
// reports (trueCar in replay.js), so each one moves smoothly in the replay whatever the connection was like during the
// race. ?rawpaths: as drawn during the race, for comparing.
function tapeTrue() {
  let tp = tape; if (Q.has('rawpaths') || !mp) return tp;
  tape.src.forEach((e, k) => { const r = e.key !== undefined && mp.remotes.get(e.key); if (r && r.hist && r.hist.length > 1) tp = trueCar(tp, k, r.hist, roadFill); });
  return tp;
}
// For a stretch with no reports: the car goes along the road from where report a put it to where report b did, at the
// speeds the two reported (a smooth curve in distance along the road: Hermite, kept from going backwards), its place
// across the road, height and angle to the road eased from a's to b's. False when the two cannot be one drive along
// the road in that time (the car was put back on the road, a lap counted wrong): then the samples stay as recorded.
const FILL = new WeakMap(), FL = {};
function roadFill(a, b, u, o) {
  const T = S.T, N = T.N, G = (b[13] - a[13]) / 1000;
  let f = FILL.get(a);
  if (!f || f.b !== b) {
    const end = p => { locate(T, p[0], p[2], ((Math.round(p[8] / T.ds) % N) + N) % N, FL); if (Math.abs(FL.d) > 40) locate(T, p[0], p[2], -1, FL); const i = Math.floor(FL.s / T.ds) % N; return { s: FL.s, d: FL.d, y: p[1] - FL.y, turned: Math.atan2(Math.sin(p[3] - T.th[i]), Math.cos(p[3] - T.th[i])) }; };
    const A = end(a), B = end(b), ds = ((B.s - A.s) % T.len + T.len) % T.len, want = (Math.max(0, a[6]) + Math.max(0, b[6])) / 2 * G;
    const ok = Math.abs(A.d) < 30 && Math.abs(B.d) < 30 && Math.abs(ds - want) < 0.5 * want + 25 && ds > 0.5;
    f = { b, ok, A, B, ds, m0: ok ? clamp(Math.max(0, a[6]) * G / ds, 0, 3) : 0, m1: ok ? clamp(Math.max(0, b[6]) * G / ds, 0, 3) : 0 }; FILL.set(a, f);
  }
  if (!f.ok) return false;
  const u2 = u * u, u3 = u2 * u, w = u2 * (3 - 2 * u), s = f.A.s + f.ds * ((u3 - 2 * u2 + u) * f.m0 + (-2 * u3 + 3 * u2) + (u3 - u2) * f.m1);
  const at = ((s % T.len) + T.len) % T.len, i = Math.min(N - 1, Math.floor(at / T.ds)), j = (i + 1) % N, q = clamp(at / T.ds - i, 0, 1), mix = A => A[i] + (A[j] - A[i]) * q;
  const th = T.th[i] + Math.atan2(Math.sin(T.th[j] - T.th[i]), Math.cos(T.th[j] - T.th[i])) * q, d = f.A.d + (f.B.d - f.A.d) * w, L = k => a[k] + (b[k] - a[k]) * u;
  o.x = mix(T.x) + mix(T.nx) * d; o.z = mix(T.z) + mix(T.nz) * d; o.y = mix(T.y) + f.A.y + (f.B.y - f.A.y) * w;
  o.h = th + f.A.turned + (f.B.turned - f.A.turned) * w; o.v = L(6); o.roll = L(4); o.pitch = L(5); o.delta = L(7);
  return true;
}
// for tools/mp/replay-lag-check.mjs: where each car is in this race's replay, sample by sample, as drawn during the race
// (raw) and rebuilt from the reports (fix), after the smoothing a watched replay gets
async function tapeCompare() {
  const out = { me: mp && mp.id, at: Array.from(tape.at.subarray(0, tape.n)), cars: tape.src.map(e => ({ key: e.me ? mp && mp.id : e.key, bot: !!e.bot })) }, o = {};
  for (const fix of [false, true]) {
    const tp = await unpackTape(await packToFit(fix ? tapeTrue() : tape, {})); smoothTape(tp); out.n = tp.n;
    tape.src.forEach((e, k) => { const L = []; for (let i = 0; i < tp.n; i++) { poseAt(tp, k, i / tp.hz, o); L.push([+o.x.toFixed(3), +o.z.toFixed(3), +o.h.toFixed(4)]); } out.cars[k][fix ? 'fix' : 'raw'] = L; });
  }
  return out;
}
// the race just driven, as a tape to watch: the recording itself, read through the same packing a shared one goes through
async function ownTape() {
  if (!tape || !tape.n) return null;
  if (tape.watch && tape.watch.n === tape.n) return tape.watch;
  const results = tapeResults(), file = await packToFit(tapeTrue(), { results, lights: +lightsOutAt.toFixed(3) }), tp = await unpackTape(file);
  tp.own = tape.src.map(e => e.me ? view : e.key !== undefined ? (mp && mp.remotes.get(e.key) || {}).view : (S.rivals && S.rivals.list.find(r => r.id === e.team) || {}).view);
  tp.rec = tape; tp.file = file; tp.head.results = results; tape.watch = tp; return tp;
}
// A tape from a link: every name, team, paint and number in it is checked before anything uses it.
function cleanTape(tp) {
  const h = tp.head; if (!h || typeof h.circuit !== 'string' || !Array.isArray(h.cars)) throw new Error('not a replay');
  h.cars = h.cars.slice(0, 24).map(c => ({ team: TEAMS.includes(c && c.team) ? c.team : 'ferrari', name: tapeWho(c && c.name), paint: cleanPaint(c && c.paint) || '', me: !!(c && c.me), bot: !!(c && c.bot) }));
  h.laps = clamp(h.laps | 0, 0, 99); h.name = cleanChat(String(h.name || '').replace(/[^A-Za-z0-9 .'-]/g, '').slice(0, 40));
  if (!(tp.hz > 0 && tp.hz <= 20)) throw new Error('not a replay');
  for (const car of tp.data) for (const col of car) for (let i = 0; i < col.length; i++) if (!Number.isFinite(col[i]) || Math.abs(col[i]) > 1e7) col[i] = 0;
  return tp;
}
// a shared replay, fetched and checked: the tape, or an error whose message is for the player
async function fetchReplay(code) {
  const r = await fetch('/api/replay/' + code); if (!r.ok) throw new Error(r.status === 404 ? 'This replay is no longer here. Replays are kept for 30 days.' : 'The replay could not be fetched.');
  const tp = cleanTape(await unpackTape(new Uint8Array(await r.arrayBuffer())));
  const c = everyCircuit.find(x => x.id === tp.head.circuit) || circuits.find(x => x.id === tp.head.circuit); if (!c) throw new Error('This replay is of a circuit that is not in the game.');
  if (!circuits.includes(c)) circuits.push(c);
  tp.code = code; tp.link = true; tp.circuitOf = c; return tp;
}
const replayCars = tp => [...new Set(tp.head.cars.map(c => c.team))].filter(id => !carViews.has(id) && id !== carId).map(id => '/cars/' + id + '.glb');
// the game's own files a replay link did not need (the garage behind the menus, the driver figure)
const GAME_FILES = () => [...(Q.has('teamroom') || Q.has('still') ? [] : Q.has('day') ? ['/menu/garage.webp'] : ['/menu/garage-night.webp', '/menu/garage-night.hdr']), '/driver/driver.glb'];
let gameReady = !RP_CODE;
// from a replay link to the game itself: its address loses the replay, the files it skipped come, then the title screen
async function rpToGame() {
  history.replaceState(null, '', location.pathname);
  if (!gameReady) { loader.open('Browser GP', 'Loading the game'); try { await loader.download(GAME_FILES()); if (!STILL) await studio.prepare(); } catch { /* the plain room stands in */ } finally { loader.close(); } gameReady = true; }
  const dc = dailyCircuit(); if (dc) { await Promise.race([Promise.all([circuitDef(dc), daily.load()]).catch(() => {}), new Promise(r => setTimeout(r, 2500))]); menuDaily(); }
  show('title');
}

// ── start-up ──
// The car model and its see-through twin for the ghost. Replaces the ones in use.
async function loadCars(id) {
  const [v, g] = await Promise.all([getCar(id), loadCar(id)]);
  const mat = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.22, depthWrite: false });
  g.root.traverse(o => { if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = false; if (o.name === 'ground-shade') o.visible = false; } });
  if (view && view !== v) bare(view); // the car being left goes back to its own paint: an AI driver may take it
  if (view && view !== v) view.root.removeFromParent(); // kept in carViews for the team select screen
  if (ghostView) { ghostView.root.removeFromParent(); ghostView.root.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  view = v; ghostView = g; wear(view, id); CAMS = driveCams(view.info); camIdx = Math.max(0, CAMS.findIndex(c => c.id === settings.get('camera', 'chase')));
}
// A phone cannot play: the game needs a keyboard or a controller, and a 31 MB download. It gets a screen that says so
// and hands the link on (with the room code, if it came by an invite), and nothing more is loaded.
$('startup').remove(); // Hand off to the existing trailer and download progress.
if (device === 'phone' && !PHONE) {
  $('bootTitle').textContent = 'Made for a laptop or desktop'; $('bootTip').textContent = 'Browser GP needs a keyboard or a controller. Open this page on your computer to play.';
  document.querySelector('#s-boot .tag').classList.add('hidden'); $('bootFoot').classList.add('hidden');
  const send = $('bootSend'); send.classList.remove('hidden');
  send.onclick = async () => { const url = location.href; if (navigator.share) { try { await navigator.share({ title: 'Browser GP', url }); return; } catch { /* closed the sheet: copy instead */ } } try { await navigator.clipboard.writeText(url); send.textContent = 'Link copied'; } catch { send.textContent = url; } };
  if (DAILY) phoneDaily();
  await new Promise(() => {});
}
loader.open(RP_CODE ? 'Replay' : 'Browser GP', RP_CODE ? 'Loading the race' : 'Loading the game');
document.fonts.load('900 100px Archivo').catch(() => {});
let rpTape = null, rpFail = '';
if (RP_CODE) { try { await loadCircuitList(); rpTape = await fetchReplay(RP_CODE); } catch (e) { rpFail = e.message || 'This replay could not be opened.'; gameReady = true; } }
await loader.download([...(rpTape ? replayCars(rpTape) : GAME_FILES()), '/cars/' + carId + '.glb', ...WORLD_FILES.map(f => LIGHT && LIGHT.skyFile && /\/sky\/sky_[12]k\.hdr$/.test(f) ? '/assets/sky/' + LIGHT.skyFile : f)]); // the newer look's own sky in place of today's
studio = makeStudio();
// the main menu's own pictures and its buttons' code come during loading, so the menu opens whole
const heldPics = [], prePic = src => new Promise(done => { const im = new Image(); heldPics.push(im); im.onload = im.onerror = () => done(); setTimeout(done, 8000); im.src = src; });
await Promise.all([loadCars(carId), loadCircuitList().then(() => { const dc = dailyCircuit(); return dc && !dc.def && !STILL && !rpTape ? circuitDef(dc).catch(() => {}) : null; }), loadTeams(), STILL || rpTape ? null : studio.prepare(), STILL || rpTape ? null : Promise.all([...homeCards.map(c => c.image), '/button-texture.webp'].map(prePic)), STILL || rpTape ? null : import('./garageButtons.js').catch(() => {})]); // the menu's garage picture is here before the title, or the plain room shows for a moment after Enter
dailyCircuit(); // today's track joins the circuits when it is not one of them already
await openSession((rpTape && rpTape.circuitOf) || circuits.find(c => c.id === (Q.get('circuit') || settings.get('circuit', 'monza'))) || circuits.find(c => c.id === 'monza') || circuits[0]); // a circuit kept from another day's track may not be listed today
// The garage behind the menus and Team select's room (shadows, the standing driver) are drawn once, small and off
// screen, under the loading screen, so their programs, pictures and shadow are made now and neither stalls when it opens.
// The menu's two 3D plates (garageButtons.js) are set up under the loading screen too: the menu is laid out unseen for a
// moment so the plates have a size, their drawing code is built, the picture is on the graphics card and they have
// drawn once. When the menu shows, they only have to draw again.
async function warmPlates() {
  if (STILL || rpTape) return; const m = $('s-menu');
  m.style.opacity = '0'; m.style.pointerEvents = 'none'; m.classList.add('on'); $('menuDonate').classList.toggle('hidden', !canDonate());
  try {
    (await import('./garageButtons.js')).mount('menu');
    const done = () => $('menuDonate').classList.contains('hidden') || $('menuDonate').classList.contains('loaded');
    await new Promise(r => { const t0 = performance.now(), check = () => done() || performance.now() - t0 > 4000 ? r() : setTimeout(check, 30); check(); });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  } catch (e) { console.warn(e); }
  m.classList.remove('on'); m.style.opacity = ''; m.style.pointerEvents = '';
}
async function warmRooms() {
  if (STILL || rpTape || !studio || !view) return;
  const parent = view.root.parent, was = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov, aspect: camera.aspect }, y = S.T.y[S.car.idx] || 0;
  const rt = composer.readBuffer.clone(); rt.setSize(64, 64); const draw = () => { renderer.setRenderTarget(rt); renderer.render(studio.scene, camera); renderer.setRenderTarget(null); };
  studio.show(view, teamOf(carId), S.world.scene.environment, true);
  await Promise.race([studio.ready(), new Promise(r => setTimeout(r, 4000))]);
  studio.frame(camera, S.car, y, 0, null, true); draw();
  studio.frame(camera, S.car, y, 0, null, false, { angle: 0, painting: false, phone: PHONE || innerWidth <= 900 }); draw();
  rt.dispose(); studio.leave(); if (parent) parent.add(view.root);
  camera.clearViewOffset(); camera.position.copy(was.p); camera.quaternion.copy(was.q); camera.fov = was.fov; camera.aspect = was.aspect; camera.updateProjectionMatrix();
}
await loader.settle(); await warmRooms(); await warmPlates(); loader.release();
renderer.setAnimationLoop(frame);
// The full-size ground pictures and sky come behind the game (src/world.js); a phone keeps the half-size ones.
if (!rpTape) setTimeout(() => { for (const t of teams) { prePic('/teams/' + t.id + '.png'); prePic('/team-cards/' + t.id + '.webp'); } }, 2000); // Team select's cards, behind the title
setTimeout(outlines, 2500); // the leaderboard's circuit outlines, one small file, behind the title
if (!PHONE && !Q.has('halfonly')) setTimeout(() => fetchFull(!(LIGHT && LIGHT.skyFile)).then(ok => { fullHere = ok; }), 3000);
if (rpTape && shapeOf(S.c.def.pts) !== rpTape.head.shape) { rpFail = 'This circuit has been changed since the race was driven, so the replay no longer fits it.'; rpTape = null; }
if (rpTape) { view.root.visible = false; loader.end(); await startReplay(rpTape); prefsSync(); } // a replay link: the race, nothing else
else if (rpFail) { await rpToGame(); $('replayNote').textContent = rpFail; $('replayNote').classList.remove('hidden'); prefsSync(); }
else {
{ const dc = dailyCircuit(); if (dc && !mp) await Promise.race([Promise.all([circuitDef(dc), daily.load()]).catch(() => {}), new Promise(r => setTimeout(r, 2500))]); menuDaily(); } // the Today's track card built behind the title, so it is whole when the menu opens
show('title'); loader.hold(); prefsSync();
}
stat('loaded', { time: Math.round(performance.now()) / 1000 }); try { sessionStorage.removeItem('apex.booting'); } catch { /* no session storage */ }
presence(() => mp && mp.watching ? { screen: 'multi', circuit: S.c.id } : ({ screen: state, circuit: S.c.id, mode: state === 'drive' || state === 'grid' || state === 'pause' ? playMode() : undefined, room: mp ? mp.room : undefined })); // a spectator is on the site, not driving and not in a room
// opened from an invite link (/?room=ABCD): straight into that room
{ const code = (Q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (code.length === 4) { history.replaceState(null, '', location.pathname); $('mpCode').value = code; show('multi'); drawLobby(); mpConnect(code, 'link'); } }

// test hooks: drive it from the console, or step it exactly when the tab is hidden
window.__apx = { online(n, d) { Object.assign(onlineNow, { n, d, at: Date.now() }); drawOnline(); }, // for checks: the scoreboard with these numbers
  open: name => ({ menu: () => show('menu'), world: () => show('world'), news: () => openNews('world'), settings: () => openSettings(), more: () => show('more'), keys: () => openKeys(), single: () => openSingle(), setup: () => openSetup(), team: () => openTeam(), board: () => openBoard(null, 'world'), multi: () => openMulti(), hub: () => openHub(), account: () => openAccount(), story: () => openStory() })[name](), // tools/checks/cut-check.mjs: any menu screen by name
  get globeOn() { return !!globe && scenePass.scene === globe.scene; }, sharp: async () => (await fetchFull(!(LIGHT && LIGHT.skyFile))) && sharpen(S.world.scene), get keys() { return keys; }, get S() { return S; }, get liveScreen() { return liveScreen.tex; }, get view() { return view; }, get camera() { return camera; }, get car() { return S.car; }, get dash() { return dashKind; }, get state() { return state; }, get warm() { return !!(mp && mp.racing && mp.warm); }, get astNow() { return JSON.stringify(astNow()); }, get awd() { return opts.awd + ':' + (S && S.tc.sim.car ? 1 : 0); }, toRoom() { mpToRoom(); }, get fps() { return fps; }, get quality() { return { level, pixelRatio: PR, levels: LEVELS, steps: STEPS, step: STEPS[level], gfx, screenFrameMs: perf.interval, badOfLast5: perf.bad.filter(Boolean).length }; }, step(n) { level = Math.max(0, Math.min(STEPS.length - 1, n)); applyStep(); return STEPS[level]; }, get best() { return best; }, get last() { return lastLap; }, camera, renderer, composer, circuits,
  auto(v) { auto = v; }, tow(v) { towTest = v; }, key(code, down) { keys[code] = down; }, get after() { return after; }, get podium() { return podium; }, get lapClock() { return { start: lapStart, valid: lapValid, best }; }, get lineup() { return lineup; }, get lineupSet() { return lineupSet; }, get lineupFor() { return lineupFor === (S && S.rivals); }, get race() { return race; }, get mp() { return mp; }, finish() { if (race && !race.finish && !after) finishRace(); }, press(code) { key(code); }, show, menuRoom(on) { if (on) menuRoom(); else leaveTeam(); }, startIntro, startGrid, swapCircuit,
  lightsOut() { seqT = lightsOutAt; }, tapeCompare, get storyRun() { return storyRun; }, storyRoom, get opts() { return opts; },
  sees: (...a) => sees(...a), tvSpot: (...a) => tvSpot(...a), get sightGrid() { return sightGrid; }, get play() { return play; }, get tape() { return tape; }, get tapeT() { return tapeT; }, get clip() { return clipRec; }, get saved() { return savedFiles; }, // replays: the one being watched, the race being recorded and its clock
  get daily() { return daily; }, lap(time) { lapDone(time); }, // today's track; and a lap of that time as if the car had just crossed the line (clean or not as the lap clock stands)
  // Stretches of the lap with something on or over the road. There should be none. Three tests at every 2 m of the lap,
  // at up to five places across the road:
  //   ground  - the open ground is at or above the road surface;
  //   over    - looking straight down from 2.5 m, something is above the surface (a wall, barrier, verge, kerb or another road);
  //   across  - looking along the road at 0.5 m and 1.6 m high, forwards and backwards, something stands in the way
  //             (anything at all in the world: walls, barriers, posts, boards).
  // A bridge passing more than 2.5 m overhead does not count.
  covered(step = 2) {
    const T = S.T, N = T.N, out = [], sides = new Map(), ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3(), p = new THREE.Vector3(), dir = new THREE.Vector3(), strips = [], all = [];
    let big = null, bigN = 0;
    S.world.scene.traverse(m => {
      if (!m.isMesh || /^(body|wheel_|steering_wheel|driver|helmet|ground-shade)/.test(m.name) || m === S.lineView?.mesh) return;
      if (['wall', 'barrier', 'grass', 'runoff', 'gravel', 'kerb', 'road', 'bridge deck'].includes(m.name)) strips.push(m);
      all.push(m); const n = m.geometry.attributes.position.count; if (!m.name && n > bigN) { bigN = n; big = m; }
    });
    const solid = strips.filter(m => m.name === 'wall' || m.name === 'barrier' || m.name === 'bridge deck'); // the strips that stand up
    // Everything else in the world (posts, boards, signs, the lights gantry): no corner of it may be inside the road's
    // width between 0.12 m and 2.5 m above the surface. The open ground has its own test below.
    const CELL = 8, cells = new Map(), key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL), inRoad = new Map(), v = new THREE.Vector3(), mx = new THREE.Matrix4();
    for (let i = 0; i < N; i++) { const k = key(T.x[i], T.z[i]); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
    const corner = () => {
      let best = -1, bd = 1e9; const cx = Math.floor(v.x / CELL), cz = Math.floor(v.z / CELL);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of cells.get((cx + a) + ',' + (cz + b)) || []) { if (Math.abs(v.y - T.y[i]) > 3.5) continue; const q = (v.x - T.x[i]) ** 2 + (v.z - T.z[i]) ** 2; if (q < bd) { bd = q; best = i; } }
      if (best < 0) return; const h = v.y - T.y[best], d = (v.x - T.x[best]) * T.nx[best] + (v.z - T.z[best]) * T.nz[best];
      if (h > 0.12 && h < 2.5 && Math.abs(d) < T.halfW - 0.1 && bd < d * d + T.ds * T.ds) inRoad.set(best & ~1, Math.max(inRoad.get(best & ~1) || 0, h));
    };
    for (const m of all) {
      if (m === big || strips.includes(m)) continue; m.updateMatrixWorld(); const p = m.geometry.attributes.position;
      for (let c = 0; c < (m.isInstancedMesh ? m.count : 1); c++) {
        if (m.isInstancedMesh) { m.getMatrixAt(c, mx); mx.premultiply(m.matrixWorld); } else mx.copy(m.matrixWorld);
        for (let q = 0; q < p.count; q++) { v.fromBufferAttribute(p, q).applyMatrix4(mx); corner(); }
      }
    }
    for (const m of solid) for (const mt of [].concat(m.material)) if (!sides.has(mt)) { sides.set(mt, mt.side); mt.side = THREE.DoubleSide; } // a thing blocks the road whichever way it faces
    const at = (i, d, h, v) => v.set(T.x[i] + T.nx[i] * d, T.y[i] + h, T.z[i] + T.nz[i] * d);
    let cur = null;
    for (let i = 0; i < N; i += step) {
      let what = '', over = 0; const j = (i + step) % N;
      for (const d of [-T.halfW + 0.3, -T.halfW / 2, 0, T.halfW / 2, T.halfW - 0.3]) {
        const g = S.world.groundAt(T.x[i] + T.nx[i] * d, T.z[i] + T.nz[i] * d) - T.y[i];
        if (g > -0.1) { what = 'ground'; over = Math.max(over, g); }
        ray.set(at(i, d, 2.5, o), down); ray.far = 2.5 - 0.15;
        const h = ray.intersectObjects(strips, false)[0]; if (h) { what = h.object.name + ' over'; over = Math.max(over, 2.5 - h.distance); }
        for (const hgt of [0.5, 1.6]) {
          at(i, d, hgt, o); at(j, d, hgt, p); dir.subVectors(p, o); ray.far = dir.length(); ray.set(o, dir.normalize());
          const x = ray.intersectObjects(solid, false)[0]; if (x) { what = x.object.name + ' across'; over = Math.max(over, hgt); }
        }
      }
      if (inRoad.has(i)) { what = 'object in the road'; over = Math.max(over, inRoad.get(i)); }
      if (what) { if (!cur || cur.what !== what) out.push(cur = { what, from: Math.round(i * T.ds), to: 0, over: 0 }); cur.to = Math.round(i * T.ds); cur.over = Math.max(cur.over, +over.toFixed(2)); } else cur = null;
    }
    for (const [mt, side] of sides) mt.side = side;
    return out;
  },
  lap(t) { lapValid = true; lapDone(t); },
  get mp() { return mp; }, // as if a clean lap of t seconds had just been finished
  get studio() { return studio; },
  paint(s) { if (cleanPaint(s)) paints.set(carId, s); else paints.delete(carId); wear(view, carId); }, // for checks: the player's car in a paint ('00a19b...0'), or nothing for its own
  get paints() { return paintsText(); }, get teamPick() { return teamPick; },
  get painted() { return [...carViews].filter(e => e[1].painted).map(e => e[0]).join(); }, // which of the kept cars wear paint: only the player's own may, outside Team Select
  get roomPainted() { return mp ? [...mp.remotes.values()].filter(r => r.view.body.userData.paint && r.view.body.userData.paint.worn).map(r => r.name + ':' + r.view.body.userData.paint.worn).join() : ''; },
  get teamReady() { return !teamPick || carViews.has(teamPick); }, // on the team screen: is the highlighted team's car here yet
  frames(n) { for (let i = 0; i < n; i++) frame(last + 16.7); }, // whole frames, for when the tab is hidden and the browser draws none
  advance(n) { for (let i = 0; i < n; i++) simStep(H); view.update(S.car, S.T, n * H); drawGhost(); cams.drive(CAMS[camIdx], S.car, S.T, view, n * H, true); S.world.follow(S.car.x, S.car.y, S.car.z); composer.render(0.016); } };
if (Q.has('auto')) { await wait(50); startIntro(); startGrid(); }
