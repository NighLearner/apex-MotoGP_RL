// Anonymous play counts, sent to the game's own server (worker/stats.js) for the admin page. No names and no addresses:
// a random id kept in this browser tells one visitor from another. Nothing is sent from automated test browsers, or
// with ?nostats in the address (?stats forces it on, for testing the counts themselves).
import { busy } from './busy.js';
const Q = new URLSearchParams(location.search), off = Q.has('nostats') || (navigator.webdriver && !Q.has('stats'));
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
let vid = null, fresh = 0;
try { vid = localStorage.getItem('apx.vid'); if (!vid) { vid = rid(); fresh = 1; localStorage.setItem('apx.vid', vid); } } catch { vid = rid(); fresh = 1; }
const sid = rid(), ua = navigator.userAgent;
export const device = /iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'phone' : 'desktop';
let dead = off; // also set when the server has no counts (the game run from a computer with npm run dev)

function post(path, body, read) { // read: the answer matters (the check-in's says whether an update is coming), so it is fetched, not sent as a beacon
  if (dead || busy()) return;
  const s = JSON.stringify({ vid, sid, device, ...body });
  try { if (read || !navigator.sendBeacon || !navigator.sendBeacon(path, s)) fetch(path, { method: 'POST', body: s, keepalive: true }).catch(() => {}); } catch { /* counts are never worth an error */ }
}
// One thing that happened: see EVENTS in worker/stats.js for the kinds and what each field means. Events are held back and
// sent together, since every request to the server costs: every 20 s while there are any, and at once when the page is
// hidden or left. Each carries how long ago it happened (ago, ms), so the server still gives it its own time.
const EVERY = 20000, MOST = 40, queue = []; let timer = 0;
function flush() {
  clearTimeout(timer); timer = 0; if (!queue.length) return;
  const now = Date.now(); post('/t', { events: queue.splice(0).map(([at, e]) => ({ ...e, ago: Math.max(0, now - at) })) });
}
export const stat = (type, data) => { if (dead) return; queue.push([Date.now(), { type, ...data }]); if (queue.length >= MOST) flush(); else if (!timer) timer = setTimeout(flush, EVERY); };

// who has the game open right now: a check-in every 2 minutes while the tab is in view (each one is a request to the server). where() = { screen, circuit, mode, room }.
export function presence(where) {
  if (off) return;
  const here = bye => post('/hb', bye ? { bye: true } : where(), !bye);
  setInterval(() => { if (!document.hidden) here(); }, 120000);
  addEventListener('visibilitychange', () => here(document.hidden));
  addEventListener('pagehide', () => { stat('leave', { why: where().screen, time: Math.round(performance.now() / 1000) }); flush(); here(true); });
  here();
}

if (!off) {
  addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  let ref = ''; try { const h = document.referrer && new URL(document.referrer).hostname; if (h && h !== location.hostname) ref = h; } catch { /* no referrer */ }
  // the first report goes by fetch, to see whether this server keeps counts at all
  fetch('/t', { method: 'POST', body: JSON.stringify({ vid, sid, device, type: 'visit', n: fresh, ref: ref || undefined }), keepalive: true }).then(r => { if (r.status === 404 || r.status === 405) dead = true; }).catch(() => { dead = true; });
}
