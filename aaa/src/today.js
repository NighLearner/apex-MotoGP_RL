import './today.css';
import { daily } from './daily.js';
import { account } from './account.js';
import { fmtLap } from './laps.js';
import { validLapData } from '../server/daily.mjs';
import { dailyTape, shapeOf } from './replay.js';

export const tips = {
  yasmarina:'Brake early for the hairpin. Straighten up before accelerating onto the long straight.',
  monza:'Brake in a straight line for the opening chicane. Leave room for the second kerb.',
  suzuka:'Take a little less speed into the first S so the car is ready for the next change of direction.',
  oval:'Use a single smooth steering input through each bend to keep your speed up.',
  monaco:'Leave a margin at the barriers. A clean exit from the tunnel sets up your braking for the chicane.',
  silverstone:'Keep the car balanced through the fast changes of direction. Aim for a clean exit onto Hangar Straight.',
  paperclip:'Enter wide and wait for a late apex so you can accelerate earlier down the straight.',
  spa:'Focus on the exit of La Source. Build speed smoothly for the climb that follows.',
  cota:'Look past the uphill hairpin to spot the exit before turning in.',
  trioval:'Keep the steering light through the shallow bend and use the track width on exit.',
  interlagos:'Leave room on the first left of the Senna S so you can open up the right that follows.',
  zandvoort:'Let the banking carry the car through the bend. Ease off if you need a second steering input.',
  eight:'Look across the crossover and unwind the wheel before changing direction.',
  imola:'Keep off the tall kerbs at the chicanes to keep the car settled under power.',
  redbullring:'Brake before the crest at the uphill hairpin and wait for the car to rotate.',
  bahrain:'Release the brake gradually through the downhill left to avoid running wide.',
  hungaroring:'Trade a little speed at the first apex of each pair for a better line through the second.',
  catalunya:'Aim for one smooth arc through the long right. Avoid adding steering as you accelerate.',
  montreal:'Keep the car straight under braking and leave a margin at the final chicane wall.',
  mexico:'Slow down early for the stadium section. Focus on traction on the way out.',
  shanghai:'Be patient through the tightening first corner. Save the inside line for the late apex.',
  baku:'Give the inside wall space through the narrow section. Prioritize the exit onto the long straight.',
  jeddah:'Pick a reference point beyond each fast turn to line up the next one before you arrive.',
  miami:'Slow the car before the tight chicane so you can keep the steering light over the kerbs.',
  lusail:'Use a small lift before the fast bends to settle the front tyres. Hold a steady arc.',
  madrid:'Find a repeatable braking marker for each tight bend before trying to brake later.',
  sepang:'Leave space on the exit of the first right to set up the left immediately after it.'
};
const $ = id => document.getElementById(id);
const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V11a8 8 0 0 1 16 0v10l-4-3-4 3-4-3Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="11" r="1.6"/><circle cx="15" cy="11" r="1.6"/></svg>';

