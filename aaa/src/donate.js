// Support the game: a panel with UPI (most players are in India) and Buy Me a Coffee (cards, from anywhere).
// A way with no value set is left out; with neither set the menu button stays hidden. ?donate=demo fills both with
// made-up values, for pictures only.
// Counted (stat 'donate', sent with the check-in): seen = the menu button was on screen (once a visit), open = the panel
// opened (open_full = from the server-full notice), upi_app / upi_copy / kofi (the Buy Me a Coffee button; the name is kept so older counts still add up) = which way was pressed.
import { stat } from './stats.js';

const DEMO = new URLSearchParams(location.search).get('donate') === 'demo';
const UPI_ID = DEMO ? 'browsergp@upi' : '';
const KOFI = 'https://buymeacoffee.com/gourav_io';
const QR = '/donate/upi-qr.png';
export const canDonate = () => !!(UPI_ID || KOFI);

let seen = false, box = null;
export function donateSeen() { if (seen || !canDonate()) return; seen = true; stat('donate', { why: 'seen' }); }

const upiLink = () => `upi://pay?pa=${encodeURIComponent(UPI_ID)}&pn=${encodeURIComponent('Browser GP')}&cu=INR&tn=${encodeURIComponent('Support Browser GP')}`;
const phone = () => document.documentElement.classList.contains('phone');

export function openDonate(from) {
  if (!canDonate()) return;
  stat('donate', { why: from === 'full' ? 'open_full' : 'open' });
  if (box) box.remove();
  box = document.createElement('div'); box.id = 'donate'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Support Browser GP');
  box.innerHTML = `<div class="card">
    <h2>Keep Browser GP running</h2>
    <p>Browser GP is free and made by one person. Every race, room and leaderboard runs on servers that cost money each day. If you enjoy the game, you can help pay for them.</p>
    ${UPI_ID ? `<div class="way upi"><b>UPI</b>${phone() ? '' : `<img src="${QR}" alt="UPI QR code for ${UPI_ID}" width="156" height="156">`}
      <span class="id">${UPI_ID}</span>
      <span class="row">${phone() ? `<a class="go" href="${upiLink()}" data-w="upi_app">Open my UPI app</a>` : ''}<button data-w="upi_copy">Copy UPI ID</button></span></div>` : ''}
    ${KOFI ? `<div class="way kofi"><b>Buy Me a Coffee</b><a class="go" href="${KOFI}" target="_blank" rel="noopener" data-w="kofi">Buy me a coffee</a></div>` : ''}
    <p class="small">Any amount helps. Nothing in the game changes: racing stays free for everyone.</p>
    <button class="x">Close</button></div>`;
  box.onclick = e => {
    if (e.target === box || e.target.closest('.x')) return close();
    const w = e.target.closest('[data-w]'); if (!w) return;
    stat('donate', { why: w.dataset.w });
    if (w.dataset.w === 'upi_copy') { navigator.clipboard?.writeText(UPI_ID).then(() => { w.textContent = 'Copied'; }, () => { w.textContent = UPI_ID; }); }
  };
  addEventListener('keydown', esc, true);
  document.body.append(box); box.querySelector('.go, button').focus();
}
function esc(e) { if (e.key === 'Escape' && box) { e.stopPropagation(); e.preventDefault(); close(); } }
function close() { removeEventListener('keydown', esc, true); if (box) { box.remove(); box = null; } }
export const donateOpen = () => !!box;
