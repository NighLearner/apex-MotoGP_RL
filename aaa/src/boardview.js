// One circuit's leaderboard as HTML, shared by the game's Leaderboards screen (main.js) and the page at /leaderboard
// (leaderboard.js), styled by board.css: the fastest three as cards, the rest as rows, the marked driver's row kept in
// view, and a line saying what that driver needs for the next place.
import { fmtLap } from './laps.js';

// the circuits the game's menus show, in their order: six real ones, then the made-up shapes (tools/circuits/made.mjs)
export const FEATURED = ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos', 'oval', 'trioval', 'paperclip', 'eight'];
// The circuit strip's tabs: one group of circuits shown at a time, so every card is whole. A circuit missing from these
// lists goes to Speedways if it is made up (no country), else to Europe & Americas.
export const GROUPS = [
  { name: 'Famous', ids: ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos', 'cota', 'zandvoort', 'imola', 'redbullring'] },
  { name: 'Europe & Americas', ids: ['hungaroring', 'catalunya', 'montreal', 'mexico', 'baku', 'miami', 'madrid'] },
  { name: 'Asia & Middle East', ids: ['bahrain', 'yasmarina', 'shanghai', 'jeddah', 'lusail', 'sepang'] },
  { name: 'Speedways', ids: ['oval', 'trioval', 'paperclip', 'eight', 'harbor'] },
];
export function groupOf(c) {
  const i = GROUPS.findIndex(g => g.ids.includes(c.id));
  return i >= 0 ? i : !c.countryCode || c.countryCode === 'ZZ' ? 3 : 1;
}
// a circuit's outline from its own points alone (no track built): a closed smooth line, for small pictures of it
// The circuit's 3D map as a still picture (public/tracks/<id>.webp, or .wide.webp for the circuit strip; made by
// tools/tracks/stills.mjs), put just before the outline svg it stands in for. A circuit with no picture keeps the outline.
export function trackPic(svg, id, wide) {
  let im = svg.previousElementSibling;
  if (!(im && im.classList.contains('tPic'))) { im = new Image(); im.className = 'tPic'; im.alt = ''; im.decoding = 'async'; if (svg.hasAttribute('data-deco')) im.dataset.deco = ''; svg.before(im); }
  if (im.dataset.c === id) return; im.dataset.c = id; im.hidden = false;
  im.onerror = () => { im.hidden = true; }; im.src = `/tracks/${id}${wide ? '.wide' : ''}.webp`;
}
export function outline(pts, w, h, pad) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const k = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (z1 - z0)), ox = (w - (x1 - x0) * k) / 2 - x0 * k, oz = (h - (z1 - z0) * k) / 2 - z0 * k;
  const q = pts.map(p => [p[0] * k + ox, p[1] * k + oz]), n = q.length, f = v => v.toFixed(1); let d = 'M' + f(q[0][0]) + ' ' + f(q[0][1]);
  for (let i = 0; i < n; i++) { const a = q[(i + n - 1) % n], b = q[i], c = q[(i + 1) % n], e = q[(i + 2) % n]; d += 'C' + f(b[0] + (c[0] - a[0]) / 6) + ' ' + f(b[1] + (c[1] - a[1]) / 6) + ' ' + f(c[0] - (e[0] - b[0]) / 6) + ' ' + f(c[1] - (e[1] - b[1]) / 6) + ' ' + f(c[0]) + ' ' + f(c[1]); }
  return d + 'Z';
}

export const placeName = n => ['1st', '2nd', '3rd'][n] || (n + 1) + 'th';
const teamWord = id => id.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ').replace('Mclaren', 'McLaren');
// how long ago a lap was set, by the calendar of whoever is looking
export const ago = at => {
  const t = new Date(at); if (isNaN(t)) return '';
  const day = d => Math.floor((d - d.getTimezoneOffset() * 6e4) / 864e5), d = day(new Date()) - day(t);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? d + ' days ago' : Math.floor(d / 30) + ' months ago';
};
// the line under a circuit's name
export const boardSub = of => of ? `Fastest clean laps, one per driver. ${of} ${of === 1 ? 'driver' : 'drivers'} on this board.` : 'Fastest clean laps, one per driver. Nobody has set one here yet.';

