// The page at /leaderboard: every circuit's board without loading the game, on a computer or a phone.
//   /leaderboard?c=monza            that circuit's board
//   /leaderboard?c=monza&d=name     with that driver's row marked (the link the game's Copy link gives)
// A visitor who has a name in this browser sees their own row marked when the link names nobody.
import { FEATURED, outline, placeName, boardHtml, boardSub, nextLine } from './boardview.js';
import { account } from './account.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
const own = account.me ? account.me.handle : '', named = /^[A-Za-z0-9_]{3,16}$/.test(Q.get('d') || '') ? Q.get('d') : '', mark = (named || own).toLowerCase();
let circuits = [], teams = [], now = null;

async function open(c, push) {
  now = c; const nav = $('circuits');
  for (const a of nav.children) { if (a.dataset.c === c.id) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'center' }); } else a.removeAttribute('aria-current'); }
  $('title').textContent = c.fullName || c.name; $('sub').textContent = 'Loading the leaderboard'; $('foot').innerHTML = '';
  document.title = `${c.name} leaderboard: Browser GP`; $('play').href = $('play2').href = '/?circuit=' + c.id;
  if (push) history.replaceState(null, '', '?c=' + c.id + (named ? '&d=' + named : ''));
  let data; try { data = await get('/api/board?circuit=' + c.id + (mark ? '&handle=' + mark : '')); } catch { data = null; }
  if (now !== c) return;
  if (!data) { $('sub').textContent = 'The leaderboard cannot be reached right now. Try again in a minute.'; $('board').innerHTML = ''; return; }
  const is = l => !!mark && l.handle.toLowerCase() === mark, you = l => !!own && l.handle.toLowerCase() === own.toLowerCase();
  const rows = data.laps.map(l => ({ ...l, mark: is(l), you: you(l) })), at = rows.findIndex(l => l.mark), extra = at < 0 && data.me ? { ...data.me, you: you(data.me) } : null;
  $('sub').textContent = boardSub(data.of); $('board').innerHTML = boardHtml({ rows, extra, teams });
  const who = l => l.you ? 'You are' : l.handle + ' is';
  $('foot').innerHTML = at >= 0 ? `${who(rows[at])} ${placeName(at)} of ${data.of}. ` + nextLine(at + 1, rows[at].time, rows[at - 1])
    : extra ? `${who(extra)} ${placeName(extra.place - 1)} of ${data.of}. ` + nextLine(extra.place, extra.time, data.ahead) : '';
}

async function start() {
  let list = []; try { const r = await get('/circuits/index.json'); list = r.circuits || r; } catch { /* the board still shows, under the circuit's id */ }
  try { teams = await get('/teams.json'); } catch { teams = []; }
  const want = (Q.get('c') || '').toLowerCase(), ids = FEATURED.includes(want) || !list.some(c => c.id === want) ? FEATURED : [...FEATURED, want];
  circuits = ids.map(id => list.find(c => c.id === id) || { id, name: id[0].toUpperCase() + id.slice(1) });
  const nav = $('circuits');
  for (const c of circuits) {
    const a = document.createElement('a'); a.href = '?c=' + c.id; a.dataset.c = c.id;
    a.innerHTML = `<svg viewBox="0 0 46 30" aria-hidden="true"><path/></svg><div><b>${c.name}</b><span>${c.country || ''}</span></div><em></em>`;
    a.onclick = e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(c, true); };
    nav.append(a);
    get('/circuits/' + (c.file || c.id + '.json')).then(d => a.querySelector('path').setAttribute('d', outline(d.pts, 46, 30, 3))).catch(() => { /* the row keeps its name without an outline */ });
  }
  get('/api/boards').then(r => { for (const a of nav.children) { const n = (r.boards[a.dataset.c] || {}).of || 0; a.querySelector('em').textContent = n ? n + (n === 1 ? ' driver' : ' drivers') : ''; } }).catch(() => { /* no counts */ });
  open(circuits.find(c => c.id === want) || circuits[0], false);
}
start();
