// All sound is made in code: engine, wind, tyres and kerbs.
let ctx, master, eng, on = true;
const noiseBuf = c => { const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; };

export function start() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.0;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; master.connect(comp).connect(ctx.destination);
  const shape = ctx.createWaveShaper(), curve = new Float32Array(512); for (let i = 0; i < 512; i++) { const x = i / 255.5 - 1; curve[i] = Math.tanh(x * 2.6); } shape.curve = curve;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9;
  const peak = ctx.createBiquadFilter(); peak.type = 'peaking'; peak.gain.value = 9; peak.Q.value = 2.2;
  const eg = ctx.createGain(); eg.gain.value = 0;
  shape.connect(lp).connect(peak).connect(eg).connect(master);
  const voices = [[0.5, 'sawtooth', 0.5, -4], [1, 'sawtooth', 0.55, 3], [1.5, 'sawtooth', 0.22, 6], [2, 'square', 0.16, -7], [3, 'sawtooth', 0.08, 5]].map(([mul, type, gain, det]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.detune.value = det; g.gain.value = gain; o.connect(g).connect(shape); o.start(); return { o, mul };
  });
  const nz = (freq, q) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf(ctx); s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(master); s.start(); return { f, g }; };
  const kerbO = ctx.createOscillator(), kerbG = ctx.createGain(); kerbO.type = 'square'; kerbG.gain.value = 0; kerbO.connect(kerbG).connect(master); kerbO.start();
  eng = { voices, lp, peak, eg, wind: nz(500, 0.5), tyre: nz(1250, 5), dirt: nz(220, 0.8), intake: nz(2400, 1.2), kerbO, kerbG };
}
export function setOn(v) { on = v; }
export function update(c, dt) {
  if (!ctx) return;
  const t = ctx.currentTime, sp = Math.hypot(c.vx, c.vy), set = (p, v, k = 0.04) => p.setTargetAtTime(v, t, k);
  set(master.gain, on ? 0.5 : 0, 0.08);
  const f0 = c.rpm / 60 * 3, load = c.shiftT > 0 ? 0 : c.thr;
  for (const v of eng.voices) set(v.o.frequency, f0 * v.mul, 0.025);
  set(eng.lp.frequency, 700 + load * 5200 + c.rpm * 0.12, 0.05); set(eng.peak.frequency, f0 * 2, 0.03);
  set(eng.eg.gain, 0.16 + load * 0.3 + (c.rpm / 12500) * 0.08, 0.03);
  set(eng.intake.g.gain, load * 0.05 * (c.rpm / 12500), 0.05);
  set(eng.wind.g.gain, Math.min(0.5, sp * sp * 4.5e-5), 0.1); set(eng.wind.f.frequency, 350 + sp * 9, 0.1);
  const slip = Math.max(c.slipF, c.slipR);
  set(eng.tyre.g.gain, c.off ? 0 : Math.min(0.3, Math.max(0, slip - 0.8) * 0.5) * Math.min(1, sp / 15), 0.05);
  set(eng.tyre.f.frequency, 1000 + sp * 6, 0.1);
  set(eng.dirt.g.gain, c.off ? Math.min(0.6, sp / 30) : 0, 0.05);
  set(eng.kerbG.gain, c.kerb && !c.off ? 0.1 : 0, 0.015); set(eng.kerbO.frequency, Math.max(20, sp * 0.9), 0.02);
}
