// Story mode: one short season told across six races, from the reserve driver's first call-up to a title decider.
// Built the way F1 25's Braking Point tells its story: a room between races where the people around you talk (here as
// cut-out figures in front of the garage, moving a little with the pointer), a chapter card over the fly-over, the
// last laps of a race with one goal, the team's radio as text, and a retry when the goal is missed.
//
// Every race is a standing start (a red-flag restart, in the story) from a set place on the grid, with a few laps to
// go. Goals are about the player's place only: the game has one car per team, so there is no teammate on the road,
// and which AI car is quick is drawn again for every race, so "catch driver X" would be luck.
//
// Saved in this browser only (localStorage apex.story): the difficulty, the chapter reached, the best place in each
// chapter, misses, how much easier a chapter has been made, and the answers given to the press.

export const CAST = {
  mia: { name: 'Mia Chen', role: 'Your race engineer', pic: '/story/engineer.webp' },
  rafa: { name: 'Rafa Duarte', role: 'The driver you replace', pic: '/story/rafa.webp' },
  tom: { name: 'Tom Hale', role: 'Team boss', pic: '/story/tom.webp' },
  press: { name: 'The press', role: 'A question for you', pic: '/story/you.webp' }
};
const LEVELS = ['easy', 'normal', 'hard', 'pro'];
export const DIFFS = { easy: ['Easy', -1, 'Slower opponents in every chapter. For a first season.'], medium: ['Medium', 0, 'The season as it was written: easy opponents at first, normal ones at the end.'], hard: ['Hard', 1, 'Every chapter one level harder. The last races are against Hard opponents.'] };

