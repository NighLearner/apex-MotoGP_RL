// Support the game: the yellow "Buy me a coffee" button in the menu's top bar opens a card with one big button to
// Buy Me a Coffee (cards, from anywhere), and UPI (most players are in India) when an ID is set. After a finished race
// the results screen may show a slim strip asking once: at most once a visit, never next to the poll card or Save lap,
// and never again after its ✕. ?donate=demo adds a made-up UPI ID, for pictures only; ?coffee shows the strip every
// time (for checks), ?nocoffee never.
// Counted (stat 'donate', sent with the check-in): seen = the menu button was on screen (once a visit), open = the card
// opened (open_full = from the server-full notice), amt_49 / amt_99 / amt_199 / amt_other = an amount pressed, upi_app / upi_copy / kofi (the Buy Me a Coffee button; the name is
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

const AMOUNTS = ['49', '99', '199', ''], PICK = '99'; // '' = Other: the payer types the amount in their UPI app
const upiLink = am => `upi://pay?pa=${encodeURIComponent(UPI_ID).replace('%40', '@')}&pn=${encodeURIComponent('Browser GP')}${am ? `&am=${am}.00` : ''}&cu=INR&tn=${encodeURIComponent('Support Browser GP')}`;
const HINT = am => !am ? 'Type any amount in your UPI app.' : phone() ? 'No QR needed: opens GPay, PhonePe, Paytm or any UPI app.' : 'Scan with your phone. The amount is filled in for you.';
const qrFor = am => am ? `/donate/upi-qr-${am}.png` : QR;
const phone = () => document.documentElement.classList.contains('phone');

export function openDonate(from) {
  if (!canDonate()) return;
  stat('donate', { why: from === 'full' ? 'open_full' : 'open' });
  if (box) box.remove();
  back = document.activeElement;
  box = document.createElement('div'); box.id = 'donate'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'donateH');
  const amts = AMOUNTS.map(am => `<button class="amt${am === PICK ? ' on' : ''}" role="radio" aria-checked="${am === PICK}" data-am="${am}">${am === PICK ? '<em>Popular</em>' : ''}${am ? '₹' + am : 'Other'}</button>`).join('');
  const ph = phone(), payText = am => am ? `Pay ₹${am} with any UPI app` : 'Pay with any UPI app';
  const amtRow = `<div class="amts" role="radiogroup" aria-label="Amount">${amts}</div>`;
  const upi = UPI_ID ? `<section class="way upi">
      <h3><b>01</b> / UPI <small>India</small></h3><span class="sub">${ph ? 'Pick an amount, then pay from your UPI app' : 'Scan with GPay, PhonePe, Paytm or any UPI app'}</span>
      ${ph ? `${amtRow}<a class="pay" href="${upiLink(PICK)}" data-w="upi_app"><span>${payText(PICK)}</span><b aria-hidden="true">→</b></a>`
        : `<div class="scan"><i></i><i></i><i></i><i></i><img src="${qrFor(PICK)}" alt="UPI QR code for ${UPI_ID}" width="132" height="132"></div>`}
      <div class="idrow"><span class="id"><small>UPI ID</small>${UPI_ID}</span><button class="copy" data-w="upi_copy">Copy ID</button></div>
      ${ph ? '' : amtRow}
      <span class="hint">${HINT(PICK)}</span>
    </section>` : '';
  const card = KOFI ? `<section class="way intl">
      <h3><b>${UPI_ID ? '02' : '01'}</b> / Card <small>Outside India</small></h3><span class="sub">Pay any amount by card through Buy Me a Coffee</span>
      <a class="cta" href="${KOFI}" target="_blank" rel="noopener" data-w="kofi">${CUP}<span>Buy me a coffee</span><b aria-hidden="true">→</b></a>
      <span class="hint">Secure card checkout · opens in a new tab</span>
      <span class="note">Every coffee keeps the grid racing.</span>
    </section>` : '';
  box.innerHTML = `<div class="card">
    <div class="top"><header><span class="kick"><i>//</i> Support Browser GP<s></s></span><span class="badge">Solo developed <i>//</i> 24/7 servers</span></header>
    <h2 id="donateH">Fuel the grid <i>//</i></h2>
    <p>${ph ? 'Browser GP is free and made by one person. Servers cost money each day. A coffee keeps them on.' : 'Browser GP is free and made by one person. Every race, room and leaderboard runs on servers that cost money each day. A coffee keeps them on.'}</p></div>
    <div class="ways">${upi}${card}</div>
    <div class="foot"><span>Racing stays free for everyone. Thank you for keeping Browser GP alive.</span><button class="x">Not now<kbd>Esc</kbd></button></div>
  </div>`;
  box.onclick = e => {
    if (e.target === box || e.target.closest('.x')) return close();
    const a = e.target.closest('.amt');
    if (a) {
      const am = a.dataset.am; stat('donate', { why: 'amt_' + (am || 'other') });
      for (const o of box.querySelectorAll('.amt')) { o.classList.toggle('on', o === a); o.setAttribute('aria-checked', String(o === a)); }
      const img = box.querySelector('.scan img'); if (img) img.src = qrFor(am);
      const pay = box.querySelector('.pay'); if (pay) { pay.href = upiLink(am); pay.querySelector('span').textContent = (am ? `Pay ₹${am} with any UPI app` : 'Pay with any UPI app'); }
      box.querySelector('.upi .hint').textContent = HINT(am);
      return;
    }
    const w = e.target.closest('[data-w]'); if (!w) return;
    stat('donate', { why: w.dataset.w });
    if (w.dataset.w === 'upi_copy') { navigator.clipboard?.writeText(UPI_ID).then(() => { w.textContent = 'Copied'; }, () => { w.textContent = UPI_ID; }); }
  };
  addEventListener('keydown', esc, true);
  document.body.append(box); (box.querySelector('.pay, .amt.on') || box.querySelector('.cta, button')).focus();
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
