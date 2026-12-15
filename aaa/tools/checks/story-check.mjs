// Story mode, played through in a hidden copy of the game: the Story item on the main menu, the difficulty choice, the
// team room (figures in front of the garage, lines one at a time, a question from the press), a chapter card over the
// fly-over, a race from the chapter's place on the grid with its cars, laps and opponents' level, the goal box and the
// engineer on the radio, then the story's own result: goal met (Continue the story) and goal missed (Try again). Also the
// chapter list, the pause menu's way back to the team, and that the player's own race settings come back afterwards.
// The rules in src/story.js (who is heard, judging, levels) are checked in node first.
//   node tools/checks/story-check.mjs [folder for pictures]     needs the dev server (BASE=..., default port 5391)
//   W=1600 H=900 for another window size; PHONE=1 lays it out as on a phone (pictures only for the extra screens)
// Sends no laps and claims no handle.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { CHAPTERS, judge, levelFor, heard, goalText } from '../../src/story.js';
const PORT = 9671, PROF = '/tmp/browser-gp-story-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
const PH = !!process.env.PHONE, W = +(process.env.W || (PH ? 1040 : 1280)), H = +(process.env.H || (PH ? 468 : 720));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };

// ── the rules, in node ──
const fresh = diff => ({ diff, at: 0, best: {}, miss: {}, ease: {}, said: {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
check('six chapters, each on a circuit, with a goal, a grid place inside the field and lines for win and miss', CHAPTERS.length === 6 && CHAPTERS.every(c => c.circuit && c.goal && c.start <= c.cars && c.win.length && c.miss.length && c.scene.length && c.radio.start && c.radio.last), CHAPTERS.length);
const m = fresh('medium');
check('Medium: easy opponents in the first three chapters, normal in the last three', CHAPTERS.map((_, i) => levelFor(m, i)).join() === 'easy,easy,easy,normal,normal,normal', CHAPTERS.map((_, i) => levelFor(m, i)));
check('Hard: one level up everywhere', CHAPTERS.map((_, i) => levelFor(fresh('hard'), i)).join() === 'normal,normal,normal,hard,hard,hard', 0);
check('Easy: never below easy', CHAPTERS.map((_, i) => levelFor(fresh('easy'), i)).join() === 'easy,easy,easy,easy,easy,easy', 0);
const e = fresh('medium'); e.ease[3] = 1; check('Make it easier lowers that chapter only', levelFor(e, 3) === 'easy' && levelFor(e, 4) === 'normal', 0);
const j = fresh('medium');
check('chapter 1: any finish meets the goal, and the story moves on', judge(j, 0, 8, true) && j.at === 1 && j.best[0] === 8, j);
check('chapter 2: 7th misses "6th or higher", the story stays, a miss is counted', !judge(j, 1, 7, true) && j.at === 1 && j.miss[1] === 1, j);
check('chapter 2: 6th meets it', judge(j, 1, 6, true) && j.at === 2, j);
check('replaying an earlier chapter does not move the story back', judge(j, 0, 3, true) && j.at === 2 && j.best[0] === 3, j);
check('a race not finished never meets the goal', !judge(fresh('medium'), 0, 1, false), 0);
const h = fresh('medium'); h.said.ready = 'bold';
check('a line that depends on an answer is heard only after that answer', heard(h, CHAPTERS[1].scene).some(l => /Three races/.test(l[1])) && !heard(h, CHAPTERS[1].scene).some(l => /Calm/.test(l[1])), 0);
check('goal wording', goalText(1) === 'Win the race' && goalText(3) === 'Finish on the podium' && goalText(6) === 'Finish 6th or higher' && goalText(1e9) === 'Finish the race', 0);

// ── in the game ──
if (OUT) mkdirSync(OUT, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--hide-scrollbars', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 60)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
const tag = PH ? 'phone-' : W !== 1280 ? W + '-' : '';
const shot = async name => { if (!OUT) return; await sleep(900); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${tag}${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const shown = sel => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return !!el && !el.classList.contains('hidden') && !!el.offsetParent; })()`);
const text = sel => ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`);
const room = async () => { await ev(`__apx.frames(3); 1`); return await ev(`__apx.state === 'story' && !!__apx.studio && __apx.view.root.parent === __apx.studio.scene && document.getElementById('shade').className === 'menu'`); };
const seed = st => ev(`localStorage.setItem('apex.story', ${JSON.stringify(JSON.stringify({ best: {}, miss: {}, ease: {}, said: {}, ...st }))}); 1`);
const lineNow = () => ev(`document.getElementById('stWho').textContent + ': ' + document.getElementById('stLine').textContent`);
// press Next until a question is asked or the scene ends; returns every line heard
const readScene = async () => { const got = []; for (let k = 0; k < 12; k++) { if (!await shown('#stSay')) break; got.push(await lineNow()); if (await ev(`document.getElementById('stAsk').children.length`)) break; if (await text('#stNext') === 'Done') { await click('#stNext'); break; } await click('#stNext'); await sleep(80); } return got; };
// from the intro to lights out, a few seconds of racing on auto drive
const toRace = async () => {
  await until(`__apx.state === 'intro'`, 240, 'the chapter card over the fly-over');
  await ev(`__apx.renderer.setAnimationLoop(null); 1`); await ev(`__apx.frames(40); 1`);
};
const goRace = async () => {
  await ev(`__apx.press('Enter'); __apx.frames(2); 1`);
  check('Enter skips the fly-over to the grid', await ev(`__apx.state`) === 'grid', await ev(`__apx.state`));
};
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: PH ? 2 : 1, mobile: PH });
if (PH) await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&circuit=monza${PH ? '&phone' : ''}` });
await until(`window.__apx && window.__apx.state === 'title'`, 240, 'the game to load');
await ev(`localStorage.removeItem('apex.story'); document.getElementById('titleGo').click(); 1`); await sleep(400);
const own = await ev(`({ rivals: __apx.opts.rivals, laps: __apx.opts.laps, level: __apx.opts.level })`);
check('the Story item is no longer marked Coming soon', await ev(`!document.querySelector('#menuList [data-go=story]').classList.contains('soon')`), 0);
await click('#menuList [data-go=story]'); await sleep(500);
check('Story opens its own screen, with the garage behind it', await ev(`__apx.state`) === 'story' && await ev(`!!__apx.studio && __apx.view.root.parent === __apx.studio.scene`), await ev(`__apx.state`));
check('a first visit asks for the difficulty, Medium has the keyboard', await shown('#stBegin') && await ev(`document.activeElement.dataset.d`) === 'medium', await ev(`document.activeElement.outerHTML.slice(0, 60)`));
await shot('1-begin');
await click('#stBeginList [data-d=medium]'); await sleep(400);
check('the first scene: the team boss speaks first, his figure in front', /^Tom Hale: Rafa is out/.test(await lineNow()) && /tom\.webp$/.test(await ev(`document.getElementById('stFigA').src`)), await lineNow());
await click('#stNext'); await sleep(500);
check('the next line is Rafa\'s, and Tom steps back behind him, dimmed', /^Rafa Duarte/.test(await lineNow()) && /tom\.webp$/.test(await ev(`document.getElementById('stFigB').src`)) && (PH || await shown('#stFigB')), await lineNow()); // a phone has room for one figure
await click('#stNext'); await sleep(500);
check('then the engineer, Mia Chen', /^Mia Chen/.test(await lineNow()) && /engineer\.webp$/.test(await ev(`document.getElementById('stFigA').src`)), await lineNow());
check('the room shows chapter 1 of 6, the goal and the start', /Italian Grand Prix/i.test(await text('#stTitle')) && /Chapter 1 of 6/.test(await text('#stSub')) && await text('#stGoalB') === 'Finish the race' && /8th of 8 · 3 laps/.test(await text('#stGoalS')), [await text('#stTitle'), await text('#stSub'), await text('#stGoalS')]);
await ev(`(() => { const el = document.getElementById('s-story'); el.dispatchEvent(new PointerEvent('pointermove', { clientX: innerWidth * 0.9, clientY: innerHeight * 0.5, bubbles: true })); })()`); await sleep(1200);
check('the figures move with the pointer (parallax)', Math.abs(await ev(`+getComputedStyle(document.getElementById('s-story')).getPropertyValue('--px')`)) > 0.3, await ev(`getComputedStyle(document.getElementById('s-story')).getPropertyValue('--px')`));
await shot('2-room');
await click('#stNext'); await click('#stGo');
await toRace();
check('chapter 1 at Monza: 8 cars, 3 laps, easy opponents', await ev(`__apx.S.c.id`) === 'monza' && await ev(`__apx.S.rivals.list.length`) === 7 && await ev(`__apx.opts.laps`) === 3 && await ev(`__apx.opts.level`) === 'easy', [await ev(`__apx.S.c.id`), await ev(`__apx.S.rivals && __apx.S.rivals.list.length`), await ev(`__apx.opts.level`)]);
check('the chapter card over the fly-over, the circuit card hidden', await shown('#storyCard') && /Two hours later/.test(await text('#scTxt')) && !(await shown('#introCard')), await text('#scTxt'));
await shot('3-card');
await goRace();
check('the goal box under the tower, a big goal line across the top', await shown('#storyBox') && await text('#sbGoal') === 'Finish the race' && await shown('#storyBig'), await text('#sbGoal'));
await ev(`__apx.frames(20); 1`);
check('the player lines up 8th of 8 (last), as the chapter says', /You start 8th/.test(await text('#sbNow')), await text('#sbNow'));
await shot('4-grid');
await ev(`__apx.auto(true); __apx.lightsOut(); __apx.frames(200); 1`);
check('racing; the engineer on the radio after the start', await ev(`__apx.state`) === 'drive' && /^Mia: “Clean start/.test(await text('#radio')) && await ev(`document.getElementById('radio').classList.contains('on')`), await text('#radio'));
check('the goal box says how the player stands against the goal', /on target/.test(await text('#sbNow')) && await ev(`document.getElementById('storyBox').className`) === 'ok', await text('#sbNow'));
await shot('5-race');
await ev(`__apx.auto(false); __apx.finish(); __apx.frames(2); __apx.press('Enter'); __apx.frames(2); 1`);
await until(`__apx.state === 'results' || __apx.state === 'podium'`, 20, 'the result');
if (await ev(`__apx.state`) === 'podium') { await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'results'`, 10, 'the result'); }
check('goal met: the story result, Continue the story first, no Race again', await shown('#storyEnd') && /Goal met/.test(await text('#seTag')) && await shown('[data-result=story-next]') && !await shown('[data-result=again]') && !await shown('[data-result=story-retry]') && await ev(`document.activeElement.dataset.result`) === 'story-next', [await text('#seTag'), await ev(`document.activeElement.dataset.result`)]);
check('the story moved on to chapter 2 and is saved', await ev(`JSON.parse(localStorage.getItem('apex.story')).at`) === 1, await ev(`localStorage.getItem('apex.story')`));
await shot('6-result-met');
await click('[data-result=story-next]'); await sleep(600);
check('back in the room after the race: the garage behind it, under the menu\'s shade', await room(), await ev(`[__apx.state, document.getElementById('shade').className]`));
check('back in the room, the player\'s own race settings are back', await ev(`__apx.state`) === 'story' && JSON.stringify(await ev(`({ rivals: __apx.opts.rivals, laps: __apx.opts.laps, level: __apx.opts.level })`)) === JSON.stringify(own) && !await ev(`__apx.storyRun`), await ev(`({ rivals: __apx.opts.rivals, laps: __apx.opts.laps, level: __apx.opts.level })`));
const after1 = await readScene();
check('the team speaks after the race, then the press asks a question with two answers', after1.some(l => /Tom Hale: Not bad/.test(l)) && /The press/.test(after1[after1.length - 1]) && await ev(`document.getElementById('stAsk').children.length`) === 2, after1);
await ev(`__apx.frames(3); 1`); await shot('7-question');
await click('#stAsk [data-v=calm]'); await sleep(400);
const scene2 = await readScene();
check('the answer changes what is said next: "I read your interview. Calm."', /I read your interview/.test(scene2[0] || '') && !scene2.some(l => /Three races/.test(l)), scene2);
check('the room now shows chapter 2, Silverstone, start 9th of 10', /British Grand Prix/i.test(await text('#stTitle')) && /9th of 10/.test(await text('#stGoalS')), [await text('#stTitle'), await text('#stGoalS')]);
await click('#stChapBtn'); await sleep(300);
check('Chapters: 1 and 2 open, 3 locked', await ev(`[...document.querySelectorAll('#stChList button')].map(b => b.disabled ? 0 : 1).join('')`) === '110000', await ev(`[...document.querySelectorAll('#stChList button')].map(b => b.disabled ? 0 : 1).join('')`));
await ev(`__apx.frames(3); 1`); await shot('8-chapters');
await ev(`__apx.press('Escape'); 1`); await sleep(200);
check('Esc closes the chapter list and stays in the story', await ev(`__apx.state`) === 'story' && !await shown('#stChapters'), await ev(`__apx.state`));
await click('#stGo');
await toRace();
check('chapter 2 at Silverstone: 10 cars', await ev(`__apx.S.c.id`) === 'silverstone' && await ev(`__apx.S.rivals.list.length`) === 9, [await ev(`__apx.S.c.id`), await ev(`__apx.S.rivals && __apx.S.rivals.list.length`)]);
await goRace(); await ev(`__apx.frames(20); 1`); await shot('9a-grid-silverstone');
const grid = await ev(`__apx.S.rivals.list.map(r => r.slot).sort((a, b) => a - b).join()`);
check('the player on the 9th grid box, the AI cars on the other nine', /You start 9th/.test(await text('#sbNow')) && grid === '0,1,2,3,4,5,6,7,9', [await text('#sbNow'), grid]);
await ev(`__apx.lightsOut(); __apx.frames(30); 1`);
check('9th against a goal of 6th: the box says three more to pass', /9th · 3 more to pass/.test(await text('#sbNow')) && await ev(`document.getElementById('storyBox').className`) === 'no', await text('#sbNow'));
// __apx.finish() ends the race at once, when nobody else has finished: the eight cars ahead are given their finish first, so the player is 9th
await ev(`__apx.S.rivals.list.filter(r => r.slot < 8).forEach((r, k) => { r.finish = 0.01 + k * 0.01; }); __apx.finish(); __apx.frames(2); __apx.press('Enter'); __apx.frames(2); 1`);
await until(`__apx.state === 'results' || __apx.state === 'podium'`, 20, 'the result');
if (await ev(`__apx.state`) === 'podium') { await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'results'`, 10, 'the result'); }
check('goal missed: Try again first; Make it easier (the opponents are already on Easy, so: two places up the grid)', /Goal missed/.test(await text('#seTag')) && await shown('[data-result=story-retry]') && /two places/.test(await text('#storyEasier')) && !await shown('[data-result=story-next]') && await ev(`document.activeElement.dataset.result`) === 'story-retry', [await text('#seTag'), await ev(`document.activeElement.dataset.result`)]);
await shot('9-result-missed');
await click('[data-result=story-retry]');
await until(`__apx.state === 'intro'`, 20, 'the same chapter again');
check('Try again: the same chapter, the same grid place', await ev(`__apx.storyRun && __apx.storyRun.i`) === 1 && await ev(`__apx.S.c.id`) === 'silverstone', await ev(`__apx.storyRun && __apx.storyRun.i`));
await goRace(); await ev(`__apx.press('Escape'); 1`);
check('the pause menu offers Back to the team', /Back to the team/.test(await text('#pauseList button:last-child')), await text('#pauseList button:last-child'));
await click('#pauseList button:last-child'); await sleep(500);
check('Back to the team: the garage behind the room again', await room(), await ev(`[__apx.state, document.getElementById('shade').className]`));
check('Back to the team: the story room, own settings back', await ev(`__apx.state`) === 'story' && JSON.stringify(await ev(`({ rivals: __apx.opts.rivals, laps: __apx.opts.laps, level: __apx.opts.level })`)) === JSON.stringify(own), await ev(`__apx.state`));
await click('#stMenu'); await sleep(300);
check('Main menu from the story room', await ev(`__apx.state`) === 'menu', await ev(`__apx.state`));

// ── every later chapter starts where the story says: circuit, cars, opponents' level, grid place ──
const want = [null, null, ['spa', 10, 'easy', 10], ['suzuka', 10, 'normal', 6], ['monaco', 10, 'normal', 1], ['interlagos', 10, 'normal', 4]];
const backToMenu = async () => { await ev(`__apx.press('Escape'); 1`); await click('#pauseList button:last-child'); await sleep(400); await click('#stMenu'); await sleep(300); };
for (const i of [2, 3, 5]) {
  await seed({ diff: 'medium', at: i, said: { ready: 'calm', seat: 'bold' } }); await click('#menuList [data-go=story]'); await sleep(400);
  const [cid, cars, lv, start] = want[i];
  check(`chapter ${i + 1}: the room shows it, and nothing is asked first (both questions answered)`, (await lineNow()).indexOf('The press') < 0 && new RegExp(`Chapter ${i + 1} of 6`).test(await text('#stSub')), [await lineNow(), await text('#stSub')]);
  if (i === 5) check('chapter 6: Tom\'s line only', /Whatever happens today/.test(await lineNow()), await lineNow());
  await click('#stGo'); await toRace(); await goRace(); await ev(`__apx.frames(20); 1`);
  check(`chapter ${i + 1}: no radio line left over from the last race`, !await ev(`document.getElementById('radio').classList.contains('on')`), await text('#radio'));
  check(`chapter ${i + 1} at ${cid}: ${cars} cars, ${lv} opponents, from ${start}`, await ev(`__apx.S.c.id`) === cid && await ev(`__apx.S.rivals.list.length`) === cars - 1 && await ev(`__apx.opts.level`) === lv && new RegExp(`You start ${start}(st|nd|rd|th)`).test(await text('#sbNow')), [await ev(`__apx.S.c.id`), await ev(`__apx.S.rivals && __apx.S.rivals.list.length`), await ev(`__apx.opts.level`), await text('#sbNow')]);
  await shot(`10-grid-ch${i + 1}`);
  await backToMenu();
}
// ── Monaco from pole, driven to the real flag on auto (two laps, not three, to save time) ──
await seed({ diff: 'medium', at: 4, said: { ready: 'calm', seat: 'calm' } }); await click('#menuList [data-go=story]'); await sleep(400);
check('chapter 5: the line that follows the answer "That is the team\'s choice"', /You said it was our choice/.test(await lineNow()), await lineNow());
await click('#stGo'); await toRace(); await ev(`__apx.opts.laps = 2; 1`); await goRace(); await ev(`__apx.frames(20); 1`);
check('chapter 5 at Monaco: on pole', await ev(`__apx.S.c.id`) === 'monaco' && /You start 1st/.test(await text('#sbNow')), await text('#sbNow'));
await ev(`__apx.auto(true); __apx.lightsOut(); 1`);
let lastLap = false; const t0 = Date.now();
while (Date.now() - t0 < 300000) { await ev(`__apx.frames(300); 1`); if (/Last lap/.test(await text('#radio'))) lastLap = true; if (await ev(`!!__apx.after || __apx.state !== 'drive'`)) break; }
check('the engineer calls the last lap on the radio', lastLap, await text('#radio'));
const placeAtFlag = await ev(`__apx.storyRun && __apx.storyRun.place`);
check('the car took the flag by itself, and the story knows the place', await ev(`!!__apx.after && __apx.after.why === 'finish'`) && placeAtFlag >= 1, [await ev(`__apx.state`), placeAtFlag, Math.round((Date.now() - t0) / 1000) + ' s']);
for (let k = 0; k < 40 && await ev(`__apx.state`) !== 'results'; k++) { await ev(`__apx.press('Enter'); __apx.frames(5); 1`); await sleep(150); }
const met = placeAtFlag === 1;
check(`the result follows the place (${placeAtFlag}): ${met ? 'goal met' : 'goal missed'}`, await ev(`__apx.state`) === 'results' && new RegExp(met ? 'Goal met' : 'Goal missed').test(await text('#seTag')) && await shown(met ? '[data-result=story-next]' : '[data-result=story-retry]'), [await ev(`__apx.state`), await text('#seTag')]);
await shot('11-monaco-result');
await click('[data-result=menu]'); await sleep(300);
// ── a question left unanswered (the player went to the menu from the result) is asked when the room opens ──
await seed({ diff: 'medium', at: 1, said: {} }); await click('#menuList [data-go=story]'); await sleep(400);
check('an unanswered question is asked first when the room opens', /The press/.test(await lineNow()) && /reserve driver ready/.test(await lineNow()) && await ev(`document.getElementById('stAsk').children.length`) === 2, await lineNow());
await click('#stAsk [data-v=bold]'); await sleep(300);
check('then the chapter\'s scene, with the line that follows that answer', /Three races, you told them/.test(await lineNow()), await lineNow());
// ── Easy: Make it easier still has something to give (a better grid place) ──
await click('#stMenu'); await sleep(200);
await seed({ diff: 'easy', at: 1, said: { ready: 'calm' } }); await click('#menuList [data-go=story]'); await sleep(400);
await click('#stGo'); await toRace(); await goRace(); await ev(`__apx.lightsOut(); __apx.frames(30); 1`);
await ev(`__apx.S.rivals.list.filter(r => r.slot < 8).forEach((r, k) => { r.finish = 0.01 + k * 0.01; }); __apx.finish(); __apx.frames(2); __apx.press('Enter'); __apx.frames(2); 1`);
await until(`__apx.state === 'results' || __apx.state === 'podium'`, 20, 'the result');
if (await ev(`__apx.state`) === 'podium') { await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'results'`, 10, 'the result'); }
check('on Easy, a missed goal offers Make it easier: two places up the grid', await shown('[data-result=story-easier]') && /two places/.test(await text('#storyEasier')), await text('#storyEasier'));
await click('[data-result=story-easier]'); await until(`__apx.state === 'intro'`, 20, 'the chapter again');
await goRace(); await ev(`__apx.frames(20); 1`);
check('the chapter again, from 7th', /You start 7th/.test(await text('#sbNow')), await text('#sbNow'));
await backToMenu();
// ── the end of the season, and starting over ──
await seed({ diff: 'medium', at: 6, said: { ready: 'calm', seat: 'calm' } }); await click('#menuList [data-go=story]'); await sleep(400);
check('season complete: Champion, no Go to race, the keyboard on Chapters', /Champion/.test(await text('#stTitle')) && !await shown('#stGo') && await ev(`document.activeElement.id`) === 'stChapBtn', [await text('#stTitle'), await ev(`document.activeElement.id`)]);
check('the garage behind the champion\'s room', await room(), 0);
await shot('12-champion');
await click('#stChapBtn'); await sleep(200);
check('every chapter can be raced again', await ev(`[...document.querySelectorAll('#stChList button')].every(b => !b.disabled)`), 0);
await click('#stReset');
check('New season asks for a second press', /Press again/.test(await text('#stReset')) && await ev(`JSON.parse(localStorage.getItem('apex.story')).at`) === 6, await text('#stReset'));
await click('#stReset'); await sleep(200);
check('the second press starts over at the difficulty choice', await shown('#stBegin') && await ev(`JSON.parse(localStorage.getItem('apex.story')).at`) === 0, 0);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