// A line: who says it and what. ask: a question with two answers, kept under that name; if: said only after that answer.
export const CHAPTERS = [
  { circuit: 'monza', place: 'Monza', gp: 'Italian Grand Prix', part: 'Part 1 · The call-up', cars: 8, start: 8, laps: 3, level: 0, goal: 1e9,
    card: 'Rafa Duarte broke his wrist in practice. Two hours later the team called its reserve driver: you. A red flag has stopped the race, and it restarts with three laps to go. You line up last.',
    scene: [['tom', 'Rafa is out. Broken wrist. You are in the car today.'], ['rafa', 'Sorry, rookie, bad timing. Look after my car, yes?'], ['mia', 'Three laps from a standing start. No heroics. Bring the car home and we learn a lot.']],
    radio: { start: 'Clean start, that is all we need.', last: 'Last lap. Keep it on the road.' },
    win: [['mia', 'Car home, first race done. Well driven.'], ['tom', 'Not bad for two hours of warning.']],
    miss: [['mia', 'That one got away from us. Shake it off and go again.']],
    ask: { key: 'ready', who: 'press', text: '"Is a reserve driver ready for Formula 1?"', options: [['calm', 'Let the driving answer'], ['bold', 'Give me three races']] } },
  { circuit: 'silverstone', place: 'Silverstone', gp: 'British Grand Prix', part: 'Part 1 · The call-up', cars: 10, start: 9, laps: 3, level: 0, goal: 6,
    card: 'A shower stopped the race, and the track has dried. It restarts with three laps to go, and you line up 9th. The team has not scored a point all year.',
    scene: [['tom', 'I read your interview. Calm. I like calm.', 'ready=calm'], ['tom', 'Three races, you told them. Fine. This is the second one.', 'ready=bold'], ['mia', 'Silverstone is fast and the car likes it. Eight cars ahead of you, and we only need to beat three.'], ['rafa', 'Copse is flat. Do not lift.']],
    radio: { start: 'Good. Three places, that is the job.', last: 'Last lap. Everything you have.' },
    win: [['mia', 'Points! The whole garage is shouting.'], ['tom', 'First points of the year. Thank you.']],
    miss: [['mia', 'We needed sixth. Be patient on the first lap and go again.']] },
  { circuit: 'spa', place: 'Spa-Francorchamps', gp: 'Belgian Grand Prix', part: 'Part 2 · Points', cars: 10, start: 10, laps: 3, level: 0, goal: 5,
    card: 'The team has a new floor for the car, and brings it to Spa, the longest lap of the year. A gearbox change puts you at the back. Three laps to go after the restart.',
    scene: [['mia', 'New floor, more grip in the fast corners. Use it through Pouhon.'], ['tom', 'Top five here and our sponsors stay for next year.'], ['rafa', 'From the back? Good. More cars to pass.']],
    radio: { start: 'Long straights here. Use the slipstream.', last: 'Last lap. Kemmel is your best chance.' },
    win: [['tom', 'Top five from the back. The sponsors called me before you were out of the car.'], ['rafa', 'Okay, okay. You can drive.']],
    miss: [['mia', 'Top five was the target. The car has the speed, go again.']] },
  { circuit: 'suzuka', place: 'Suzuka', gp: 'Japanese Grand Prix', part: 'Part 2 · Points', cars: 10, start: 6, laps: 3, level: 1, goal: 3,
    card: 'Rafa\'s wrist is healing, and the paddock is asking who keeps the seat. You start 6th at Suzuka, three laps after the restart. A podium would settle it.',
    scene: [['rafa', 'The doctor says two more races for me. So drive well. Or drive very well.'], ['tom', 'I will be honest with you. The seat for next year is open.'], ['mia', 'Your best chances are into turn 1 and the last chicane. The Esses are for being tidy.']],
    radio: { start: 'Podium is the target. Stay calm in the Esses.', last: 'Last lap. Into the chicane, that is the place.' },
    win: [['mia', 'Podium! Your first podium!'], ['tom', 'Well. That settles a few questions.']],
    miss: [['mia', 'Not a podium this time. Let us go again.']],
    ask: { key: 'seat', who: 'press', text: '"Rafa is almost fit. Should the team keep you?"', options: [['calm', 'That is the team\'s choice'], ['bold', 'Look at the results']] } },
  { circuit: 'monaco', place: 'Monaco', gp: 'Monaco Grand Prix', part: 'Part 3 · The title', cars: 10, start: 1, laps: 3, level: 1, goal: 1,
    card: 'Pole position at Monaco. Nobody passes here unless you let them. The race was stopped for a crash at the tunnel, and three laps remain.',
    scene: [['tom', 'You said it was our choice. We have chosen: the seat is yours.', 'seat=calm'], ['tom', 'You told them to look at the results. They are. So are we: the seat is yours.', 'seat=bold'], ['mia', 'Do not brake early into the hairpin. If they try a move, it will be there.'], ['rafa', 'Win this and I carry your helmet for a year.']],
    radio: { start: 'Good start. Now just hold the line.', last: 'Last lap. Tight at the hairpin, tight at the chicane.' },
    win: [['rafa', 'Fine. Where is the helmet?'], ['mia', 'Monaco winner! We are in the title fight.']],
    miss: [['mia', 'They got through. At Monaco, defend the inside. Again.']] },
  { circuit: 'interlagos', place: 'Interlagos', gp: 'São Paulo Grand Prix', part: 'Part 3 · The title', cars: 10, start: 4, laps: 4, level: 1, goal: 1,
    card: 'The last race of the season. You and the leader are level on points, and you start 4th. Four laps after the restart. Win, and the title is yours.',
    scene: [['tom', 'Whatever happens today, you are in the car next year.'], ['rafa', 'Wrist is fixed. I will watch from the pit wall. Go.'], ['mia', 'Four laps. Senna S, then the long run up the hill. Win it.']],
    radio: { start: 'Four laps. Pass them one at a time.', last: 'Last lap. Win it.' },
    win: [['mia', 'Champion! You are the champion!'], ['tom', 'From reserve driver to champion in one season.'], ['rafa', 'Keep the helmet. You earned it.']],
    miss: [['mia', 'So close. The title is still there. Go again.']] }
];

