// One circuit's leaderboard as HTML, shared by the game's Leaderboards screen (main.js) and the page at /leaderboard
// (leaderboard.js), styled by board.css: the fastest three as cards, the rest as rows, the marked driver's row kept in
// view, and a line saying what that driver needs for the next place.
import { fmtLap } from './laps.js';

// the circuits the game's menus show, in their order: six real ones, then the made-up shapes (tools/circuits/made.mjs)
export const FEATURED = ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos', 'oval', 'trioval', 'paperclip', 'eight'];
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
export function boardHtml({ rows, extra, teams }) {
  if (!rows.length) return '<p class="none">The first clean lap here takes first place.</p>';
  const T = id => teams.find(t => t.id === id), first = rows[0].time, gap = l => '+' + (l.time - first).toFixed(3);
  const who = l => l.handle + (l.you ? ' <span>(you)</span>' : ''), cls = l => (l.mark ? ' me' : '') + (l.unsaved ? ' unsaved' : '');
  const card = (l, i) => {
    if (!l) return `<div class="card open"><i data-deco>${i + 1}</i><b>Open</b><small>Nobody holds ${placeName(i)} place yet</small></div>`;
    const t = T(l.team), tail = [i ? gap(l) : '', t ? t.name : l.team ? teamWord(l.team) : '', l.unsaved ? '' : ago(l.at)].filter(Boolean).join(', ');
    return `<div class="card${cls(l)}" style="--c:${t ? t.colour : '#8a8d99'}"><i data-deco>${i + 1}</i>${t ? `<img src="/teams/${t.id}.png" alt="">` : ''}<b>${who(l)}</b><p class="t">${fmtLap(l.time)}</p><small>${tail}</small></div>`;
  };
  const row = (l, place) => {
    const t = T(l.team);
    return `<tr class="${cls(l).trim()}"><td>${place}</td><td class="n"><u style="background:${t ? t.colour : '#8a8d99'}"></u>${who(l)}</td><td class="team">${t ? t.name : l.team ? teamWord(l.team) : ''}</td><td class="w">${l.unsaved ? '' : ago(l.at)}</td><td class="g">${gap(l)}</td><td class="t">${fmtLap(l.time)}</td></tr>`;
  };
  let table = rows.slice(3).map((l, i) => row(l, i + 4)).join('');
  if (extra) table += (extra.place > rows.length + 1 ? `<tr class="gapline"><td colspan="6">places ${rows.length + 1} to ${extra.place - 1}</td></tr>` : '') + row({ ...extra, mark: true }, extra.place);
  return `<div class="pod">${[0, 1, 2].map(i => card(rows[i], i)).join('')}</div>` + (table ? `<div class="rows"><table>${table}</table></div>` : '');
}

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
