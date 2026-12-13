// Installing the game as an app (public/manifest.webmanifest). There is no service worker: the installed app loads the
// game from the site every time, like a browser tab, so it can never run an old copy and nothing is stored twice.
//   'prompt'  Chrome, Edge, Samsung Internet: the browser has said it can install the game, and shows its own box
//   'ios'     iPhone and iPad Safari: no install box exists, so the game shows the Share steps
//   ''        already running as the installed app, inside an app's own browser (Instagram, WhatsApp...), or a browser
//             that cannot install
import { stat } from './stats.js';
const ua = navigator.userAgent;
const IOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|WhatsApp|Snapchat|TikTok|musical_ly|BytedanceWebview|Line\/|Twitter|LinkedInApp|GSA\//i.test(ua);
const SAFARI = IOS && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|DuckDuckGo/.test(ua);
// Decided once, as the page loads: a browser tab that goes full screen later (the game's first tap on a phone, F11 on a
// computer) also reads as display-mode fullscreen. An installed app on a computer opens as standalone, never fullscreen.
const DESKTOP = !IOS && !/Mobi|Android/i.test(ua);
const APP = navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: minimal-ui)').matches || (!DESKTOP && !document.fullscreenElement && matchMedia('(display-mode: fullscreen)').matches);
export const installed = () => APP;

let ask = null, tell = () => {};
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; tell(); });
addEventListener('appinstalled', () => { ask = null; stat('app', { why: 'installed' }); tell(); });

// Counted once per device, the first time the game runs as the installed app: on an iPhone this is the only sign that
// someone added it to the Home Screen (Safari says nothing). An iPhone's Home Screen app keeps its own saved things, apart
// from Safari's, so there it also counts as a new visitor.
if (installed()) {
  let first = true;
  try { first = !localStorage.getItem('apx.appOpen'); localStorage.setItem('apx.appOpen', '1'); } catch { /* private browsing */ }
  if (first) stat('app', { why: 'open_' + (IOS ? 'ios' : /Android/.test(ua) ? 'android' : 'other') });
}

export function installWay() {
  if (installed() || IN_APP) return '';
  if (ask) return 'prompt';
  return SAFARI ? 'ios' : '';
}
export const onInstallChange = f => { tell = f; };

// The browser's own box; afterwards the event is used up (Chrome sends a new one if the player said no)
export async function installNow(showSteps) {
  const way = installWay();
  if (way) stat('app', { why: 'tap' });
  if (way === 'ios') { stat('app', { why: 'steps' }); return showSteps(); }
  if (way !== 'prompt') return;
  const e = ask; ask = null;
  try { await e.prompt(); const c = await e.userChoice; stat('app', { why: c && c.outcome === 'accepted' ? 'yes' : 'no' }); } catch { /* the browser refused to show it now */ }
  tell();
}