export const goalText = g => g === 1 ? 'Win the race' : g === 3 ? 'Finish on the podium' : g > 20 ? 'Finish the race' : `Finish ${g}${['th', 'st', 'nd', 'rd'][g] || 'th'} or higher`;
export const placeText = n => n + ((n % 100 > 10 && n % 100 < 14) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

const KEY = 'apex.story';
const blank = () => ({ diff: '', at: 0, best: {}, miss: {}, ease: {}, said: {} });
export function load() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && typeof s === 'object' ? { ...blank(), ...s } : blank(); } catch { return blank(); } }
export function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: the season is not kept */ } }
// The opponents' level for a chapter: the chapter's own, moved by the difficulty. Each "make it easier" takes it down one
// level; once the opponents are on Easy, each one moves the player two places up the grid instead.
const rawLevel = (s, i) => Math.max(0, Math.min(3, CHAPTERS[i].level + (DIFFS[s.diff] ? DIFFS[s.diff][1] : 0)));
export function levelFor(s, i) { return LEVELS[Math.max(0, rawLevel(s, i) - (s.ease[i] || 0))]; }
export function startFor(s, i) { return Math.max(1, Math.min(CHAPTERS[i].start, CHAPTERS[i].cars) - 2 * Math.max(0, (s.ease[i] || 0) - rawLevel(s, i))); }
// what "make it easier" would do next, or '' when nothing is left to give
export function easier(s, i) { return levelFor(s, i) !== 'easy' ? 'Slower opponents for this chapter' : startFor(s, i) > 1 ? 'Start two places further up the grid' : ''; }
const met = (s, i, place) => place <= Math.min(CHAPTERS[i].goal, CHAPTERS[i].cars);
// a race of chapter i ended with the player in place (1 = first); finished = the player crossed the line
export function judge(s, i, place, finished) {
  const ok = finished && met(s, i, place);
  if (ok) { s.best[i] = Math.min(s.best[i] || 99, place); if (s.at === i) s.at = i + 1; s.miss[i] = 0; } else s.miss[i] = (s.miss[i] || 0) + 1;
  save(s); return ok;
}
// the lines of a scene that this player hears, given the answers they gave
export const heard = (s, lines) => lines.filter(l => !l[2] || l[2].split('=')[1] === s.said[l[2].split('=')[0]]);

