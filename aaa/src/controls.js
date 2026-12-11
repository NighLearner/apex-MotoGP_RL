// The controls tester, opened from the Keyboard / Controller / Touch chip in the menu bar: a drawn keyboard with what each
// key does in the game (the player's own keys), a controller, and the touch buttons of a phone or tablet. Whatever is
// pressed lights up, so a player can see that their keyboard, pad or screen reaches the game before a race.
import { PADS, TAPS } from './touch.js';

// a 60 % keyboard as rows of [code, width in key widths]; the arrow keys are drawn as their own block
const ROWS = [
  [['Escape', 1.25], ...'1234567890'.split('').map(d => ['Digit' + d, 1]), ['Minus', 1], ['Equal', 1], ['Backspace', 1.75]],
  [['Tab', 1.5], ...'QWERTYUIOP'.split('').map(c => ['Key' + c, 1]), ['BracketLeft', 1], ['BracketRight', 1], ['Backslash', 1.5]],
  [['CapsLock', 1.75], ...'ASDFGHJKL'.split('').map(c => ['Key' + c, 1]), ['Semicolon', 1], ['Quote', 1], ['Enter', 2.25]],
  [['ShiftLeft', 2.25], ...'ZXCVBNM'.split('').map(c => ['Key' + c, 1]), ['Comma', 1], ['Period', 1], ['Slash', 1], ['ShiftRight', 2.75]],
  [['ControlLeft', 1.5], ['MetaLeft', 1.25], ['AltLeft', 1.25], ['Space', 6.25], ['AltRight', 1.25], ['MetaRight', 1.25], ['ControlRight', 1.5]]
];
const ARROWS = [['', 1], ['ArrowUp', 1], ['', 1], ['ArrowLeft', 1], ['ArrowDown', 1], ['ArrowRight', 1]];
const SHORT = { accel: 'Throttle', brake: 'Brake', left: 'Steer left', right: 'Steer right', reset: 'Back on road', camera: 'Camera', map: 'Track map', sound: 'Sound', line: 'Racing line', back: 'Look back' };
const BUILT = { Escape: 'Pause', Enter: 'Select', KeyP: 'Auto drive' }; // keys the game keeps for itself
const FACE = { Escape: 'Esc', Backspace: '⌫', Tab: 'Tab', CapsLock: 'Caps', Enter: 'Enter', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', MetaLeft: '⌘', MetaRight: '⌘', AltLeft: 'Alt', AltRight: 'Alt', Space: '' };

// the controller: the shapes of the race screen's small picture (#padView), drawn large, with what each control does
const PAD_SVG = `<svg viewBox="0 0 150 100" aria-hidden="true">
  <rect class="t" x="16" y="3" width="26" height="15" rx="3"/><rect id="cvLT" class="fill" x="16" y="18" width="26" height="0" rx="3"/>
  <rect class="t" x="108" y="3" width="26" height="15" rx="3"/><rect id="cvRT" class="fill" x="108" y="18" width="26" height="0" rx="3"/>
  <rect id="cvLB" class="b" x="16" y="21" width="26" height="5" rx="2.5"/><rect id="cvRB" class="b" x="108" y="21" width="26" height="5" rx="2.5"/>
  <path class="body" d="M34 29h82c14 0 21 9 24 24l5 27c2 12-10 18-18 9l-12-14H35L23 89c-8 9-20 3-18-9l5-27c3-15 10-24 24-24z"/>
  <circle class="ring" cx="40" cy="47" r="11"/><circle id="cvLS" class="stick" cx="40" cy="47" r="5.5"/>
  <circle class="ring" cx="93" cy="66" r="11"/><circle id="cvRS" class="stick" cx="93" cy="66" r="5.5"/>
  <rect id="cvUp" class="b" x="54.5" y="55" width="7" height="8" rx="1.5"/><rect id="cvDown" class="b" x="54.5" y="69" width="7" height="8" rx="1.5"/><rect id="cvLeft" class="b" x="46.5" y="62.5" width="8" height="7" rx="1.5"/><rect id="cvRight" class="b" x="61.5" y="62.5" width="8" height="7" rx="1.5"/>
  <rect id="cvBack" class="b" x="62" y="42" width="9" height="5" rx="2.5"/><rect id="cvStart" class="b" x="79" y="42" width="9" height="5" rx="2.5"/>
  <circle id="cvY" class="b" cx="112" cy="37" r="5"/><circle id="cvA" class="b" cx="112" cy="57" r="5"/><circle id="cvX" class="b" cx="102" cy="47" r="5"/><circle id="cvB" class="b" cx="122" cy="47" r="5"/>
  <text x="112" y="39" class="l">Y</text><text x="112" y="59" class="l">A</text><text x="102" y="49" class="l">X</text><text x="122" y="49" class="l">B</text>
</svg>`;
const BTN = { 0: 'cvA', 1: 'cvB', 2: 'cvX', 3: 'cvY', 4: 'cvLB', 5: 'cvRB', 8: 'cvBack', 9: 'cvStart', 12: 'cvUp', 13: 'cvDown', 14: 'cvLeft', 15: 'cvRight' };
// [row id, control, what it does, is it in use: (pad) => bool]
const PAD_ROWS = [
  ['rt', 'Right trigger', 'Throttle', p => val(p, 7) > 0.05],
  ['lt', 'Left trigger', 'Brake, and reverse when stopped', p => val(p, 6) > 0.05],
  ['ls', 'Left stick', 'Steer', p => Math.abs(p.axes[0] || 0) > 0.15],
  ['a', 'A / Cross', 'Select', p => on(p, 0)],
  ['b', 'B / Circle', 'Back', p => on(p, 1)],
  ['y', 'Y / Triangle', 'Next camera', p => on(p, 3)],
  ['back', 'Back / Share', 'Back on the road', p => on(p, 8)],
  ['start', 'Start / Options', 'Pause', p => on(p, 9)],
  ['dpad', 'D-pad', 'Move in the menus', p => [12, 13, 14, 15].some(i => on(p, i))]
];
const on = (p, i) => !!(p.buttons[i] && p.buttons[i].pressed);
const val = (p, i) => (p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0);

export function makeControls({ $, padNow, pad, PHONE, openKeys, ACTIONS, keysOf, label, getState, show }) {
  const root = $('s-controls');
  root.innerHTML = `<h2>Controls</h2>
    <nav class="ctTabs" aria-label="Kind of controls"><button data-tab="keys">Keyboard</button><button data-tab="pad">Controller</button><button data-tab="touch">Touch</button></nav>
    <div class="ctPage" data-page="keys"><div class="ctKb"><div class="ctMain"></div><div class="ctArrows"></div></div>
      <p class="ctSay" id="ctKeySay">Press a key: it lights up here.</p><div class="list tight"><button id="ctChange"><b>Change keys</b></button></div></div>
    <div class="ctPage" data-page="pad"><div class="ctPad">${PAD_SVG}<div><p class="ctSay" id="ctPadSay"></p><ul class="ctList">${PAD_ROWS.map(r => `<li data-r="${r[0]}"><b>${r[1]}</b><span>${r[2]}</span></li>`).join('')}</ul>
      <div class="ctBars"><label>Steering<i><u id="ctSteer"></u></i></label><label>Throttle<i><u id="ctGas"></u></i></label><label>Brake<i><u id="ctBrk"></u></i></label></div></div></div></div>
    <div class="ctPage" data-page="touch"><div class="ctPhone"><div class="ctScreen">
      <div class="tGroup left">${PADS.slice(0, 2).map(p => `<i class="${p[0]}" data-name="${p[2]}">${p[3]}</i>`).join('')}</div>
      <div class="tGroup right">${PADS.slice(2).map(p => `<i class="${p[0]}" data-name="${p[2]}">${p[3]}</i>`).join('')}</div>
      <div class="tTop">${TAPS.map(p => `<i class="${p[0]}" data-name="${p[2]}">${p[3]}</i>`).join('')}</div></div></div>
      <p class="ctSay" id="ctTouchSay">On a phone or tablet these buttons appear by themselves. Try them here: tap or click.</p></div>`;

  // the keyboard, drawn again whenever it is opened (the player may have changed their keys)
  const does = () => { const m = {}; for (const [code, what] of Object.entries(BUILT)) m[code] = what; for (const [id] of ACTIONS) for (const c of keysOf(id)) if (c) m[c] = SHORT[id] || id; return m; };
  const keyHtml = (code, w, m) => !code ? `<i class="gap" style="--w:${w}"></i>` : `<i data-code="${code}" class="${m[code] ? 'bound' + (BUILT[code] ? ' kept' : '') : ''}" style="--w:${w}"><b>${code in FACE ? FACE[code] : label(code)}</b>${m[code] ? `<em>${m[code]}</em>` : ''}</i>`;
  function drawKeys() {
    const m = does();
    root.querySelector('.ctMain').innerHTML = ROWS.map(r => `<div class="ctRow">${r.map(([c, w]) => keyHtml(c, w, m)).join('')}</div>`).join('');
    root.querySelector('.ctArrows').innerHTML = `<div class="ctRow">${ARROWS.slice(0, 3).map(([c, w]) => keyHtml(c, w, m)).join('')}</div><div class="ctRow">${ARROWS.slice(3).map(([c, w]) => keyHtml(c, w, m)).join('')}</div>`;
  }
  const held = new Set();
  const lit = code => { const el = root.querySelector(`.ctKb [data-code="${code}"]`); if (el) el.classList.toggle('on', held.has(code)); };
  addEventListener('keydown', e => {
    if (getState() !== 'controls') return;
    held.add(e.code); lit(e.code);
    const m = does(); $('ctKeySay').innerHTML = `<b>${e.code in FACE && FACE[e.code] ? FACE[e.code] : label(e.code) || e.code}</b> ${m[e.code] ? '· ' + m[e.code] : '· not used in a race'}`;
    if (page !== 'keys' && !/^(Arrow|Enter|Escape|Tab)/.test(e.code)) tab('keys'); // typing on the keyboard while another page is open shows the keyboard
  }, true);
  addEventListener('keyup', e => { held.delete(e.code); lit(e.code); }, true);
  addEventListener('blur', () => { held.clear(); for (const el of root.querySelectorAll('.ctKb .on')) el.classList.remove('on'); });
  $('ctChange').onclick = () => { $('s-keys').dataset.back = 'controls'; openKeys(); };

  // the touch buttons: pressed with a finger or the mouse
  for (const b of root.querySelectorAll('.ctScreen i')) {
    const up = () => b.classList.remove('on');
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.classList.add('on'); $('ctTouchSay').innerHTML = `<b>${b.dataset.name}</b> · works`; try { b.setPointerCapture(e.pointerId); } catch { /* the press still lights */ } });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) b.addEventListener(t, up);
  }

  // the controller, read every frame while the page is up
  let raf = 0;
  function frame() {
    raf = 0; if (getState() !== 'controls') return;
    const p = padNow();
    $('ctPadSay').innerHTML = p ? `<b>${(p.id || 'Controller').replace(/\s*\(.*$/, '')}</b> · press the buttons and triggers. LB and RB turn the page; hold B to go back.` : 'Press any button on your controller. If nothing lights up, plug it in or pair it, then press a button again.';
    for (const [i, id] of Object.entries(BTN)) $(id).classList.toggle('on', !!(p && on(p, +i)));
    const trig = (id, v) => { const el = $(id); el.setAttribute('y', (18 - 15 * v).toFixed(1)); el.setAttribute('height', (15 * v).toFixed(1)); };
    trig('cvLT', p ? val(p, 6) : 0); trig('cvRT', p ? val(p, 7) : 0);
    const stick = (id, cx, cy, x, y) => { const el = $(id); el.setAttribute('cx', (cx + 6 * (x || 0)).toFixed(1)); el.setAttribute('cy', (cy + 6 * (y || 0)).toFixed(1)); };
    stick('cvLS', 40, 47, p && p.axes[0], p && p.axes[1]); stick('cvRS', 93, 66, p && p.axes[2], p && p.axes[3]);
    for (const [id, , , use] of PAD_ROWS) root.querySelector(`.ctList [data-r="${id}"]`).classList.toggle('on', !!(p && use(p)));
    const s = p ? Math.max(-1, Math.min(1, p.axes[0] || 0)) : 0, sv = $('ctSteer');
    sv.style.left = (50 + Math.min(0, s) * 50) + '%'; sv.style.width = Math.abs(s) * 50 + '%';
    $('ctGas').style.width = (p ? val(p, 7) : 0) * 100 + '%'; $('ctBrk').style.width = (p ? val(p, 6) : 0) * 100 + '%';
    raf = requestAnimationFrame(frame);
  }

  let page = 'keys';
  function tab(name) {
    page = name;
    for (const b of root.querySelectorAll('.ctTabs button')) b.classList.toggle('sel', b.dataset.tab === name);
    for (const el of root.querySelectorAll('.ctPage')) el.classList.toggle('hidden', el.dataset.page !== name);
  }
  root.querySelector('.ctTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { tab(b.dataset.tab); b.focus(); } });
  root.querySelector('.ctTabs').addEventListener('focusin', e => { const b = e.target.closest('button'); if (b) tab(b.dataset.tab); }); // arrow keys along the tabs turn the pages

  return {
    open(name) {
      drawKeys(); tab(name || (PHONE ? 'touch' : pad.used ? 'pad' : 'keys'));
      show('controls'); root.querySelector('.ctTabs .sel').focus();
      if (!raf) raf = requestAnimationFrame(frame);
    },
    tab, frame, get page() { return page; },
    step(d) { const all = ['keys', 'pad', 'touch'], n = all[(all.indexOf(page) + d + 3) % 3]; tab(n); root.querySelector(`.ctTabs [data-tab=${n}]`).focus(); }
  };
}
