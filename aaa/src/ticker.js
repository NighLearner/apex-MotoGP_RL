// The news ticker along the bottom of the main menu: what players did lately (GET /api/feed, server/feed.mjs),
// asked for every POLL while the menu is on screen. New news waits for the end of a pass, so the line never jumps.
const POLL = 30000, SPEED = 70; // px a second
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const when = (at, now) => { const m = Math.floor((now - at) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' h ago'; };

// el = #ticker, row = the moving line inside it; nameOf(id) = a circuit's name; lap(t) = a lap time as text
export function makeTicker(el, row, { nameOf, lap }) {
  const land = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
  const where = cc => { try { return land ? land.of(cc) : cc; } catch { return cc; } };
  const say = (x, now) => {
    const who = x.who ? `<b>${esc(x.who)}</b>` : '', c = x.c ? esc(nameOf(x.c)) : '', t = x.time ? `<em>${lap(x.time)}</em>` : '';
    const text = x.k === 'top' ? `${who} took P1 at ${c} ${t}` : x.k === 'pb' ? `${who} set ${t} at ${c}, P${x.place}`
      : x.k === 'daily' ? `${who} set ${t} on today's track, ${c}, P${x.place}` : x.k === 'new' ? `${who} joined Browser GP`
      : x.k === 'join' ? `A driver from ${esc(where(x.cc))} just opened the game` : x.k === 'race' ? `A room race at ${c} just finished` : '';
    return text && `<span>${text}<i>${when(x.at, now)}</i></span>`;
  };
  let timer = 0, on = false, next = null, shown = '';
  const draw = html => {
    shown = html; row.innerHTML = html + html; // twice, so the line loops without a gap
    row.style.animation = 'none'; void row.offsetWidth;
    row.style.animation = `tick ${Math.max(20, row.scrollWidth / 2 / SPEED)}s linear infinite`;
  };
  row.addEventListener('animationiteration', () => { if (next !== null && next !== shown) draw(next); next = null; });
  const ask = async () => {
    try {
      const r = await fetch('/api/feed'); if (!r.ok) throw 0;
      const now = Date.now(), html = (await r.json()).items.map(x => say(x, now)).filter(Boolean).join('');
      if (!on) return;
      el.classList.toggle('hidden', !html);
      if (!shown) draw(html); else next = html;
    } catch { if (!shown) el.classList.add('hidden'); }
    if (on) timer = setTimeout(ask, POLL);
  };
  return {
    start() { if (on) return; on = true; ask(); },
    stop() { on = false; clearTimeout(timer); },
  };
}