// ── the story room (screen s-story) ──
// hooks: race(i) starts chapter i; menu() goes back to the main menu
export function makeStoryRoom(hooks) {
  const $ = id => document.getElementById(id), el = $('s-story');
  let s = load(), i = 0, lines = [], k = 0, after = null, view = 'room';
  const fig = (img, who) => { const c = CAST[who]; if (!c) { img.classList.add('hidden'); return; } img.classList.remove('hidden'); if (img.dataset.who !== who) { img.dataset.who = who; img.src = c.pic; img.classList.remove('in'); void img.offsetWidth; img.classList.add('in'); } };
  function say() {
    const l = lines[k], ask = l && l[3];
    $('stSay').classList.toggle('hidden', !l);
    if (!l) return;
    const c = CAST[l[0]]; $('stWho').textContent = c.name; $('stRole').textContent = c.role; $('stLine').textContent = l[1];
    // the speaker stands in front; the one who spoke before stands behind, dimmed
    const prev = lines.slice(0, k).reverse().find(q => q[0] !== l[0] && q[0] !== 'press');
    fig($('stFigA'), l[0]); fig($('stFigB'), prev ? prev[0] : null);
    $('stAsk').innerHTML = ask ? ask.options.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('') : '';
    $('stNext').classList.toggle('hidden', !!ask); $('stNext').textContent = k < lines.length - 1 ? 'Next' : 'Done';
    if (ask) $('stAsk').firstElementChild.focus(); else $('stNext').focus();
  }
  function next() {
    if (k < lines.length - 1) { k++; say(); return; }
    if (after) { const a = after; after = null; a(); return; }
    $('stGo').focus();
  }
  $('stNext').onclick = next;
  $('stAsk').onclick = e => { const b = e.target.closest('button'); if (!b) return; const q = lines[k][3]; s.said[q.key] = b.dataset.v; save(s); next(); };
  // a scene: its lines, then what follows (after)
  function scene(list, then) { lines = heard(s, list); k = 0; after = then || null; say(); }
  function draw() {
    const done = s.at >= CHAPTERS.length; i = Math.min(s.at, CHAPTERS.length - 1);
    const c = CHAPTERS[i];
    for (const p of ['stBegin', 'stChapters']) $(p).classList.toggle('hidden', view !== p);
    el.classList.toggle('begin', view === 'stBegin');
    el.classList.toggle('chap', view === 'stChapters');
    $('stPart').textContent = done ? 'Story · Season complete' : 'Story · ' + c.part;
    $('stTitle').textContent = done ? 'Champion' : c.gp;
    $('stSub').textContent = done ? 'You won the title. Race any chapter again.' : `Chapter ${i + 1} of ${CHAPTERS.length} · ${DIFFS[s.diff] ? DIFFS[s.diff][0] : ''}`;
    $('stDots').innerHTML = CHAPTERS.map((_, q) => `<u class="${q < s.at ? 'd' : q === s.at ? 'n' : ''}"></u>`).join('');
    $('stGoalB').textContent = goalText(c.goal); $('stGoalS').textContent = `You start ${placeText(startFor(s, i))} of ${c.cars} · ${c.laps} laps to go`;
    $('stGoal').classList.toggle('hidden', done); $('stGo').classList.toggle('hidden', done);
    $('stGo').innerHTML = `Go to race <span>${c.place}</span>`;
  }
  function chapters() {
    view = 'stChapters'; draw(); $('stReset').classList.remove('ask'); $('stReset').textContent = 'New season';
    $('stChList').innerHTML = CHAPTERS.map((c, q) => { const open = q <= s.at; return `<button data-i="${q}"${open ? '' : ' disabled'}><i>${q + 1}</i><b>${c.gp}</b><span>${goalText(c.goal)}${s.best[q] ? ' · best ' + placeText(s.best[q]) : q === s.at ? ' · next' : open ? '' : ' · locked'}</span></button>`; }).join('');
    const b = $('stChList').querySelector(`[data-i="${Math.min(s.at, CHAPTERS.length - 1)}"]`) || $('stChList').firstElementChild; b.focus();
  }
  $('stChList').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) hooks.race(+b.dataset.i); };
  $('stChBack').onclick = () => { view = 'room'; draw(); $('stGo').focus(); };
  $('stReset').onclick = () => {
    const b = $('stReset'); if (!b.classList.contains('ask')) { b.classList.add('ask'); b.textContent = 'Press again: start over'; return; }
    s = blank(); save(s); view = 'stBegin'; draw(); $('stSay').classList.add('hidden'); fig($('stFigA'), 'rafa'); fig($('stFigB'), null); $('stBeginList').children[1].focus();
  };
  $('stGo').onclick = () => hooks.race(i);
  $('stScene').onclick = () => { view = 'room'; draw(); scene(CHAPTERS[i].scene); };
  $('stChapBtn').onclick = chapters;
  $('stMenu').onclick = () => hooks.menu();
  $('stBeginList').onclick = e => { const b = e.target.closest('button'); if (!b) return; s = blank(); s.diff = b.dataset.d; save(s); view = 'room'; draw(); scene(CHAPTERS[0].scene); };
  for (const b of $('stBeginList').children) b.onfocus = b.onmouseenter = () => { $('stBeginHelp').textContent = DIFFS[b.dataset.d][2]; };
  // parallax: the figures move with the pointer, the near one more than the far one; with no pointer (a phone) they drift slowly
  let px = 0, py = 0, tx = 0, ty = 0, moved = 0, raf = 0;
  el.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; moved = performance.now(); });
  function loop(now) {
    if (!el.classList.contains('on')) { raf = 0; return; }
    if (now - moved > 4000) { tx = Math.sin(now / 2600) * 0.6; ty = Math.sin(now / 1900) * 0.3; }
    px += (tx - px) * 0.06; py += (ty - py) * 0.06;
    el.style.setProperty('--px', px.toFixed(4)); el.style.setProperty('--py', py.toFixed(4));
    raf = requestAnimationFrame(loop);
  }
  return {
    get state() { return s; }, get chapter() { return i; },
    // opened from the main menu, or back from a race. then: lines to play first (after a race), and what comes next
    open(then) {
      s = load(); view = s.diff ? 'room' : 'stBegin'; draw();
      if (!raf) raf = requestAnimationFrame(loop);
      if (view === 'stBegin') { $('stSay').classList.add('hidden'); fig($('stFigA'), 'rafa'); fig($('stFigB'), null); $('stBeginList').children[1].focus(); return; }
      if (then) return then();
      const q = CHAPTERS.slice(0, s.at).find(c => c.ask && !s.said[c.ask.key]);
      const rest = () => { if (s.at < CHAPTERS.length) scene(CHAPTERS[i].scene); else { lines = []; say(); fig($('stFigA'), 'mia'); fig($('stFigB'), 'rafa'); $('stChapBtn').focus(); } };
      if (q) scene([[q.ask.who, q.ask.text, null, q.ask]], rest); else rest();
    },
    scene, chapters,
    // Esc: from the chapter list back to the room; true when it was used
    esc() { if (view === 'stChapters') { $('stChBack').click(); return true; } return false; },
    reload() { s = load(); },
    reset() { s = blank(); save(s); }
  };
}
