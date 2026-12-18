# A preview of sky pictures through the game's own brightness curve (ACES filmic at exposure 0.78, as three.js does it),
# without loading the game. For each sky: where the sun is, how bright the open sky is, and the strip of sky a driver sees
# (from the horizon up to 55 degrees), shown at the strength that puts its open sky at the real game's sky brightness.
#   python3.13 -I preview.py <folder of .hdr> <out.jpg>
import sys, os, subprocess, numpy as np
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]
EXPOSURE, TARGET = 0.78, 0.50   # the game's exposure; the real game's upper sky is about this bright on screen (linear light)

def load(path):
    w, h = map(int, subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip().split(','))
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-pix_fmt', 'gbrpf32le', '-f', 'rawvideo', '-'], capture_output=True).stdout
    a = np.frombuffer(raw, np.float32).reshape(3, h, w); return np.stack([a[2], a[0], a[1]], -1)  # planes come as G, B, R

def aces(c):  # three.js ACESFilmicToneMapping
    c = c * (EXPOSURE / 0.6)
    m1 = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]]); m2 = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]])
    v = c @ m1.T; v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); return np.clip(v @ m2.T, 0, 1)

srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(np.maximum(v, 1e-9), 1 / 2.4) - 0.055)
lum = lambda v: v @ np.array([0.2126, 0.7152, 0.0722])
font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 22); rows = []
for f in sorted(os.listdir(src)):
    if not f.endswith('.hdr'): continue
    im = load(src + '/' + f); h, w, _ = im.shape
    L = lum(im); y, x = np.unravel_index(np.argmax(L), L.shape); sun_el = 90 - (y + 0.5) / h * 180
    r0, r1 = int(h * (90 - 55) / 180), int(h * (90 - 20) / 180)            # the band from 20 to 55 degrees up
    band = im[r0:r1]; away = np.roll(band, w // 2 - x, axis=1)[:, : w // 4]  # the quarter of it furthest from the sun
    sky = np.median(away.reshape(-1, 3), 0); sat = (sky.max() - sky.min()) / sky.max()
    # the strength at which that open sky reaches the target brightness on screen
    ks = np.linspace(0.02, 9, 900); k = ks[np.argmin([abs(lum(aces(sky[None] * q))[0] - TARGET) for q in ks])]
    strip = im[int(h * (90 - 55) / 180): int(h * 0.5) + 8]                   # horizon to 55 degrees up, all the way round
    strip = np.roll(strip, w // 2 - x, axis=1)                               # the sun in the middle
    pic = Image.fromarray((srgb(aces(strip * k)) * 255).astype(np.uint8)).resize((1600, 300), Image.LANCZOS)
    shown = (srgb(aces(sky[None] * k))[0] * 255).astype(int)
    rows.append((f[:-4], sun_el, sky, sat, k, shown, pic))
    print(f'{f[:-4]:42s} sun {sun_el:4.0f} deg up | open sky {sky.round(2)} | colour {sat:.2f} | strength {k:.2f} -> on screen {tuple(int(v) for v in shown)}')
sheet = Image.new('RGB', (1620, len(rows) * 340 + 10), (18, 18, 22)); d = ImageDraw.Draw(sheet)
for i, (name, el, sky, sat, k, shown, pic) in enumerate(rows):
    d.text((14, 12 + i * 340), f'{name}   sun {el:.0f} deg up   shown at strength {k:.2f}   open sky on screen {tuple(int(v) for v in shown)}', font=font, fill=(244, 243, 239)); sheet.paste(pic, (10, 42 + i * 340))
sheet.save(out, quality=88); print('real game: upper sky (144, 193, 221), near the horizon (156, 171, 173)')
