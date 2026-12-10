// The day the server is full. The game's server has an allowance of requests a day (Cloudflare's free plan; it is new at
// 00:00 UTC). Once it is used up Cloudflare answers in the server's place and refuses: rooms, leaderboards, saved names
// and laps stop until the next day, while the game's own files, and so racing against AI, go on working. This module
// notices that and puts a notice on the page. It is imported by the game and by the leaderboard page.
//
// How it is noticed: every answer the game's own server gives carries the header x-bgp (worker/index.js). An error on
// one of the server's addresses without that header came from Cloudflare instead. x-bgp: full is the server itself
// saying that its stores are over their allowance. The server's own ordinary refusals (too many tries, a bad request)
// carry the header, so they never count. ?limited in the address shows the notice at once, to look at it.
const X = 'https://x.com/gourav_io';
const mine = u => typeof u === 'string' && /^\/(api\/|t$|hb$|media\/)/.test(u);
const refused = r => r.headers.get('x-bgp') === 'full' || ((r.status === 429 || r.status >= 500) && !r.headers.has('x-bgp'));
let on = false, box = null, quiet = false; const told = [];

export const busy = () => on;
export const onBusy = f => { told.push(f); if (on) f(); };
// when the allowance is new, on this visitor's own clock: "5:30 am"
export const backAt = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
export const roomsOff = () => `Multiplayer is resting: more drivers came today than our server can take. It is back at ${backAt()}. Racing against AI still works.`;
export const boardsOff = () => `The leaderboards are resting: more drivers came today than our server can take. They are back at ${backAt()}.`;
// the notice stays out of the way while a race is on screen
export const busyQuiet = q => { quiet = !!q; if (box) box.hidden = quiet; drawNote(); };

function set() {
  if (on) return; on = true;
  box = document.createElement('div'); box.id = 'busy'; box.setAttribute('role', 'status'); box.hidden = quiet;
  box.style.cssText = 'position:fixed;z-index:90;left:50%;top:12px;transform:translateX(-50%);width:min(700px,calc(100vw - 24px));box-sizing:border-box;padding:12px 16px;background:#ffd21a;color:#111;font:600 15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;letter-spacing:0;text-transform:none;text-align:left;border-radius:4px;box-shadow:0 8px 28px rgba(0,0,0,.5)';
  box.innerHTML = `<b style="font-weight:800">Full grid. We'll be right back.</b> Far more drivers turned up today than we expected, and our server has hit its limit for the day. Racing against AI still works. Multiplayer, leaderboards and saved laps are back at ${backAt()}. <a href="${X}" target="_blank" rel="noopener" style="color:#111;font-weight:800;text-decoration:underline">Follow @gourav_io on X for updates</a>`;
  (document.body || document.documentElement).append(box);
  for (const f of told) { try { f(); } catch { /* a listener's own trouble */ } }
}

// A new version of the game. Putting one on the server ends every room and race in progress, so it is announced first:
// the server's answer to the check-in (stats.js, every 2 minutes) carries x-bgp-soon, the seconds until it, and a countdown
// goes up on every open page, in a race too. Afterwards every answer carries the new version (x-bgp-v); a page that is
// older shows a notice with a button to reload, and does not open rooms.
const MINE = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
let stale = false, soonAt = 0, note = null, tick = 0;
export const outdated = () => stale;
export const reloadFirst = () => 'A new version of Browser GP is live. Reload the page to race online.';
function drawNote() {
  const left = soonAt ? Math.round((soonAt - Date.now()) / 1000) : 0;
  if (!stale && !(soonAt && left > -180)) { if (note) { note.remove(); note = null; } clearInterval(tick); tick = 0; soonAt = 0; return; }
  if (!note) {
    note = document.createElement('div'); note.id = 'update'; note.setAttribute('role', 'status');
    note.style.cssText = 'position:fixed;z-index:91;left:50%;top:12px;transform:translateX(-50%);max-width:min(700px,calc(100vw - 24px));box-sizing:border-box;padding:10px 16px;background:#f4f3ef;color:#111;font:600 15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;letter-spacing:0;text-transform:none;text-align:left;border-radius:4px;box-shadow:0 8px 28px rgba(0,0,0,.5);font-variant-numeric:tabular-nums';
    (document.body || document.documentElement).append(note);
  }
  if (stale) {
    note.hidden = quiet; if (note.dataset.stale) return; note.dataset.stale = '1';
    note.innerHTML = '<b style="font-weight:800">Browser GP was just updated.</b> Reload to get the new version. <button style="margin-left:8px;padding:5px 12px;border:0;border-radius:4px;background:#e10600;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer">Reload now</button>';
    note.querySelector('button').onclick = () => location.reload(); return;
  }
  const clock = Math.floor(left / 60) + ':' + String(Math.max(0, left) % 60).padStart(2, '0'); note.hidden = false;
  note.textContent = left <= 0 ? 'Updating now. This takes a few seconds.' : quiet ? `Update in ${clock}. This race ends then.` : `Update in ${clock}. A new version of Browser GP is coming. A race that is still running then will end, so finish this one and wait here.`;
}
function heads(r) {
  const v = r.headers.get('x-bgp-v'), s = +r.headers.get('x-bgp-soon');
  if (!stale && MINE !== 'dev' && v && v > MINE) { stale = true; drawNote(); for (const f of told) { try { f(); } catch { /* a listener's own trouble */ } } return; }
  if (!stale && s > 0) { soonAt = Date.now() + s * 1000; if (!tick) tick = setInterval(drawNote, 1000); drawNote(); }
}

const real = window.fetch.bind(window);
window.fetch = (u, o) => { const p = real(u, o); if (mine(u)) p.then(r => { if (!on && refused(r)) set(); heads(r); }, () => { /* no internet is not a full server */ }); return p; };
// after something fetch cannot see went wrong (a room connection that never opened): one plain question to the server
export const ask = () => { if (!on) real('/api/rooms?fresh=1').then(r => { if (refused(r)) set(); }).catch(() => {}); };

if (new URLSearchParams(location.search).has('limited')) { if (document.body) set(); else addEventListener('DOMContentLoaded', set); }
