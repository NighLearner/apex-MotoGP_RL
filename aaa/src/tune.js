// The tuning panel, on the test copy only (&tune=CODE): sliders for the car's numbers (the game's own car: TORCS_KNOBS in
// torcsTune.js; ?phys=libre: KNOBS in libreCar.js) and a chat with Claude (worker/tune.js). Each message carries the numbers as they are
// and the last 30 s of driving, so the answer can be about what the car did. Numbers in Claude's answers come with an
// Apply button. Loaded only with that link, so it adds nothing to anyone else's download.
import { wrapPi } from './track.js';
import { engineSetup } from './monzaEngine.js';
import { defaultSetup } from './setupMenu.js';

const HZ = 10, KEEP = 30 * HZ, COLS = ['t', 's', 'kmh', 'thr', 'brk', 'steer', 'slipF', 'slipR', 'yaw', 'off', 'hit', 'gear'];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const r2 = v => Math.round(v * 100) / 100;

export function openTune({ code, tc: getTc, T: getT, driving, where }) {
  // v2 (16 Dec 2026): every link starts again from the default car; sliders saved before that are left behind
  const keep = 'apex.libre.tune.v2.' + code;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(keep) || '{}') || {}; } catch { saved = {}; }
  let car = null, after = 0, open = true, unread = 0, sending = false, t0 = performance.now();
  const rows = [], msgs = [];

  const css = document.createElement('style');
  css.textContent = `
#tunePanel{position:fixed;right:10px;top:172px;bottom:10px;width:330px;z-index:60;display:flex;flex-direction:column;background:rgba(12,13,20,.92);color:#eceae4;
  font:13px/1.35 system-ui,sans-serif;border:1px solid #2c2e3a;border-radius:8px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,.4)}
#tunePanel.shut{bottom:auto;width:auto}
#tunePanel header{display:flex;align-items:center;gap:8px;padding:8px 10px;background:#1a1c27;font-weight:700}
#tunePanel header span{flex:1}#tunePanel header i{font-style:normal;background:#e8112d;color:#fff;border-radius:9px;padding:0 6px;font-size:11px}
#tunePanel button{font:inherit;color:#111;background:#ffd400;border:0;border-radius:4px;padding:4px 9px;cursor:pointer;font-weight:600}
#tunePanel button.plain{background:#2c2e3a;color:#eceae4}
#tunePanel.shut .body{display:none}
#tunePanel .body{display:flex;flex-direction:column;min-height:0;flex:1}
#tuneKnobs{overflow:auto;padding:6px 10px;border-bottom:1px solid #2c2e3a;max-height:46%}
#tuneKnobs label{display:block;margin:5px 0 0}#tuneKnobs label b{font-weight:500}
#tuneKnobs label em{float:right;font-style:normal;color:#ffd400}#tuneKnobs label em.stock{color:#8b8d99}
#tuneKnobs label small{color:#8b8d99;margin-left:4px}#tuneKnobs label i{display:block;font-style:normal;font-size:11px;line-height:1.35;color:#8b8d99;margin:1px 0 4px}
#tuneKnobs input{width:100%;margin:2px 0 0;accent-color:#ffd400}
#tuneKnobs .row{display:flex;gap:6px;align-items:center;margin:8px 0 4px}#tuneKnobs .row p{flex:1;margin:0;color:#ffb14a;font-size:12px}
#tuneChat{flex:1;overflow:auto;padding:8px 10px;display:flex;flex-direction:column;gap:6px}
#tuneChat .m{padding:6px 8px;border-radius:6px;background:#1f2130;white-space:pre-wrap;word-wrap:break-word}
#tuneChat .m.me{background:#2a3b2f;align-self:flex-end;max-width:90%}
#tuneChat .m b{display:block;font-size:11px;color:#8b8d99;font-weight:600}
#tuneChat .m button{margin-top:6px;display:block}
#tuneChat .note{color:#8b8d99;font-size:12px}
#tuneSend{display:flex;gap:6px;padding:8px 10px;border-top:1px solid #2c2e3a}
#tuneSend input{flex:1;min-width:0;font:inherit;background:#1f2130;color:#eceae4;border:1px solid #3a3c4a;border-radius:4px;padding:5px 7px}`;
  document.head.append(css);
  const el = document.createElement('div'); el.id = 'tunePanel';
  el.innerHTML = `<header><span>Tuning with Claude</span><i hidden></i><button class="plain" id="tuneShut">Hide</button></header>
<div class="body"><div id="tuneKnobs"></div><div id="tuneChat"><p class="note">Drive, move the sliders, and tell Claude what the car does: "it snaps on the way out of the Ascari chicane", "brakes lock too easily". Each message sends your numbers and your last 30 seconds of driving. Claude usually answers within a few minutes.</p></div>
<form id="tuneSend"><input id="tuneText" maxlength="600" placeholder="Tell Claude how the car feels" autocomplete="off"><button>Send</button></form></div>`;
  document.body.append(el);
  const $ = id => el.querySelector('#' + id), knobsEl = $('tuneKnobs'), chatEl = $('tuneChat');

  $('tuneShut').onclick = () => { open = !open; el.classList.toggle('shut', !open); $('tuneShut').textContent = open ? 'Hide' : 'Show'; if (open) { unread = 0; badge(); } };
  const badge = () => { const b = el.querySelector('header i'); b.hidden = !unread; b.textContent = unread; };

  let numT = 0, sentNums = '';
  function save() { localStorage.setItem(keep, JSON.stringify(saved)); clearTimeout(numT); numT = setTimeout(sendNumbers, 2000); }
  // every set of numbers driven with is kept on Claude's side, not only those sent with a message
  async function sendNumbers() {
    const v = car && car.tune && car.tune.values; if (!v) return; const text = JSON.stringify(v); if (text === sentNums) return;
    try { const r = await fetch(`/api/tune?code=${code}&kind=numbers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ numbers: v }) }); if (r.ok) sentNums = text; else if (r.status === 429) { clearTimeout(numT); numT = setTimeout(sendNumbers, 2000); } } catch { /* sent with the next change */ }
  }
  function drawKnobs() {
    const t = car && car.tune; if (!t || !t.stock) { knobsEl.innerHTML = '<p class="note">The sliders appear once the car is on the track.</p>'; return; }
    const v = t.values;
    knobsEl.innerHTML = t.knobs.map(k => `<label><b>${esc(k.label)}</b>${k.when === 'reset' ? '<small>after a reset (R)</small>' : ''}<em class="${v[k.key] === t.stock[k.key] ? 'stock' : ''}">${v[k.key]}${esc(k.unit)}${v[k.key] === t.stock[k.key] ? ' stock' : ''}</em>
<input type="range" data-k="${k.key}" min="${k.min}" max="${k.max}" step="${k.step}" value="${v[k.key]}">${k.help ? `<i>${esc(k.help)}</i>` : ''}</label>`).join('')
      + `<div class="row"><p>${t.pending ? 'Engine power changes when you press R.' : ''}</p><button class="plain" id="tuneStock">All back to the default car</button></div>`;
    knobsEl.querySelector('#tuneStock').onclick = () => { saved = {}; save(); t.reset(); if (car.libre) t.set(engineSetup(defaultSetup)); drawKnobs(); };
  }
  knobsEl.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.k; if (!k || !car) return;
    const took = car.tune.set({ [k]: +e.target.value }); Object.assign(saved, took); save();
    const em = e.target.parentElement.querySelector('em'), K = car.tune.knobs.find(x => x.key === k), st = car.tune.stock[k] === took[k];
    em.textContent = took[k] + K.unit + (st ? ' stock' : ''); em.className = st ? 'stock' : '';
    const p = knobsEl.querySelector('.row p'); if (p) p.textContent = car.tune.pending ? 'Engine power changes when you press R.' : '';
  });
  // a slider keeps the keyboard after a drag, and the arrow keys would then move it, not the car
  knobsEl.addEventListener('change', e => e.target.blur());
  knobsEl.addEventListener('pointerup', e => { if (e.target.tagName === 'INPUT') setTimeout(() => e.target.blur(), 0); });

  function drawChat() {
    chatEl.querySelectorAll('.m').forEach(n => n.remove());
    for (const m of msgs) {
      const d = document.createElement('div'); d.className = 'm' + (m.who === 'friend' ? ' me' : '');
      d.innerHTML = `<b>${m.who === 'friend' ? 'You' : 'Claude'}</b>${esc(m.text)}`;
      const nums = m.data && m.data.numbers;
      if (nums && car && car.tune) {
        const list = Object.entries(nums).filter(([k]) => car.tune.knobs.some(x => x.key === k));
        if (list.length) {
          const b = document.createElement('button'); b.textContent = 'Apply: ' + list.map(([k, v]) => `${car.tune.knobs.find(x => x.key === k).label} ${v}`).join(', ');
          b.onclick = () => { const took = car.tune.set(Object.fromEntries(list)); Object.assign(saved, took); save(); drawKnobs(); b.textContent = 'Applied' + (car.tune.pending ? ' (engine power after R)' : ''); b.disabled = true; };
          d.append(b);
        }
      }
      chatEl.append(d);
    }
    chatEl.scrollTop = chatEl.scrollHeight;
  }

  $('tuneSend').onsubmit = async e => {
    e.preventDefault(); const input = $('tuneText'), text = input.value.trim(); if (!text || sending) return;
    sending = true; input.disabled = true;
    const t = car && car.tune, setup = t && t.stock ? Object.fromEntries(t.knobs.map(k => [k.key, { v: t.values[k.key], d: t.stock[k.key] }])) : null;
    try {
      const r = await fetch('/api/tune?code=' + code, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, setup, where: where(), drive: { hz: HZ, cols: COLS, rows } }) });
      if (r.ok) { input.value = ''; await poll(); } else { const j = await r.json().catch(() => ({})); note(j.error || 'Not sent. Try again.'); }
    } catch { note('Not sent: no connection. Try again.'); }
    sending = false; input.disabled = false; input.blur(); // the keys go back to the car
  };
  function note(t) { const p = document.createElement('p'); p.className = 'note'; p.textContent = t; chatEl.append(p); chatEl.scrollTop = chatEl.scrollHeight; }

  async function poll() {
    try {
      const r = await fetch(`/api/tune?code=${code}&after=${after}`); if (r.status === 404) { note('This tuning session has ended.'); return false; }
      const j = await r.json(); if (!j.msgs || !j.msgs.length) return true;
      for (const m of j.msgs) { msgs.push(m); after = m.id; if (m.who === 'claude' && !open) unread++; }
      badge(); drawChat();
    } catch { /* no connection: the next round tries again */ }
    return true;
  }
  let alive = true;
  (async function loop() {
    while (alive) {
      if (document.visibilityState === 'visible') alive = await poll();
      await new Promise(r => setTimeout(r, open ? 3000 : 15000));
    }
  })();

  // the car changes with every race and reset of the session: the saved numbers go onto each new one
  let lastStock = false;
  setInterval(() => {
    const tc = getTc(); if (!tc || !tc.tune) return;
    if (tc !== car) { car = tc; car.tune.set(saved); lastStock = false; }
    if (!!car.tune.stock !== lastStock) { lastStock = !!car.tune.stock; drawKnobs(); drawChat(); if (lastStock) sendNumbers(); }
  }, 300);

  // the last 30 s of driving, ten samples a second
  setInterval(() => {
    if (!car || !driving()) return;
    const c = car.car, sim = car.raw, T = getT(); let sF = 0, sR = 0;
    // how hard each axle slides: their tyres' own slip (1 = the grip's peak) or, on the game's own car, its skid
    // (0 to 1, the tyre sound) times 2, so 1 means sliding about as hard as theirs at the peak
    if (sim && sim.wheels) for (let i = 0; i < 4; i++) { const w = sim.wheels[i], v = w.combinedSlipNorm || 0; if (w.isFront ?? i < 2) sF = Math.max(sF, v); else sR = Math.max(sR, v); }
    else { sF = c.slipF - 0.8; sR = c.slipR - 0.8; }
    const road = T && c.idx >= 0 ? T.th[c.idx] : c.h;
    const still = Math.abs(c.vx) < 0.5; if (still && rows.length > 2 * HZ && rows.slice(-2 * HZ).every(r => r[2] === 0)) return; // a long stop (typing a message) does not push the driving out
    rows.push([r2((performance.now() - t0) / 1000), Math.round(c.s), Math.round(c.vx * 3.6), r2(c.thr), r2(c.brk), r2(c.delta * 57.3), r2(sF), r2(sR), Math.round(wrapPi(c.h - road) * 57.3), c.grassWheels >= 3 ? 1 : 0, c.hit > 0.3 ? 1 : 0, c.gear]);
    if (rows.length > KEEP) rows.shift();
  }, 1000 / HZ);

  return { el, get msgs() { return msgs; }, get rows() { return rows; }, get saved() { return saved; } };
}
