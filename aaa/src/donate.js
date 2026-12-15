// Support the game: the yellow "Buy me a coffee" button in the menu's top bar opens a card with one big button to
// Buy Me a Coffee (cards, from anywhere), and UPI (most players are in India) when an ID is set. After a finished race
// the results screen may show a slim strip asking once: at most once a visit, never next to the poll card or Save lap,
// and never again after its ✕. ?donate=demo adds a made-up UPI ID, for pictures only; ?coffee shows the strip every
// time (for checks), ?nocoffee never.
// Counted (stat 'donate', sent with the check-in): seen = the menu button was on screen (once a visit), open = the card
// opened (open_full = from the server-full notice), upi_app / upi_copy / kofi (the Buy Me a Coffee button; the name is
// kept so older counts still add up) = which way was pressed; strip / strip_go / strip_x = the after-race strip shown,
// its button pressed, closed for good.
import { stat } from './stats.js';

const Q = new URLSearchParams(location.search), DEMO = Q.get('donate') === 'demo';
const UPI_ID = DEMO ? 'browsergp@upi' : 'herculeswarrior.in@oksbi';
const KOFI = 'https://buymeacoffee.com/gourav_io';
const QR = '/donate/upi-qr.png';
export const canDonate = () => !!(UPI_ID || KOFI);
export const CUP = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M12 26h32v14a14 14 0 0 1-14 14h-4a14 14 0 0 1-14-14z" fill="currentColor"/><path d="M44 30h4a7 7 0 0 1 0 14h-4" fill="none" stroke="currentColor" stroke-width="5"/><path d="M8 58h44" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M22 6c-4 5 4 8 0 14M30 4c-4 6 4 9 0 16M38 6c-4 5 4 8 0 14" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" opacity=".75"/></svg>';

let seen = false, box = null, back = null;
export function donateSeen() { if (seen || !canDonate()) return; seen = true; stat('donate', { why: 'seen' }); }

const upiLink = () => `upi://pay?pa=${encodeURIComponent(UPI_ID).replace('%40', '@')}&pn=${encodeURIComponent('Browser GP')}&cu=INR&tn=${encodeURIComponent('Support Browser GP')}`;
const phone = () => document.documentElement.classList.contains('phone');

export function openDonate(from) {
  if (!canDonate()) return;
  stat('donate', { why: from === 'full' ? 'open_full' : 'open' });
  if (box) box.remove();
  back = document.activeElement;
  box = document.createElement('div'); box.id = 'donate'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'donateH');
  box.innerHTML = `<div class="card">
    <div class="art">${CUP}</div>
    <div class="body">
      <div class="kick">Support Browser GP</div>
      <h2 id="donateH">Fuel the grid</h2>
      <p>Browser GP is free and made by one person. Every race, room and leaderboard runs on servers that cost money each day. A coffee helps keep them on.</p>
      ${KOFI ? `<a class="cta" href="${KOFI}" target="_blank" rel="noopener" data-w="kofi"><b>${CUP}<span>Buy me a coffee</span></b><i><span>Any amount</span><em>Opens in a new tab</em></i></a>` : ''}
      ${UPI_ID ? `<div class="upi"><span class="lbl">Or pay by UPI</span>${phone() ? '' : `<img src="${QR}" alt="UPI QR code for ${UPI_ID}" width="120" height="120">`}
        <span class="id">${UPI_ID}</span>${phone() ? `<a class="sm" href="${upiLink()}" data-w="upi_app">Open my UPI app</a>` : ''}<button class="sm" data-w="upi_copy">Copy UPI ID</button></div>` : ''}
      <div class="foot"><span>Racing stays free for everyone.</span><button class="x">Not now<kbd>Esc</kbd></button></div>
    </div></div>`;
  box.onclick = e => {
    if (e.target === box || e.target.closest('.x')) return close();
    const w = e.target.closest('[data-w]'); if (!w) return;
    stat('donate', { why: w.dataset.w });
    if (w.dataset.w === 'upi_copy') { navigator.clipboard?.writeText(UPI_ID).then(() => { w.textContent = 'Copied'; }, () => { w.textContent = UPI_ID; }); }
  };
  addEventListener('keydown', esc, true);
  document.body.append(box); box.querySelector('.cta, button').focus();
}
function esc(e) { if (e.key === 'Escape' && box) { e.stopPropagation(); e.preventDefault(); close(); } }
function close() { removeEventListener('keydown', esc, true); if (box) { box.remove(); box = null; } if (back && back.isConnected) back.focus(); back = null; }
export const donateOpen = () => !!box;

// the after-race strip
const NEVER = 'apx.coffee.never';
let stripShown = false, strip = null;
const never = () => { try { return localStorage.getItem(NEVER) === '1'; } catch { return false; } };
export function coffeeHide() { if (strip) { strip.remove(); strip = null; } }
// before: the element the strip goes above (the result's buttons)
export function coffeeShow(before) {
  coffeeHide();
  if (!canDonate() || !KOFI || Q.has('nocoffee')) return;
  if (!Q.has('coffee') && (stripShown || never())) return;
  stripShown = true; stat('donate', { why: 'strip' });
  strip = document.createElement('div'); strip.id = 'coffeeStrip';
  strip.innerHTML = `<span class="cup">${CUP}</span><span class="t"><b>Enjoyed that race?</b>Browser GP is free and made by one person. A coffee helps pay for the servers.</span>
    <a class="go" href="${KOFI}" target="_blank" rel="noopener"><span>Buy me a coffee</span></a><button class="x" aria-label="Don't show this again">✕</button>`;
  strip.querySelector('.go').onclick = () => stat('donate', { why: 'strip_go' });
  strip.querySelector('.x').onclick = () => { stat('donate', { why: 'strip_x' }); try { localStorage.setItem(NEVER, '1'); } catch { /* private window: gone for this visit only */ } coffeeHide(); };
  before.before(strip);
}
