// The page at /leaderboard: every circuit's board without loading the game, on a computer or a phone.
//   /leaderboard?c=monza            that circuit's board
//   /leaderboard?c=monza&d=name     with that driver's row marked (the link the game's Copy link gives)
//   /leaderboard?c=today            today's track (server/daily.mjs): the laps set today, with the time left on it
//   /leaderboard?c=week             this week's points from the daily tracks
// A visitor who has a name in this browser sees their own row marked when the link names nobody.
import { FEATURED, outline, trackPic, placeName, boardHtml, boardSub, nextLine } from './boardview.js';
import { account } from './account.js';
import { busy, boardsOff } from './busy.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
const own = account.me ? account.me.handle : '', named = /^[A-Za-z0-9_]{3,16}$/.test(Q.get('d') || '') ? Q.get('d') : '', mark = (named || own).toLowerCase();
let circuits = [], every = [], teams = [], now = null, ends = 0; // ends: when today's track gives way, by this browser's clock
const SPECIAL = [{ id: 'today', name: 'Today\'s track', country: 'One circuit for everyone, new every day' }, { id: 'week', name: 'This week', country: 'Points from the daily tracks' }];
const p2 = n => String(n).padStart(2, '0'), clock = () => { const s = Math.max(0, Math.floor((ends - Date.now()) / 1000)); return p2(Math.floor(s / 3600)) + ':' + p2(Math.floor(s / 60) % 60) + ':' + p2(s % 60); };
setInterval(() => { const k = $('clock'); if (k) k.textContent = clock(); }, 1000);

async function open(c, push) {
  now = c; const nav = $('circuits');
  for (const a of nav.children) { if (a.dataset.c === c.id) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'center' }); } else a.removeAttribute('aria-current'); }
  $('title').textContent = c.fullName || c.name; $('sub').textContent = 'Loading the leaderboard'; $('foot').innerHTML = '';
  document.title = `${c.name} leaderboard: Browser GP`; $('play').href = $('play2').href = c.id === 'today' || c.id === 'week' ? '/' : '/?circuit=' + c.id;
  if (push) history.replaceState(null, '', '?c=' + c.id + (named ? '&d=' + named : ''));
  const is = l => !!mark && l.handle.toLowerCase() === mark, you = l => !!own && l.handle.toLowerCase() === own.toLowerCase();
  if (c.id === 'week') return openWeek(c, is, you);
  let data; try { data = await get(c.id === 'today' ? '/api/daily' + (mark ? '?handle=' + mark : '') : '/api/board?circuit=' + c.id + (mark ? '&handle=' + mark : '')); } catch { data = null; }
  if (now !== c) return;
  if (!data) { $('sub').textContent = busy() ? boardsOff() : 'The leaderboard cannot be reached right now. Try again in a minute.'; $('board').innerHTML = ''; return; }
  if (c.id === 'today') { // the day's own board: the same cards and rows, under the circuit's name and the time left on it
    const t = every.find(x => x.id === data.circuit) || { name: data.circuit }; ends = Date.now() + (data.ends - data.now);
    $('title').textContent = 'Today\'s track: ' + t.name; document.title = `Today's track, ${t.name}: Browser GP`;
    $('sub').innerHTML = (data.of ? `Fastest clean laps set today, one per driver. ${data.of} ${data.of === 1 ? 'driver' : 'drivers'} so far.` : 'Nobody has set a lap today yet.') + ` The ten fastest score points for the week. New track in <b id="clock">${clock()}</b>.`;
  }
  const rows = data.laps.map(l => ({ ...l, mark: is(l), you: you(l) })), at = rows.findIndex(l => l.mark), extra = at < 0 && data.me ? { ...data.me, you: you(data.me) } : null;
  if (c.id !== 'today') $('sub').textContent = boardSub(data.of);
  $('board').innerHTML = data.of || c.id !== 'today' ? boardHtml({ rows, extra, teams }) : '<p class="none">The first clean lap on today\'s track takes first place.</p>';
  const who = l => l.you ? 'You are' : l.handle + ' is';
  $('foot').innerHTML = at >= 0 ? `${who(rows[at])} ${placeName(at)} of ${data.of}. ` + nextLine(at + 1, rows[at].time, rows[at - 1])
    : extra ? `${who(extra)} ${placeName(extra.place - 1)} of ${data.of}. ` + nextLine(extra.place, extra.time, data.ahead) : '';
}

