// Driving by touch, for a phone held sideways: steer left and right under the left thumb, brake and accelerate under
// the right, and two small buttons at the top for the pause menu and the camera. Each button stands for a key, and
// the game hears it exactly as it hears that key (down(code) and up(code)), so the lessons, the driving levels and the
// steadied keyboard steering all work as they do on a keyboard.
// A thumb may slide from one button to its neighbour without lifting (left to right, brake to accelerate): the button
// under the finger is the one held. Every way a touch can end lets go of its button: lifted, cancelled by the phone,
// or the page going out of sight.
export const PADS = [
  ['tLeft', 'ArrowLeft', 'Steer left', '<svg viewBox="0 0 24 24"><path d="M15 4 7 12l8 8"/></svg>'],
  ['tRight', 'ArrowRight', 'Steer right', '<svg viewBox="0 0 24 24"><path d="m9 4 8 8-8 8"/></svg>'],
  ['tBrake', 'ArrowDown', 'Brake', '<b>Brake</b>'],
  ['tGas', 'ArrowUp', 'Accelerate', '<b>Go</b>']
];
export const TAPS = [['tPause', 'Escape', 'Pause', '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>'], ['tReset', 'KeyR', 'Back on the road', '<svg viewBox="0 0 24 24"><path d="M5 12a7 7 0 1 0 2.300-5.200M5 4v4h4"/></svg>'], ['tCam', 'KeyC', 'Next camera', '<svg viewBox="0 0 24 24"><path d="M4 8h11v9H4zM15 11l5-3v9l-5-3"/></svg>']];

export function makeTouch(root, { down, up }) {
  root.innerHTML = `<div class="tGroup left">${PADS.slice(0, 2).map(p => `<i id="${p[0]}" data-code="${p[1]}" aria-label="${p[2]}">${p[3]}</i>`).join('')}</div>`
    + `<div class="tGroup right">${PADS.slice(2).map(p => `<i id="${p[0]}" data-code="${p[1]}" aria-label="${p[2]}">${p[3]}</i>`).join('')}</div>`
    + `<div class="tTop">${TAPS.map(p => `<i id="${p[0]}" data-code="${p[1]}" aria-label="${p[2]}">${p[3]}</i>`).join('')}</div>`;
  const held = new Map(), count = {}; // held: which button each finger is on; count: fingers on each button (two thumbs may meet on one)
  const hold = el => { const c = el.dataset.code; count[c] = (count[c] || 0) + 1; if (count[c] === 1) down(c); el.classList.add('on'); };
  const drop = el => { const c = el.dataset.code; count[c] = Math.max(0, (count[c] || 0) - 1); if (!count[c]) { up(c); el.classList.remove('on'); } };
  const active = new Set(); // fingers that went down on a group and have not left the screen
  const under = (group, e) => { const el = document.elementFromPoint(e.clientX, e.clientY), b = el && el.closest('i[data-code]'); return b && group.contains(b) ? b : null; };
  for (const group of root.querySelectorAll('.tGroup')) {
    const move = e => { const was = held.get(e.pointerId), now = under(group, e); if (now === was || (!now && !was)) return; if (was) drop(was); if (now) { held.set(e.pointerId, now); hold(now); } else held.delete(e.pointerId); };
    const end = e => { active.delete(e.pointerId); const was = held.get(e.pointerId); if (was) { drop(was); held.delete(e.pointerId); } };
    group.addEventListener('pointerdown', e => { e.preventDefault(); active.add(e.pointerId); try { group.setPointerCapture(e.pointerId); } catch { /* an old browser: the finger is followed while it stays on the group */ } move(e); });
    group.addEventListener('pointermove', e => { if (active.has(e.pointerId)) move(e); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) group.addEventListener(t, end);
  }
  for (const b of root.querySelectorAll('.tTop i')) b.addEventListener('pointerdown', e => { e.preventDefault(); down(b.dataset.code); up(b.dataset.code); });
  const release = () => { active.clear(); for (const el of held.values()) drop(el); held.clear(); for (const c in count) if (count[c]) { count[c] = 0; up(c); } for (const el of root.querySelectorAll('.on')) el.classList.remove('on'); };
  addEventListener('pagehide', release); addEventListener('blur', release); document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  root.addEventListener('contextmenu', e => e.preventDefault());
  return { release, show(on) { root.classList.toggle('hidden', !on); if (!on) release(); } };
}
