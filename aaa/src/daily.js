import { keep } from './phys.js';
// Today's track in the browser: which circuit it is, the day's board as last fetched, this browser's best lap of the
// day, and the card that shows them (on the game's main menu, and on the screen a phone gets). The rules are the
// server's own (server/daily.mjs), so the circuit is known at once, with no call, and the server only keeps the laps.
import { account } from './account.js';
import { fmtLap } from './laps.js';
import { dayNow, trackOf, endsAt, TAPE_TOP } from '../server/daily.mjs';

const SLOT = keep('apex.daily'); // { day, t, team }: this browser's best clean lap on that day's track
const read = () => { try { return JSON.parse(localStorage.getItem(SLOT)) || {}; } catch { return {}; } };
const write = v => { try { localStorage.setItem(SLOT, JSON.stringify(v)); } catch { /* private window: the lap lasts until the tab closes */ held = v; } };
let pending = null;
let info = null, skew = 0, at = 0, waiting = null, held = null;
const p2 = n => String(n).padStart(2, '0');
// ?day=20792 in the address shows another day's track (for trying a circuit before its day comes). The server still goes
// by the real day, so such a visit sees no board and its laps are not kept.
const FAKE = typeof location === 'undefined' ? 0 : Math.floor(+new URLSearchParams(location.search).get('day')) || 0;

export const daily = {
  // by this browser's clock, set right by the server's once a board has been fetched
  get day() { return FAKE || dayNow(Date.now() + skew); },
  get circuit() { return trackOf(this.day); },
  get left() { return Math.max(0, endsAt(this.day) - (Date.now() + skew)); }, // ms until the next track
  clock() { const s = Math.floor(this.left / 1000); return p2(Math.floor(s / 3600)) + ':' + p2(Math.floor(s / 60) % 60) + ':' + p2(s % 60); },
  // today's board as last fetched: { day, circuit, laps, of, me, ahead }; null until then, and once the day has turned
  get board() { return info && info.day === this.day ? info : null; },
  // fetch today's board, at most every 20 s unless forced; resolves to it, or to null when the server cannot be reached
  load(force) {
    if (!force && this.board && Date.now() - at < 20000) return Promise.resolve(info);
    return waiting || (waiting = account.daily().then(r => { skew = r.now - Date.now(); at = Date.now(); info = r; return this.board; }).catch(() => this.board).finally(() => { waiting = null; }));
  },
  // this browser's best clean lap on today's track (0 = none): kept here so that a player with no name yet can still
  // put one on it later
  get best() { const m = held || read(); return m.day === this.day ? m.t : 0; },
  // A clean lap was just set on `circuit`. When that is today's track and the lap is this browser's best of the day it
  // is kept and sent; resolves to { place, of } once the server has it, else to null.
  async lap(circuit, team, time, tape) {
    if (circuit !== this.circuit || (this.best && time >= this.best)) return null;
    pending = tape && { tape, day:this.day, time:Math.round(time * 1000) / 1000 };
    write({ day: this.day, t: Math.round(time * 1000) / 1000, team });
    return this.send();
  },
  // send this browser's best of the day (again): after a lap, and after the player puts a name on their laps
  async send() {
    const m = held || read(), rec = pending, player = account.me;
    if (m.day !== this.day || !m.t) return null;
    const r = await account.dailyLap(this.circuit, m.team || '', m.t);
    if (r) at = 0;
    if (rec && player === account.me && r?.place <= TAPE_TOP && r.best === rec.time && r.day === rec.day && m.t === rec.time) {
      const { tape } = rec;
      account.saveRecording(rec.day, rec.time, tape.head.shape, tape.cols[0].map(c => Array.from(c.subarray(0,tape.n))))
        .then(() => { at = 0; if (pending === rec) pending = null; }).catch(() => {}); // keep the time even if upload fails
    }
    return r;
  }
};

// The card's inside. c = the circuit's entry (name, country, lengthKm), path = its outline for a 150 x 96 picture ('' until
// known), board = daily.board or null, o = { go: the button's words (none on a phone), note: a line under the board }.
// A handle is letters, digits and underscores only, so it goes into the markup as it is.
export function dailyCard(c, path, board, o = {}) {
  const me = account.me, mine = daily.best, own = l => !!me && l.handle.toLowerCase() === me.handle.toLowerCase();
  const rows = board ? board.laps.slice(0, 3).map((l, i) => [i + 1, l.handle + (own(l) ? ' (you)' : ''), l.time, own(l)]) : [];
  if (board && board.me && board.me.place > 3) rows.push([board.me.place, 'You', board.me.time, true]);
  else if (mine && !(board && board.me)) rows.push(['', me ? 'You' : 'You (not saved yet)', mine, true]);
  const of = board ? board.of : 0, count = !board ? '' : of ? `${of} ${of === 1 ? 'driver has' : 'drivers have'} set a lap today.` : 'Nobody has set a lap today yet.';
  return `<span class="dTop"><i>Today's track</i><em>New track in <b class="dClock">${daily.clock()}</b></em></span>`
    + `<span class="dName"><span><b style="--n:${(c.name || c.id).length}">${c.name || c.id}</b><em>${[c.country, c.lengthKm && c.lengthKm.toFixed(2) + ' km'].filter(Boolean).join(', ')}</em></span><svg viewBox="0 0 150 96" aria-hidden="true"><path d="${path || ''}"/></svg></span>`
    + (rows.length ? `<span class="dRows">${rows.map(([n, who, t, mark]) => `<span class="${mark ? 'me' : ''}"><i>${n}</i><u>${who}</u><b>${fmtLap(t)}</b></span>`).join('')}</span>` : '')
    + (o.joined ? `<span class="dJoin"><b>+${o.joined}</b> new ${o.joined === 1 ? 'driver' : 'drivers'} joined today</span>` : '')
    + (o.go ? `<span class="dGo">${o.go}</span>` : '')
    + `<small class="dNote">${[count, o.note].filter(Boolean).join(' ')}</small>`;
}
