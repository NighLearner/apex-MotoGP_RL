// Clips and photos of a replay, saved on the player's own device: nothing is uploaded. Only the 3D picture is kept (the
// screen's buttons are not on the game's canvas), with a small mark in a corner.
// A clip is H.264 in an MP4 file, encoded by the browser (WebCodecs) and put in the file by the few lines below, so no
// library is needed. A browser without WebCodecs H.264 records the same picture with MediaRecorder instead (webm or mp4,
// whichever it makes).
export const CLIP_MAX = 30, CLIP_FPS = 60;

export function drawMark(ctx, w, h) {
  const s = Math.max(11, Math.round(h * 0.024)), pad = Math.round(s * 1.1), dot = ' · f1.honkpop.com';
  ctx.save(); ctx.textBaseline = 'alphabetic'; ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = s * 0.4;
  ctx.font = `600 ${s}px Archivo, system-ui, sans-serif`; const w2 = ctx.measureText(dot).width;
  ctx.font = `800 ${s}px Archivo, system-ui, sans-serif`; const w1 = ctx.measureText('Browser GP').width;
  const x = w - pad - w1 - w2, y = h - pad;
  ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillText('Browser GP', x, y);
  ctx.font = `600 ${s}px Archivo, system-ui, sans-serif`; ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillText(dot, x + w1, y);
  ctx.restore();
}

// The last few files saved, for the checks (tools/checks/replay-check.mjs).
export const saved = [];
export function saveFile(blob, name) {
  saved.push({ name, type: blob.type, size: blob.size, blob }); if (saved.length > 3) saved.shift();
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none'; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const even = x => Math.max(2, Math.floor(x / 2) * 2);
// The clip's size: the screen's drawing size, no larger than 1920 x 1080.
export function clipSize(w, h) { const s = Math.min(1, 1920 / w, 1080 / h); return [even(w * s), even(h * s)]; }

// A recorder: add(source canvas, seconds since the start) for every frame, then finish() gives the file as a Blob.
// Returns null when the browser can record neither way.
export async function makeClip(w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { alpha: false });
  const draw = src => { ctx.drawImage(src, 0, 0, w, h); drawMark(ctx, w, h); };
  const bitrate = Math.round(Math.min(9e6, Math.max(2e6, w * h * 4.2)));
  if (typeof VideoEncoder === 'function' && typeof VideoFrame === 'function') {
    for (const codec of ['avc1.64002A', 'avc1.4D402A', 'avc1.42E02A']) {
      const cfg = { codec, width: w, height: h, bitrate, framerate: CLIP_FPS, latencyMode: 'quality', avc: { format: 'avc' } };
      let ok = false; try { ok = (await VideoEncoder.isConfigSupported(cfg)).supported; } catch { ok = false; }
      if (ok) return webCodecs(cfg, cv, draw);
    }
  }
  if (typeof MediaRecorder === 'function' && cv.captureStream) {
    const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
    if (type) return mediaRecorder(type, cv, draw, bitrate);
  }
  return null;
}

function webCodecs(cfg, cv, draw) {
  const chunks = []; let desc = null, err = null, n = 0;
  const enc = new VideoEncoder({
    output(c, meta) { const b = new Uint8Array(c.byteLength); c.copyTo(b); chunks.push({ b, ts: c.timestamp, key: c.type === 'key' }); if (meta && meta.decoderConfig && meta.decoderConfig.description) { const d = meta.decoderConfig.description; desc = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice(); } },
    error(e) { err = e; },
  });
  enc.configure(cfg);
  return {
    type: 'video/mp4', ext: 'mp4', width: cfg.width, height: cfg.height,
    // false when the frame was left out: the encoder is behind, and the frame before is shown a little longer
    add(src, t) {
      if (err || enc.state !== 'configured' || enc.encodeQueueSize > 6) return false;
      draw(src); const f = new VideoFrame(cv, { timestamp: Math.round(t * 1e6) });
      enc.encode(f, { keyFrame: n++ % (CLIP_FPS * 2) === 0 }); f.close(); return true;
    },
    async finish(end) {
      if (enc.state === 'configured') await enc.flush(); if (enc.state !== 'closed') enc.close();
      if (err) throw err; if (!chunks.length || !desc) throw new Error('nothing was recorded');
      return new Blob([mp4(chunks, desc, cfg.width, cfg.height, end)], { type: 'video/mp4' });
    },
    cancel() { if (enc.state !== 'closed') enc.close(); },
  };
}

