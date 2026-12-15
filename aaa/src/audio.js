// Engine = a real recording, looped. Wind, tyres and kerbs are made in code.
let ctx, master, eng, on = true, radioBus, duck = 1, radioUntil = 0;
const clips = {};
const noiseBuf = c => { const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; };

export function start() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.0;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; master.connect(comp).connect(ctx.destination);
  // engine: a looped recording of a real 2005 V10 F1 car, played faster or slower with the revs
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
  const eg = ctx.createGain(); eg.gain.value = 0; lp.connect(eg).connect(master);
  const voices = [];
  fetch('/sound/engine_v10.wav').then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(buf => {
    for (const [det, gain, at] of [[1, 0.6, 0], [1.004, 0.4, 0.47], [0.5, 0.3, 0.2]]) { // two close copies for body, one an octave down for weight
      const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = buf; src.loop = true; g.gain.value = gain; src.connect(g).connect(lp); src.start(0, at * buf.duration); voices.push({ src, det });
    }
  });
  const nz = (freq, q) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf(ctx); s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(master); s.start(); return { f, g }; };
  const kerbO = ctx.createOscillator(), kerbG = ctx.createGain(); kerbO.type = 'square'; kerbG.gain.value = 0; kerbO.connect(kerbG).connect(master); kerbO.start();
  // team radio: narrow band, a little grit, squeezed hard, like a real pit-to-car link
  radioBus = ctx.createGain(); radioBus.gain.value = 1.5;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 420;
  const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 3100;
  const grit = ctx.createWaveShaper(), gc = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; gc[i] = Math.tanh(x * 3.2) * 0.8; } grit.curve = gc;
  const rc = ctx.createDynamicsCompressor(); rc.threshold.value = -28; rc.ratio.value = 12; rc.attack.value = 0.002; rc.release.value = 0.12;
  radioBus.connect(hp).connect(lo).connect(grit).connect(rc).connect(ctx.destination);
  // lines.json lists the radio messages that have a recorded clip beside it (key.wav). None is recorded yet, so the
  // list is empty: every listed clip that is missing costs a request to the server. The lines to record are in lines.script.json.
  fetch('/sound/radio/lines.json').then(r => r.json()).then(lines => { for (const key in lines) fetch('/sound/radio/' + key + '.wav').then(r => r.ok ? r.arrayBuffer() : null).then(b => b && ctx.decodeAudioData(b)).then(buf => { if (buf) clips[key] = { buf, text: lines[key] }; }).catch(() => {}); });
  eng = { voices, lp, eg, wind: nz(500, 0.5), tyre: nz(1250, 5), dirt: nz(220, 0.8), intake: nz(2400, 1.2), kerbO, kerbG };
}
export function setOn(v) { on = v; if(!on)stopEngineer(); }
// Play one radio message. Returns its text (for the caption), or null if the radio is busy or the clip is missing.
export function radio(prefix, urgent) {
  if (!ctx || !on) return null;
  const now = ctx.currentTime; if (now < radioUntil && !urgent) return null;
  const keys = Object.keys(clips).filter(k => k.startsWith(prefix)); if (!keys.length) return null;
  const c = clips[keys[Math.floor(Math.random() * keys.length)]], t0 = now + 0.05, len = c.buf.duration;
  const beep = (at, f) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.25, at + 0.01); g.gain.setValueAtTime(0.25, at + 0.09); g.gain.linearRampToValueAtTime(0, at + 0.11); o.connect(g).connect(radioBus); o.start(at); o.stop(at + 0.12); };
  beep(t0, 1250);
  const src = ctx.createBufferSource(); src.buffer = c.buf; src.connect(radioBus); src.start(t0 + 0.2);
  const hiss = ctx.createBufferSource(), hg = ctx.createGain(); hiss.buffer = noiseBuf(ctx); hiss.loop = true; hg.gain.value = 0.035; hiss.connect(hg).connect(radioBus); hiss.start(t0); hiss.stop(t0 + 0.3 + len);
  beep(t0 + 0.28 + len, 900);
  radioUntil = t0 + len + 0.6;
  return { text: c.text, seconds: len + 0.6 };
}
export function update(c, dt) {
  if (!ctx) return;
  const t = ctx.currentTime, sp = Math.hypot(c.vx, c.vy), set = (p, v, k = 0.04) => p.setTargetAtTime(v, t, k);
  duck += ((t < radioUntil ? 0.4 : 1) - duck) * Math.min(1, dt * 6); // engine dips under the radio
  set(master.gain, on ? 0.5 * duck : 0, 0.08);
  const load = c.shiftT > 0 ? 0 : c.thr, rate = 0.5 + (c.rpm - 4000) / 8500 * 1.05; // the loop was recorded at about 640 Hz
  for (const v of eng.voices) set(v.src.playbackRate, rate * v.det, 0.03);
  set(eng.lp.frequency, 1500 + load * 9000 + c.rpm * 0.15, 0.05);
  set(eng.eg.gain, 0.22 + load * 0.55, 0.035);
  set(eng.intake.g.gain, load * 0.05 * (c.rpm / 12500), 0.05);
  set(eng.wind.g.gain, Math.min(0.5, sp * sp * 4.5e-5), 0.1); set(eng.wind.f.frequency, 350 + sp * 9, 0.1);
  const slip = Math.max(c.slipF, c.slipR);
  set(eng.tyre.g.gain, c.off ? 0 : Math.min(0.3, Math.max(0, slip - 0.8) * 0.5) * Math.min(1, sp / 15), 0.05);
  set(eng.tyre.f.frequency, 1000 + sp * 6, 0.1);
  set(eng.dirt.g.gain, c.off ? Math.min(0.6, sp / 30) : 0, 0.05);
  set(eng.kerbG.gain, c.kerb && !c.off ? 0.1 : 0, 0.015); set(eng.kerbO.frequency, Math.max(20, sp * 0.9), 0.02);
}
// silence between sessions and while paused; update() brings the level back
export function quiet() { if (ctx) master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }
export function beep(freq, len) {
  if (!ctx || !on) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.1, t + 0.01); g.gain.setValueAtTime(0.1, t + len); g.gain.linearRampToValueAtTime(0, t + len + 0.04);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.06);
}

// Prefer an installed English voice. Captions remain available with sound
// off or when the browser has no local voice or won't play speech.
let speaking;
export function stopEngineer(){
  if(speaking){speaking=null;window.speechSynthesis.cancel();}
}
export function engineer(text){
  if(!on || !ctx || !window.speechSynthesis || !window.SpeechSynthesisUtterance)return;
  const voice=window.speechSynthesis.getVoices().find(v=>v.localService && /^en[-_]/i.test(v.lang));
  if(!voice)return;
  stopEngineer();
  const line=new SpeechSynthesisUtterance(text);
  line.voice=voice;line.lang=voice.lang;line.rate=1.05;
  line.onend=line.onerror=()=>{if(speaking===line)speaking=null;};
  speaking=line;
  radioUntil=ctx.currentTime+2.8;
  window.speechSynthesis.speak(line);
}