export function todayPage({ active, circuit, definition, outline, begin, back, team }) {
  let c, day, selection, rows = [], generation = 0, action = 0, cached;
  const status = msg => { $('dayStatus').textContent = msg; };
  const current = g => active() && g === generation && daily.day === day;
  function choose(lap) {
    selection = lap;
    $('dayChoice').textContent = lap ? 'Race ' + lap.handle + '’s ghost' : '';
    $('dayChoice').hidden = !lap;
    $('dayRace').textContent = lap ? 'Race solo' : 'Race now  ›';
    for (const [i, el] of [...$('dayRows').children].entries()) {
      el.classList.toggle('chosen', !!lap && rows[i] === lap);
      el.querySelector('[data-ghost]')?.setAttribute('aria-pressed', String(rows[i] === lap));
    }
  }
  function render(board) {
    const list = $('dayRows');
    list.replaceChildren();
    rows = board?.laps.slice(0,10) || [];
    if (!rows.length) list.textContent = board ? 'Set the first clean lap today.' : 'Leaderboard unavailable. Try Refresh or race solo.';
    rows.forEach((lap,i) => {
      const row = document.createElement('div');
      row.innerHTML = '<b>' + String(i+1).padStart(2,'0') + '</b><strong></strong><time></time>' +
        (lap.replay ? '<button><span>▶</span> <em>Watch</em></button><button data-ghost>' + icon + ' <em>Ghost</em></button>' : '<small>Time only</small>');
      row.querySelector('strong').textContent = lap.handle;
      row.querySelector('strong').title = lap.handle;
      row.querySelector('time').textContent = fmtLap(lap.time);
      for (const b of row.querySelectorAll('button')) {
        const ghost = b.hasAttribute('data-ghost');
        b.setAttribute('aria-label', (ghost ? 'Select ghost of ' : 'Watch lap by ') + lap.handle);
        b.onclick = () => {
          if (!ghost) return run(lap,true);
          ++action;
          choose(selection === lap ? null : lap);
          status(selection ? selection.handle + ' · Ghost starts at the timing line.' : 'Choose a ghost or race solo.');
        };
      }
      list.append(row);
    });
    choose(rows.find(l => l.replay && l.handle === selection?.handle && l.time === selection.time));
    const best = board?.me?.time || daily.best;
    status(best ? 'Your best  ·  ' + fmtLap(best) + (board?.me ? '  ·  P' + board.me.place + ' of ' + board.of : '') :
      'Your fastest clean lap counts. Top 10 laps can be replayed publicly.');
  }
  function guide(on) {
    $('dayRead').classList.toggle('expanded',on);
    $('dayGuide').setAttribute('aria-expanded',String(on));
    $('dayGuide').textContent = on ? 'Close −' : 'Guide +';
    if (on) $('dayStory').scrollIntoView({block:'nearest'});
    else $('dayRead').scrollTop = 0;
  }
  $('dayGuide').onclick = () => guide(!$('dayRead').classList.contains('expanded'));
  function open(keep = false) {
    const g = ++generation;
    ++action;
    if (!keep || day !== daily.day) { selection = null; cached = null; }
    day = daily.day;
    c = circuit();
    const info = () => {
      $('dayName').textContent = c.name;
      $('dayLocation').textContent = [c.city,c.country].filter(Boolean).join(', ');
      $('dayFacts').textContent = [c.lengthKm && c.lengthKm.toFixed(3) + ' km', c.turns && c.turns + ' turns', c.direction].filter(Boolean).join('   /   ');
      $('dayStory').textContent = (c.fullName || c.name) + (c.firstGrandPrix ? ' hosted its first Grand Prix in ' + c.firstGrandPrix + '.' : ' is an original Browser GP circuit.') +
        (c.elevationChangeM > 10 ? ' Elevation changes by ' + Math.round(c.elevationChangeM) + ' m over a lap.' : '');
      $('dayTip').textContent = tips[c.id];
      $('dayPath').setAttribute('d', c.def ? outline(c.def.pts,300,145,8) : '');
    };
    guide(false);
    $('dayClock').textContent = daily.clock();
    $('dayHero').style.setProperty('--art', 'url(/tracks/' + c.id + '.hero.webp)');
    info();
    definition(c).then(() => { if (current(g)) info(); }).catch(() => {});
    if (daily.board) render(daily.board);
    else { rows = []; choose(null); $('dayRows').textContent = 'Loading laps…'; status('You can race while the board loads.'); }
    const start = action;
    daily.load(true).then(board => { if (current(g) && start === action) render(board); });
  }
  async function run(lap, watch) {
    if (!active() || day !== daily.day) return;
    const g = generation, a = ++action;
    let tp;
    try {
      if (lap) {
        status('Loading ' + lap.handle + '’s lap…');
        if (cached?.lap.handle === lap.handle && cached.lap.time === lap.time) tp = cached.tp;
        else {
          const [r,def] = await Promise.all([account.recording(day,lap), definition(c)]);
          if (!current(g) || action !== a) return;
          if (!validLapData(r,lap.time) || r.shape !== shapeOf(def.pts)) throw Error();
          tp = dailyTape(r, { name:c.name, circuit:c.id, shape:r.shape, laps:1, cars:[{team:team(lap.team).id, name:lap.handle, me:true}] });
          cached = { lap,tp };
        }
      }
      if (current(g) && action === a) await begin(c,tp,watch,() => current(g) && action === a);
    } catch (error) {
      console.warn('Daily lap unavailable', error);
      if (current(g) && action === a) status(lap ? 'Lap unavailable. Refresh the list or race solo.' : 'Track unavailable. Try again.');
    }
  }
  $('dayBack').onclick = back;
  $('dayRace').onclick = () => run(null,false);
  $('dayChoice').onclick = () => run(selection,false);
  $('dayRefresh').onclick = () => open(true);
  setInterval(() => {
    if (!active()) return;
    if (day !== daily.day) open();
    else $('dayClock').textContent = daily.clock();
  },1000);
  return open;
}
