# For each sky picture: how much light the sky alone gives the ground (the sun's own disc left out), next to the sky the
# game uses today, and the colour of the sky just above the horizon (for the haze, which must match it).
import sys, os, subprocess, numpy as np
src = sys.argv[1]
def load(path):
    w, h = map(int, subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip().split(','))
    a = np.frombuffer(subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-pix_fmt', 'gbrpf32le', '-f', 'rawvideo', '-'], capture_output=True).stdout, np.float32).reshape(3, h, w); return np.stack([a[2], a[0], a[1]], -1)
lum = lambda v: v @ np.array([0.2126, 0.7152, 0.0722]); res = {}
for f in sorted(os.listdir(src)):
    if not f.endswith('.hdr'): continue
    im = load(src + '/' + f); h, w, _ = im.shape; el = (90 - (np.arange(h) + 0.5) / h * 180) * np.pi / 180
    up = el > 0; wgt = (np.cos(el) * np.sin(el))[:, None] * up[:, None]          # light falling on flat ground, by how high in the sky it comes from
    L = lum(im); y, x = np.unravel_index(np.argmax(L), L.shape)
    yy, xx = np.mgrid[0:h, 0:w]; dx = np.minimum(np.abs(xx - x), w - np.abs(xx - x)) * np.cos(el)[:, None]; near = (dx ** 2 + (yy - y) ** 2) < (h * 6 / 180) ** 2  # within 6 degrees of the sun
    amb = (im * (wgt * ~near)[..., None]).sum((0, 1)) / wgt.sum() / w * w; sunE = (L * wgt * near).sum() / wgt.sum()
    hor = np.median(im[int(h * (90 - 5) / 180): int(h * (90 - 1) / 180)].reshape(-1, 3), 0)
    res[f[:-4]] = (lum(amb), amb, sunE, hor)
base = res['kloofendal_48d_partly_cloudy_puresky'][0]
for n, (a, amb, s, hor) in res.items(): print(f'{n:42s} sky light {a / base:5.2f} x today | sky colour {np.round(amb / amb.max(), 2)} | sun disc in the file {s / base:6.1f} x | horizon {np.round(hor, 2)}')
