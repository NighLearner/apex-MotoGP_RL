// "What should we build next?" on the results screen. Asked once per visitor, after a race they finished. "Not now"
// waits 5 more finished races and stops asking after the second one. A vote is answered with how everyone voted.
// ?poll in the address shows it every time (for checks), ?nopoll never.
import { POLL_ID, POLL, POLL_OTHER } from '../server/open.mjs';
import { myVid, device } from './stats.js';

const LABEL = { circuits: 'More circuits', career: 'Career / championship', setups: 'Car setups & upgrades', weather: 'Rain and night races', phone: 'Better phone controls' };
const KEY = 'apx.poll.' + POLL_ID, Q = new URLSearchParams(location.search);
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: asked again next time */ } };
const due = () => {
  if (Q.has('nopoll')) return false;
  if (Q.has('poll')) return true;
  const s = read(); if (s.pick != null || (s.skips || 0) >= 2) return false;
  return !s.skips || (s.races || 0) >= 5;
};
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function pollRaceDone() { const s = read(); if (s.pick == null) { s.races = (s.races || 0) + 1; save(s); } }

let card = null;
export function pollHide() { if (card) { card.remove(); card = null; } document.getElementById('s-results').classList.remove('polled'); }

// done: called when the card no longer wants the keyboard (after a vote or Not now), to put it back on the result's buttons
export function pollShow(done) {
  pollHide(); if (!due()) return;
  const screen = document.getElementById('s-results');
  card = document.createElement('div'); card.id = 'pollCard'; card.setAttribute('role', 'group'); card.setAttribute('aria-labelledby', 'pollQ');
  card.innerHTML = `<div class="k"><i></i>Quick question</div><h3 id="pollQ">What should we build next?</h3><p class="sub">One tap. We read every answer.</p>
<div class="g">${POLL.map((k, i) => `<button class="o" data-pick="${i}"><span>${LABEL[k]}</span></button>`).join('')}<button class="o other" data-pick="other"><span>Something else…</span></button></div>
<div class="t"><input id="pollText" maxlength="120" autocomplete="off" placeholder="Something else? Tell us in a few words" aria-label="Something else we should build"><button class="send">Send</button></div>
<p class="msg" role="status"></p><button class="x">Not now</button>`;
  screen.appendChild(card); screen.classList.add('polled');
  const msg = card.querySelector('.msg'), text = card.querySelector('#pollText'), mine = card;
  let sending = false;
  const send = async (pick, words) => {
    if (sending) return; sending = true; msg.textContent = '';
    try {
      const r = await fetch('/api/poll', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ vid: myVid(), pick, text: words || '', device }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'The vote could not be sent. Try again.');
      save({ ...read(), pick });
      if (card === mine) { results(d, pick); done(); }
    } catch (e) { if (card === mine) msg.textContent = e.message || 'The vote could not be sent. Try again.'; }
    sending = false;
  };
  card.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('x')) { const s = read(); save({ ...s, skips: (s.skips || 0) + 1, races: 0 }); pollHide(); done(); return; }
    if (b.classList.contains('send')) { const w = text.value.trim(); if (!w) { msg.textContent = 'Write a few words first.'; text.focus(); return; } send(POLL_OTHER, w); return; }
    if (b.dataset.pick === 'other') { card.classList.add('typing'); text.focus(); return; }
    if (b.dataset.pick != null) send(+b.dataset.pick);
  });
  text.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); card.querySelector('.send').click(); } });
}

function results(d, pick) {
  const total = Math.max(1, d.total || 0), rows = POLL.map((k, i) => [LABEL[k], i]);
  if (pick === POLL_OTHER || (d.n && d.n[POLL_OTHER])) rows.push(['Something else', POLL_OTHER]);
  card.classList.add('voted');
  card.innerHTML = `<div class="k"><i></i>Your vote is in</div><h3 id="pollQ">What should we build next?</h3><p class="sub">How ${(d.total || 1).toLocaleString('en')} player${d.total === 1 ? '' : 's'} voted so far</p>
<div class="bars">${rows.map(([t, i]) => { const p = Math.round(100 * ((d.n && d.n[i]) || 0) / total); return `<div class="o${i === pick ? ' me' : ''}"><s style="width:${p}%"></s><span>${esc(t)}</span><em>${p}%</em></div>`; }).join('')}</div>
<p class="ok">Thanks. We read every answer, and the top pick goes on the roadmap first.</p>`;
}
