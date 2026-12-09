# A half-size copy of the sky picture that keeps its light: every 2 x 2 block becomes its plain average, in real light
# values, so the sun's few very bright pixels keep all their energy (a picture tool that clips them changes the
# game's light and shadows).   /opt/homebrew/bin/python3.13 tools/textures/sky-half.py public/assets/sky/sky_2k.hdr public/assets/sky/sky_1k.hdr
import sys, subprocess, re, numpy as np
src, out = sys.argv[1], sys.argv[2]
info = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip()
w, h = map(int, info.split(','))
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-f', 'rawvideo', '-pix_fmt', 'gbrpf32le', '-'], capture_output=True).stdout
g, b, r = np.frombuffer(raw, dtype='<f4').reshape(3, h, w)
rgb = np.stack([r, g, b], axis=-1).astype(np.float64)
half = rgb.reshape(h // 2, 2, w // 2, 2, 3).mean(axis=(1, 3))
print('brightest pixel: full %.0f, half %.0f; total light: full %.4g, half x4 %.4g' % (rgb.max(), half.max(), rgb.sum(), half.sum() * 4))
# Radiance RGBE, written flat (no run-length coding): mantissas 0..255 and a shared exponent per pixel
m = half.max(axis=-1); e = np.where(m > 1e-32, np.floor(np.log2(np.maximum(m, 1e-32))) + 1, 0)
scale = np.where(m > 1e-32, 256.0 / np.exp2(e), 0)[..., None]
px = np.concatenate([np.clip(np.floor(half * scale), 0, 255), (np.where(m > 1e-32, e + 128, 0))[..., None]], axis=-1).astype(np.uint8)
with open(out, 'wb') as f:
    f.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n' % (h // 2, w // 2)); f.write(px.tobytes())
print('wrote', out, px.shape)
