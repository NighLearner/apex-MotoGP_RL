# The part of the sky a driver actually sees is low: from the horizon to about 25 degrees up. For each sky: the strength
# that puts the band from 8 to 25 degrees (away from the sun) at the real game's sky brightness, and what colour the
# band and the horizon then show on screen.
import sys, os, subprocess, numpy as np
src = sys.argv[1]; EXPOSURE = 0.78
def load(path):
    w, h = map(int, subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip().split(','))
    a = np.frombuffer(subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-pix_fmt', 'gbrpf32le', '-f', 'rawvideo', '-'], capture_output=True).stdout, np.float32).reshape(3, h, w); return np.stack([a[2], a[0], a[1]], -1)
def aces(c):
    c = c * (EXPOSURE / 0.6)
    m1 = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]]); m2 = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]])
    v = c @ m1.T; v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); return np.clip(v @ m2.T, 0, 1)
srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(np.maximum(v, 1e-9), 1 / 2.4) - 0.055)
lum = lambda v: v @ np.array([0.2126, 0.7152, 0.0722]); show = lambda c: tuple(int(v) for v in (srgb(aces(c[None]))[0] * 255))
for f in sorted(os.listdir(src)):
    if not f.endswith('.hdr'): continue
    im = load(src + '/' + f); h, w, _ = im.shape; L = lum(im); y, x = np.unravel_index(np.argmax(L), L.shape)
    row = lambda e: int(h * (90 - e) / 180); away = np.roll(im, w // 2 - x, axis=1); away = np.concatenate([away[:, : w // 3], away[:, 2 * w // 3:]], 1)  # more than 60 degrees round from the sun
    band = np.median(away[row(25): row(8)].reshape(-1, 3), 0); hor = np.median(away[row(5): row(1)].reshape(-1, 3), 0); high = np.median(away[row(50): row(30)].reshape(-1, 3), 0)
    ks = np.linspace(0.02, 9, 900); k = ks[np.argmin([abs(lum(aces(band[None] * q))[0] - 0.50) for q in ks])]
    print(f'{f[:-4]:40s} strength {k:4.2f} | 8-25 deg up {show(band * k)} | horizon {show(hor * k)} | 30-50 deg up {show(high * k)}')
print('real game: sky at the top of the picture (144, 193, 221), near the horizon (156, 171, 173)')
