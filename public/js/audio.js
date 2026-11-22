// Layered engine, wind and tyre sound built with Web Audio (no audio files).
let ctx, nodes, lastGear = 1, cut = 0;

export function init() {
  if (ctx) return;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    // engine: three oscillators through a distortion stage and a throttle-controlled filter
    const shaper = ctx.createWaveShaper(), curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) { const x = i / 256 - 1; curve[i] = Math.tanh(x * 3.2); }
    shaper.curve = curve;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5;
    const eg = ctx.createGain(); eg.gain.value = 0.2;
    const osc = [['sawtooth', 0.5], ['sawtooth', 0.32], ['square', 0.22], ['triangle', 0.3]].map(([type, g]) => {
      const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; og.gain.value = g; o.connect(og); og.connect(shaper); o.start(); return o;
    });
    shaper.connect(lp); lp.connect(eg); eg.connect(master);
    // noise source for wind, intake hiss and tyre squeal
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.start();
    const band = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; src.connect(b); b.connect(g); g.connect(master); return { b, g }; };
    nodes = { master, osc, lp, eg, wind: band('lowpass', 500, 0.5), hiss: band('bandpass', 4200, 1.2), squeal: band('bandpass', 1900, 9) };
  } catch { ctx = null; }
}

export function update(c, dt, on) {
  if (!ctx || !nodes) return;
  if (ctx.state === 'suspended') ctx.resume();
  const t = ctx.currentTime, set = (p, v, k = 0.03) => p.setTargetAtTime(v, t, k);
  set(nodes.master.gain, on ? 0.5 : 0, 0.05);
  if (c.gear !== lastGear) { lastGear = c.gear; cut = 0.07; }   // ignition cut on a gear change
  cut = Math.max(0, cut - dt);
  const thr = c.thr || 0, sp = Math.abs(c.v), f = c.rpm / 60 * 1.5;   // 3 firing pulses per turn, halved for a deeper note
  nodes.osc[0].frequency.setTargetAtTime(f, t, 0.02);
  nodes.osc[1].frequency.setTargetAtTime(f * 2.01, t, 0.02);
  nodes.osc[2].frequency.setTargetAtTime(f * 0.5, t, 0.02);
  nodes.osc[3].frequency.setTargetAtTime(f * 3, t, 0.02);
  set(nodes.lp.frequency, 600 + c.rpm * 0.16 + thr * 2600);
  set(nodes.eg.gain, cut > 0 ? 0.03 : 0.07 + thr * 0.16 + (c.rpm / 12500) * 0.05, 0.015);
  set(nodes.wind.g.gain, Math.min(0.5, sp / 95 * sp / 95 * 0.45), 0.1);
  set(nodes.wind.b.frequency, 300 + sp * 9, 0.1);
  set(nodes.hiss.g.gain, thr * (c.rpm / 12500) * 0.05, 0.05);
  const slip = Math.max(0, (c.slip || 0) - 0.98), offT = c.off && sp > 6 ? 0.25 : 0;
  set(nodes.squeal.g.gain, Math.min(0.22, slip * 0.9) * (sp > 12 ? 1 : 0) + offT * 0.2, 0.06);
  set(nodes.squeal.b.frequency, offT ? 500 : 1700 + sp * 6, 0.1);
  nodes.squeal.b.Q.value = offT ? 0.8 : 9;
}
export function silence() { if (ctx && nodes) nodes.master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }
