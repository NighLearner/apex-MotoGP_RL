// The player's own driving keys. The rest of the game hears the default keys only (ArrowUp, KeyW, KeyC...): a key pressed
// while driving is turned into the default key of the place it is bound to (inside()), so the driving code, the lessons,
// the touch buttons and the controller need no change. Each action has two places, a main key and a second one; a place's
// default key is its own name inside the game, so an action with no second key by default uses its main key's name.
// Keys are the event's code (where the key sits), shown with the letter the player's keyboard prints on it where the
// browser can tell (Chromium's keyboard map), else with the letter of a US keyboard.
import { settings } from './laps.js';

export const ACTIONS = [
  ['accel', 'Throttle', 'ArrowUp', 'KeyW'],
  ['brake', 'Brake', 'ArrowDown', 'KeyS'],
  ['left', 'Steer left', 'ArrowLeft', 'KeyA'],
  ['right', 'Steer right', 'ArrowRight', 'KeyD'],
  ['reset', 'Back on the road', 'KeyR', ''],
  ['camera', 'Next camera', 'KeyC', ''],
  ['map', 'Track map', 'KeyN', ''],
  ['sound', 'Sound on or off', 'KeyM', ''],
  ['line', 'Driving line on or off', 'KeyL', ''],
  ['back', 'Look back (hold)', 'KeyQ', '']
];
export const NAME = Object.fromEntries(ACTIONS.map(a => [a[0], a[1]]));
const DEF = Object.fromEntries(ACTIONS.map(a => [a[0], [a[2], a[3]]]));
const inner = (id, k) => DEF[id][k] || DEF[id][0];
// Esc pauses and Enter skips; P is auto drive; the rest belong to the browser or the computer
const KEPT = /^(Escape|Enter|NumpadEnter|Tab|CapsLock|ContextMenu|Meta|OS|Control|F\d+$|KeyP$)/;
export const kept = code => !code || KEPT.test(code);
export const keptWhy = code => code === 'Escape' ? 'Esc pauses the game' : /Enter/.test(code) ? 'Enter is kept for the menus' : code === 'KeyP' ? 'P is kept for auto drive' : 'That key belongs to the browser';

let map = read();
function read() {
  const s = settings.get('keys', null), m = {}, used = new Set();
  for (const [id] of ACTIONS) m[id] = [...DEF[id]];
  if (!s || typeof s !== 'object') return m;
  const take = {};
  for (const [id] of ACTIONS) { const v = s[id]; if (!Array.isArray(v)) continue; take[id] = [0, 1].map(k => typeof v[k] === 'string' && !kept(v[k]) && !used.has(v[k]) ? (used.add(v[k]), v[k]) : ''); }
  for (const [id] of ACTIONS) if (take[id] && take[id][0]) m[id] = take[id]; // a saved row with no main key is not kept
  const all = new Map(); for (const [id] of ACTIONS) for (const k of [0, 1]) if (m[id][k]) { if (all.has(m[id][k])) m[id][k] = ''; else all.set(m[id][k], id); } // defaults put back next to saved keys may clash
  for (const [id] of ACTIONS) if (!m[id][0]) m[id] = [m[id][1], ''];
  return m;
}
const save = () => settings.set('keys', map);
export const keysOf = id => map[id];
export const isDefault = () => ACTIONS.every(([id]) => map[id][0] === DEF[id][0] && map[id][1] === DEF[id][1]);
export function resetKeys() { for (const [id] of ACTIONS) map[id] = [...DEF[id]]; settings.set('keys', null); }
const where = code => { for (const [id] of ACTIONS) for (const k of [0, 1]) if (map[id][k] === code) return [id, k]; return null; };
// The default key a pressed key stands for while driving: its place's, nothing for a default key that has been moved off
// its place and given to nothing, and the key itself for a key no action uses (Esc, Enter, P, F, Space's extra brake).
const MOVED = new Set(ACTIONS.flatMap(a => [a[2], a[3]]).filter(Boolean));
export function inside(code) {
  const w = where(code); if (w) return inner(w[0], w[1]);
  return MOVED.has(code) ? '' : code;
}
// Set one place to a key. A key another place holds swaps over with this one's old key. Returns a line for the screen.
export function setKey(id, k, code) {
  if (kept(code)) return keptWhy(code);
  const old = map[id][k], w = where(code);
  if (old === code) return '';
  if (w && !old && !map[w[0]][1 - w[1]]) return `${label(code)} is the only key for ${NAME[w[0]]}. Give that another key first.`;
  map[id][k] = code; let line = '';
  if (w) {
    map[w[0]][w[1]] = old;
    if (!map[w[0]][0]) map[w[0]] = [map[w[0]][1], ''];
    line = w[0] === id ? '' : old ? `Swapped: ${NAME[w[0]]} now has ${label(old)}.` : `${label(code)} moved here from ${NAME[w[0]]}.`;
  }
  save(); return line;
}

// What is printed on a key. Arrows and the keys with no letter have names of their own.
const NAMES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', AltLeft: 'Left Alt', AltRight: 'Right Alt', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down', NumpadDecimal: 'Num .', NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', IntlBackslash: '\\' };
const US = { Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/' };
let layout = null;
export function label(code) {
  if (!code) return '';
  if (NAMES[code]) return NAMES[code];
  const m = /^Numpad(\d)$/.exec(code); if (m) return 'Num ' + m[1];
  const own = layout && layout.get(code); if (own && own.trim()) return own.toUpperCase();
  return US[code] || code.replace(/^Key|^Digit/, '');
}
// Asks the browser once for the player's keyboard; `then` runs when the letters are known (so the screens can be drawn again)
export function readLayout(then) {
  const kb = navigator.keyboard; if (!kb || !kb.getLayoutMap) return;
  kb.getLayoutMap().then(m => { layout = m; then(); }).catch(() => {});
}
// '<kbd>↑</kbd> or <kbd>W</kbd>' for one action, or with both of a pair ('<kbd>←</kbd> <kbd>→</kbd> or <kbd>A</kbd> <kbd>D</kbd>')
const cap = c => `<kbd>${label(c).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</kbd>`;
export function caps(id, other) {
  const a = map[id], b = other && map[other], parts = [0, 1].filter(k => a[k] && (!b || b[k])).map(k => b ? cap(a[k]) + ' ' + cap(b[k]) : cap(a[k]));
  return parts.join(' or ');
}
// the same in plain text, for lines that are not HTML
export const keyText = (id, other) => caps(id, other).replace(/<\/?kbd>/g, '').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