function mediaRecorder(type, cv, draw, bitrate) {
  const stream = cv.captureStream(0), track = stream.getVideoTracks()[0], parts = [];
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitrate });
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  rec.start(1000);
  const base = type.split(';')[0];
  return {
    type: base, ext: base === 'video/mp4' ? 'mp4' : 'webm', width: cv.width, height: cv.height,
    add(src) { draw(src); track.requestFrame && track.requestFrame(); return true; },
    finish() { return new Promise(res => { rec.onstop = () => { track.stop(); res(new Blob(parts, { type: base })); }; rec.stop(); }); },
    cancel() { if (rec.state !== 'inactive') rec.stop(); track.stop(); },
  };
}

// ── MP4 file: one video track, every sample in one chunk after the header (the header first, so a player can start at once)
const TS = 90000;
const u32 = v => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255], u16 = v => [v >>> 8 & 255, v & 255];
const str = s => [...s].map(c => c.charCodeAt(0)), zeros = n => new Array(n).fill(0);
function box(type, ...parts) {
  let len = 8; for (const p of parts) len += p.length;
  const out = new Uint8Array(len); out.set(u32(len), 0); out.set(str(type), 4);
  let at = 8; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
const full = (type, v, flags, ...parts) => box(type, [v, ...u32(flags).slice(1)], ...parts);
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

// chunks: [{ b: Uint8Array, ts: microseconds, key }] in decoding order; desc: the avcC record from the encoder
export function mp4(chunks, desc, w, h, end) {
  const n = chunks.length, pts = chunks.map(c => Math.round(c.ts * TS / 1e6)), first = Math.min(...pts);
  for (let i = 0; i < n; i++) pts[i] -= first;
  // frames come out of the encoder in decoding order; when that differs from showing order, each frame's decoding time is
  // the showing times in order, moved earlier until no frame is shown before it is decoded
  const order = [...pts].sort((a, b) => a - b); let shift = 0;
  for (let i = 0; i < n; i++) shift = Math.max(shift, order[i] - pts[i]);
  const dts = order.map(v => v - shift), last = n > 1 ? Math.max(1, Math.round((order[n - 1] - order[0]) / (n - 1))) : Math.round(TS / 60);
  const durs = dts.map((v, i) => i < n - 1 ? dts[i + 1] - v : Math.max(1, end ? Math.round(end * TS) - first - order[n - 1] : last));
  const total = order[n - 1] + durs[n - 1], ms = Math.round(total * 1000 / TS);
  const stts = []; for (const d of durs) { const r = stts[stts.length - 1]; if (r && r[1] === d) r[0]++; else stts.push([1, d]); }
  const offs = pts.map((p, i) => p - dts[i]), reordered = offs.some(o => o !== 0);
  const keys = chunks.map((c, i) => c.key ? i + 1 : 0).filter(Boolean);
  const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff), box('avcC', desc));
  const stbl = off => box('stbl',
    full('stsd', 0, 0, u32(1), avc1),
    full('stts', 0, 0, u32(stts.length), stts.flatMap(([c, d]) => [...u32(c), ...u32(d)])),
    full('stss', 0, 0, u32(keys.length), keys.flatMap(u32)),
    ...(reordered ? [full('ctts', 0, 0, u32(n), offs.flatMap(o => [...u32(1), ...u32(o)]))] : []),
    full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
    full('stsz', 0, 0, u32(0), u32(n), chunks.flatMap(c => u32(c.b.length))),
    full('stco', 0, 0, u32(1), u32(off)));
  const moov = off => box('moov',
    full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(ms), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2)),
    box('trak',
      full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(ms), zeros(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(w * 65536), u32(h * 65536)),
      box('mdia',
        full('mdhd', 0, 0, u32(0), u32(0), u32(TS), u32(total), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), str('vide'), zeros(12), str('Browser GP\0')),
        box('minf',
          full('vmhd', 0, 1, zeros(8)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          stbl(off)))));
  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41'));
  let size = 0; for (const c of chunks) size += c.b.length;
  const head = moov(0).length, at = ftyp.length + head + 8, m = moov(at);
  const out = new Uint8Array(at + size); out.set(ftyp, 0); out.set(m, ftyp.length);
  out.set([...u32(size + 8), ...str('mdat')], ftyp.length + head);
  let p = at; for (const c of chunks) { out.set(c.b, p); p += c.b.length; }
  return out;
}
