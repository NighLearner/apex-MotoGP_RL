# The colour of the grass round the track, from the aerial photo: a small smooth picture the game tints its grass with.
#   python grass_map.py monza   (needs cache/ground/<id>-track.json from export-track.mjs)
# Only lit grass is read: tree tops, their shadows, roads, roofs and painted run-off are left out, and their cells take
# the colour of the grass nearest to them (the game draws its own trees and shadows). The picture reaches REACH metres
# from the road and fades out over the last FADE metres, so there is no step where it ends.
# Writes public/circuits/ground/<id>-grass.webp and the box it covers into traced/<id>.json (sides.grass).
# The photo sampler (agea.py) reads the cached AGEA 2024 tiles: AGEA's licence must be confirmed before anything made
# from them ships.
import json, os, sys, numpy as np
from scipy import ndimage as ndi
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from agea import sample

ID = sys.argv[1] if len(sys.argv) > 1 else 'monza'
CACHE = os.path.join(HERE, '../cache/ground')
FINE, CELL, REACH, FADE = 1.0, 2.0, 150.0, 40.0   # the photo is read every metre, the picture has 2 m cells
T = json.load(open(os.path.join(CACHE, ID + '-track.json')))
x, z, hw = (np.array(T[k]) for k in ('x', 'z', 'hw'))
X0, Z0 = np.floor(x.min() - REACH - 10), np.floor(z.min() - REACH - 10)
W, H = int((x.max() + REACH + 10 - X0) / CELL) * 2, int((z.max() + REACH + 10 - Z0) / CELL) * 2   # in 1 m cells, even

line = np.ones((H, W), bool); idx = np.zeros((H, W), np.int32)
for i in range(len(x)):
    j = (i + 1) % len(x)
    for t in np.linspace(0, 1, 4):
        r_, c_ = int((z[i] + (z[j] - z[i]) * t - Z0) / FINE), int((x[i] + (x[j] - x[i]) * t - X0) / FINE)
        line[r_, c_] = False; idx[r_, c_] = i
dist, (ir, ic) = ndi.distance_transform_edt(line, return_indices=True)
edge = dist * FINE - hw[idx[ir, ic]]
band = edge < REACH

ys, xs = np.nonzero(band)
rgb = np.zeros((H, W, 3), np.uint8)
rgb[ys, xs] = sample(X0 + (xs + 0.5) * FINE, Z0 + (ys + 0.5) * FINE)
r, g, b = (rgb[..., c].astype(np.int16) for c in range(3))
v = (r + g + b) / 3; sat = rgb.max(-1).astype(np.int16) - rgb.min(-1)
L = (rgb @ [0.299, 0.587, 0.114]).astype(np.float32)
m = ndi.uniform_filter(L, 5); rough = np.sqrt(np.maximum(ndi.uniform_filter(L * L, 5) - m * m, 0))   # over 5 m

# measured round the lap (the table printed with DEBUG=1): lit grass is green with brightness 45-140; tree tops are as
# green and as bright, but a wood is full of deep shadow between the crowns; painted run-off is brighter than 140
green = (g > r + 4) & (g >= b - 2) & (sat > 14) & ~(b > r + 12)
LO, HI, DK, DF = (float(os.environ.get(k, d)) for k, d in (('LO', 42), ('HI', 140), ('DK', 34), ('DF', 0.06)))
darkfrac = ndi.uniform_filter((L < DK).astype(np.float32), 9)   # the share of deep shadow within 4 m: a wood is full of it
grass = band & green & (v > LO) & (v < HI) & (darkfrac < DF) & (edge > 1.5)
grass = ndi.binary_erosion(grass, iterations=1)        # a metre in from trees, roads and shadows: their edges are mixed pixels
if os.environ.get('DEBUG'):
    for name, px_, pz_ in [('field, Lesmo', 684.5, -981.3), ('tree tops, Lesmo', 552.5, -1026.3), ('verge, Lesmo', 597.5, -972.3), ('wood, Ascari', -150.0, -60.0)]:
        i_, j_ = int((pz_ - Z0) / FINE), int((px_ - X0) / FINE); sl = (slice(i_ - 3, i_ + 4), slice(j_ - 3, j_ + 4))
        print('%-18s rgb %s  v %.0f  rough %.1f  dark near %.0f%%  green %.0f%%  grass %.0f%%' % (name, rgb[sl].reshape(-1, 3).mean(0).round(), v[sl].mean(), rough[sl].mean(), 100 * darkfrac[sl].mean(), 100 * green[sl].mean(), 100 * grass[sl].mean()))
    dbg = rgb.copy(); dbg[band & ~grass] = dbg[band & ~grass] // 3; Image.fromarray(dbg).save(os.path.join(CACHE, ID + '-grass-class.jpg'), quality=80)
print('lit grass read over %.1f ha of %.1f ha within %d m of the road' % (grass.sum() * FINE * FINE / 1e4, band.sum() * FINE * FINE / 1e4, REACH))

# averaged in linear light, each cell from the grass within a few metres of it; where there is none, from further out
lin = (rgb / 255.0) ** 2.2
def spread(sigma):
    w = ndi.gaussian_filter(grass.astype(np.float32), sigma / FINE, mode='constant')
    c = np.stack([ndi.gaussian_filter((lin[..., k] * grass).astype(np.float32), sigma / FINE, mode='constant') for k in range(3)], -1)
    return c / np.maximum(w, 1e-6)[..., None], w
SIG = float(os.environ.get('SIG', 3))
out = None
for sigma, need in ((SIG, 0.12), (8, 0.06), (20, 0.03), (60, 0.01), (200, 0)):
    c, w = spread(sigma)
    ok = w > need if out is None else (w > need) & ~have
    if out is None: out, have = np.where(ok[..., None], c, 0), ok.copy()
    else: out[ok] = c[ok]; have |= ok
out[~have] = lin[grass].mean(0)
out = np.stack([ndi.gaussian_filter(out[..., k], 1.5 / FINE) for k in range(3)], -1)   # no steps between the passes
small = out.reshape(H // 2, 2, W // 2, 2, 3).mean((1, 3))
a = np.clip((REACH - edge) / FADE, 0, 1); a = a * a * (3 - 2 * a)
alpha = a.reshape(H // 2, 2, W // 2, 2).mean((1, 3))
rgba = np.dstack([np.clip(small, 0, 1) ** (1 / 2.2) * 255, alpha * 255]).round().astype(np.uint8)
png = os.path.join(CACHE, ID + '-grass.png'); Image.fromarray(rgba).save(png)
OUTD = os.path.join(HERE, '../../../public/circuits/ground'); os.makedirs(OUTD, exist_ok=True); webp = os.path.join(OUTD, ID + '-grass.webp')
os.system(f"cwebp -quiet -q 86 -alpha_q 90 -exact '{png}' -o '{webp}'")
box = {'file': 'ground/' + ID + '-grass.webp', 'x0': float(X0), 'z0': float(Z0), 'cell': CELL, 'w': W // 2, 'h': H // 2}
TR = os.path.join(HERE, '../traced', ID + '.json')
d = json.load(open(TR)); d.setdefault('sides', {})['grass'] = box; json.dump(d, open(TR, 'w'), indent=1)
print('grass picture %d x %d, %d KB' % (W // 2, H // 2, os.path.getsize(webp) // 1024))
