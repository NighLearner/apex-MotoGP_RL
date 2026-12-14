// Anonymous play counts, sent to the game's own server (worker/stats.js) for the admin page. No names and no addresses:
// a random id kept in this browser tells one visitor from another. Nothing is sent from automated test browsers, or
// with ?nostats in the address (?stats forces it on, for testing the counts themselves).
import { busy } from './busy.js';
const Q = new URLSearchParams(location.search), off = Q.has('nostats') || (navigator.webdriver && !Q.has('stats'));
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
let vid = null, fresh = 0;
try { vid = localStorage.getItem('apx.vid'); if (!vid) { vid = rid(); fresh = 1; localStorage.setItem('apx.vid', vid); } } catch { vid = rid(); fresh = 1; }
const sid = rid(), ua = navigator.userAgent;
export const myVid = () => vid;
export const device = /iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'phone' : 'desktop';
let dead = off; // also set when the server has no counts (the game run from a computer with npm run dev)

function post(path, body, read) { // read: the answer matters (the check-in's says whether an update is coming), so it is fetched, not sent as a beacon
  if (dead || busy()) return;
  const s = JSON.stringify({ vid, sid, device, ...body });
  try { if (read || !navigator.sendBeacon || !navigator.sendBeacon(path, s)) fetch(path, { method: 'POST', body: s, keepalive: true }).then(r => { const n = +r.headers.get('x-bgp-on'); if (n > 0) { onlineNow.n = n; onlineNow.d = +r.headers.get('x-bgp-drv') || 0; onlineNow.at = Date.now(); if (onlineNow.cb) onlineNow.cb(); } }).catch(() => {}); } catch { /* counts are never worth an error */ }
}
// how many players have the game open, as the last check-in's answer said (0 = not known)
export const onlineNow = { n: 0, d: 0, at: 0, cb: null }; // d = how many of them are on track; cb = called when a new answer comes
// one thing that happened: see EVENTS in worker/stats.js for the kinds and what each field means
// Events wait in the page and go with the next check-in (each request to the server is billed), so most visits send only a
// handful of requests. Each one carries how long ago it happened (ago, ms), so the server still files it at its own time.
// Before presence() starts, or once 40 are waiting, they go at once.
const queue = [], WAIT_MAX = 40; let checkIn = null, nudge = () => {};
// tell the server at once when this tab goes on track or comes off it, so the "on track" count does not wait for the 5-minute check-in (at most one a minute)
export const onTrackChanged = () => nudge();
export const stat = (type, data) => {
  if (dead) return;
  queue.push({ type, ...data, at: performance.now() });
  if (!checkIn) { const e = queue.splice(0); for (const x of e) { delete x.at; post('/t', x); } } else if (queue.length >= WAIT_MAX) checkIn();
};
const taken = () => { const now = performance.now(); return queue.splice(0, WAIT_MAX).map(({ at, ...e }) => ({ ...e, ago: Math.round(now - at) })); };

// who has the game open right now: a check-in every 5 minutes while the tab is in view (each one is a request to the server). where() = { screen, circuit, mode, room }.
export function presence(where) {
  if (off) return;
  let last = 0; const here = bye => { last = Date.now(); const ev = queue.length ? { ev: taken() } : {}; post('/hb', bye ? { bye: true, ...ev } : { ...where(), ...ev }, !bye); };
  checkIn = () => here(document.hidden);
  let lastNudge = 0; nudge = () => { const t = Date.now(); if (t - lastNudge > 60000) { lastNudge = t; here(); } };
  setInterval(() => { if (!document.hidden) here(); }, 300000);
  // A hidden tab drops out of the count by itself when its last check-in is 330 s old (worker/stats.js ONLINE_MS), so hiding
  // sends only waiting events (a phone may close a hidden tab), and showing again checks in only if the last check-in is over 2 minutes old.
  addEventListener('visibilitychange', () => { if (document.hidden ? queue.length : Date.now() - last > 120000) here(); });
  addEventListener('pagehide', () => { stat('leave', { why: where().screen, time: Math.round(performance.now() / 1000) }); here(true); });
  here();
}

if (!off) {
  let ref = ''; try { const h = document.referrer && new URL(document.referrer).hostname; if (h && h !== location.hostname) ref = h; } catch { /* no referrer */ }
  // the first report goes by fetch, to see whether this server keeps counts at all
  // a tab that starts loading again within 90 s of a load that never finished: the browser threw the page away and
  // reloaded it (an iPhone does this when a page takes too much memory). Marked, to see on which devices it happens.
  let again; try { const was = +sessionStorage.getItem('apex.booting') || 0; again = was && Date.now() - was < 90000 ? 'again' : undefined; sessionStorage.setItem('apex.booting', Date.now()); } catch { /* no session storage */ }
  fetch('/t', { method: 'POST', body: JSON.stringify({ vid, sid, device, type: 'visit', n: fresh, ref: ref || undefined, why: again }), keepalive: true }).then(r => { if (r.status === 404 || r.status === 405) dead = true; }).catch(() => { dead = true; });
}
