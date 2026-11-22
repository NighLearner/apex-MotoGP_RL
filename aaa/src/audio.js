// Engine = a real recording, looped. Wind, tyres and kerbs are made in code.
let ctx, master, eng, on = true;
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
  eng = { voices, lp, eg, wind: nz(500, 0.5), tyre: nz(1250, 5), dirt: nz(220, 0.8), intake: nz(2400, 1.2), kerbO, kerbG };
}
export function setOn(v) { on = v; }
export function update(c, dt) {
  if (!ctx) return;
  const t = ctx.currentTime, sp = Math.hypot(c.vx, c.vy), set = (p, v, k = 0.04) => p.setTargetAtTime(v, t, k);
  set(master.gain, on ? 0.5 : 0, 0.08);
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