// this week's points: 25 for a day's fastest lap down to 1 for the tenth, Monday to today, today as it stands
async function openWeek(c, is, you) {
  let data; try { data = await get('/api/standings' + (mark ? '?handle=' + mark : '')); } catch { data = null; }
  if (now !== c) return;
  if (!data) { $('sub').textContent = 'The standings cannot be reached right now. Try again in a minute.'; $('board').innerHTML = ''; return; }
  const day = d => new Date(d * 864e5).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
  $('title').textContent = 'This week\'s standings'; document.title = 'This week\'s standings: Browser GP';
  $('sub').textContent = `Points from the daily tracks since ${day(data.from)}: 25 for a day's fastest lap, then 18, 15, 12, 10, 8, 6, 4, 2 and 1. Today counts as it stands.`;
  const row = (r, place) => `<tr class="${is(r) ? 'me' : ''}"><td>${place}</td><td class="n">${r.handle}${you(r) ? ' <span>(you)</span>' : ''}</td><td class="team">${r.wins ? r.wins + (r.wins === 1 ? ' day won' : ' days won') : ''}</td><td class="w">${r.days} ${r.days === 1 ? 'day' : 'days'} in the points</td><td class="t">${r.points} pts</td></tr>`;
  const shown = data.rows.some(is), extra = !shown && data.me ? row(data.me, data.me.place) : '';
  $('board').innerHTML = data.rows.length ? `<div class="rows"><table>${data.rows.map((r, i) => row(r, i + 1)).join('')}${extra}</table></div>` : '<p class="none">No points yet this week. Today\'s ten fastest laps score the first.</p>';
  const mine = data.rows.find(is) || data.me; $('foot').innerHTML = mine ? `${you(mine) ? 'You have' : mine.handle + ' has'} <b>${mine.points} points</b> this week.` : '';
}

async function start() {
  let list = []; try { const r = await get('/circuits/index.json'); list = r.circuits || r; } catch { /* the board still shows, under the circuit's id */ }
  every = list;
  try { teams = await get('/teams.json'); } catch { teams = []; }
  const want = (Q.get('c') || '').toLowerCase(), ids = FEATURED.includes(want) || !list.some(c => c.id === want) ? FEATURED : [...FEATURED, want];
  circuits = [...SPECIAL, ...ids.map(id => list.find(c => c.id === id) || { id, name: id[0].toUpperCase() + id.slice(1) })];
  const nav = $('circuits');
  for (const c of circuits) {
    const a = document.createElement('a'); a.href = '?c=' + c.id; a.dataset.c = c.id;
    a.innerHTML = `<svg viewBox="0 0 46 30" aria-hidden="true"><path/></svg><div><b>${c.name}</b><span>${c.country || ''}</span></div><em></em>`;
    a.onclick = e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(c, true); };
    nav.append(a);
    if (c.id === 'week') a.querySelector('path').setAttribute('d', 'M9 24V14h7v10zM19.5 24V6h7v18zM30 24V10h7v14z'); // three steps of a podium
    else if (c.id === 'today') get('/api/daily').then(d => trackPic(a.querySelector('svg'), d.circuit)).catch(() => { /* the outline stays */ });
    else trackPic(a.querySelector('svg'), c.id);
    if (c.id !== 'week') (c.id === 'today' ? get('/api/daily').then(d => get('/circuits/' + d.circuit + '.json')) : get('/circuits/' + (c.file || c.id + '.json'))).then(d => a.querySelector('path').setAttribute('d', outline(d.pts, 46, 30, 3))).catch(() => { /* the row keeps its name without an outline */ });
  }
  get('/api/boards').then(r => { for (const a of nav.children) { if (a.dataset.c === 'today' || a.dataset.c === 'week') continue; const n = (r.boards[a.dataset.c] || {}).of || 0; a.querySelector('em').textContent = n ? n + (n === 1 ? ' driver' : ' drivers') : ''; } }).catch(() => { /* no counts */ });
  open(circuits.find(c => c.id === want) || circuits[0], false);
}
start();