// rows: [{ handle, team, time, at, mark, unsaved, you }] quickest first, as they stand (place = index + 1)
// extra: the marked driver's row when it stands below the rows shown: { place, handle, team, time, at, you }
// teams: teams.json (id, name, colour). Returns the cards and the table.
// One timing table, as a racing timing sheet: place, team colour and logo, the driver (a button that opens their profile
// where the page can: click = true), how they drove it (input, driving level, drive), when, the lap, its three sectors and the
// gap. The fastest lap and the fastest of each sector are shown in purple. Laps sent before the game kept these details show dashes.
const LEVEL = { beginner: 'Beginner', standard: 'Intermediate', pro: 'Pro', simulation: 'Simulation', custom: 'Custom' }, INPUT = { keys: 'Keyboard', pad: 'Controller', touch: 'Touch' };
import { validSetup, encodeSetup, preset } from './setups.js';
function setupCell(v) {
  return '<td class="lapSetup">'+(validSetup(v) ? `<button data-lap-setup="${encodeSetup(v)}" aria-expanded="false">${preset(v)}</button>` : '–')+'</td>';
}
export function boardHtml({ rows, extra, teams, click = false, setups = false }) {
  if (!rows.length) return '<p class="none">The first clean lap here takes first place.</p>';
  const T = id => teams.find(t => t.id === id), first = rows[0].time, all = extra ? [...rows, extra] : rows;
  const fast = [0, 1, 2].map(k => Math.min(...all.map(l => l.info && l.info.s ? l.info.s[k] : Infinity)));
  const row = (l, place) => {
    const t = T(l.team), i = l.info || {}, s = i.s, cls = [l.mark ? 'me' : '', l.unsaved ? 'unsaved' : '', place <= 3 ? 'p' + place : ''].filter(Boolean).join(' ');
    const name = esc(l.handle) + (l.you && !l.unsaved ? ' <span>(you)</span>' : ''), who = click && !l.unsaved && l.handle ? `<button class="who" data-h="${esc(l.handle)}">${name}</button>` : `<b class="who">${name}</b>`;
    const tags = [t ? `<em style="--c:${t.colour}">${esc(t.short || t.name)}</em>` : l.team ? `<em>${esc(teamWord(l.team))}</em>` : '', i.lvl ? `<em class="lv ${i.lvl}">${LEVEL[i.lvl]}</em>` : '', i.drv === 'awd' ? '<em class="awd">AWD</em>' : '', l.unsaved ? '' : `<small>${ago(l.at)}</small>`].join('');
    const sec = k => `<td class="s${s && Math.abs(s[k] - fast[k]) < 0.0005 ? ' fl' : ''}">${s ? s[k].toFixed(3) : '–'}</td>`;
    return `<tr class="${cls}" style="--c:${t ? t.colour : '#8a8d99'}"><td class="pos"><i>P${place}</i></td><td class="n"><div class="l1">${t ? `<img src="/teams/${t.id}.png" alt="">` : '<img alt="">'}${who}${i.ctl ? `<u class="in ${i.ctl}" title="${INPUT[i.ctl]}"></u>` : ''}</div><div class="l2">${tags}</div></td>`
      + `<td class="t${place === 1 ? ' fl' : ''}">${fmtLap(l.time)}</td>${sec(0)}${sec(1)}${sec(2)}<td class="g">${place === 1 ? 'Leader' : '+' + (l.time - first).toFixed(3)}</td>${setups ? setupCell(i.setup) : ""}</tr>`;
  };
  let body = rows.map((l, k) => row(l, k + 1)).join('');
  if (extra) body += (extra.place > rows.length + 1 ? `<tr class="gapline"><td colspan="${setups?8:7}">places ${rows.length + 1} to ${extra.place - 1}</td></tr>` : '') + row({ ...extra, mark: true }, extra.place);
  return `<div class="rows"><table><thead><tr><th>Pos</th><th>Driver</th><th class="t">Lap</th><th class="s">S1</th><th class="s">S2</th><th class="s">S3</th><th class="g">Gap</th>${setups?'<th class="lapSetup">Setup</th>':''}</tr></thead><tbody>${body}</tbody></table></div>`;
}
const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// What the marked driver needs for the next place: place is theirs (1 = first), time their lap, ahead the lap one place better.
export function nextLine(place, time, ahead) {
  if (place === 1) return '<b>Fastest lap</b> on this board';
  if (!ahead) return '';
  const d = time - ahead.time;
  return d < 0.0005 ? `Same time as the lap in <b>${placeName(place - 2)}</b> place` : `<b>${d.toFixed(3)} s</b> to take ${placeName(place - 2)} place`;
}

// Text that does not fit its box is drawn smaller until it does (down to min px), instead of being cut short with "…".
export function fitText(scope, sel, min = 9) {
  for (const el of scope.querySelectorAll(sel)) {
    el.style.fontSize = ''; if (!el.clientWidth || el.scrollWidth <= el.clientWidth + 1) continue;
    let f = parseFloat(getComputedStyle(el).fontSize); while (el.scrollWidth > el.clientWidth + 1 && f > min) { f -= 0.5; el.style.fontSize = f + 'px'; }
  }
}
