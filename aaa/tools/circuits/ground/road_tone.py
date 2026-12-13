# The road's own colour round the lap, from the aerial photo: lighter where the asphalt is old, darker where it was relaid.
#   python road_tone.py monza   (needs cache/ground/<id>-track.json from export-track.mjs)
# Every STEP metres: the middle colour (median) of the photo across the road, a metre and a half in from its edges, over
# the 40 m round that point (so a tree's shadow or a painted mark does not set it), held within a quarter of the lap's
# own middle colour either way. Written into traced/<id>.json as sides.roadTone = { step, rgb: [[r, g, b], ...] } (0-255).
# The photo sampler (agea.py) reads the cached AGEA 2024 tiles: AGEA's licence must be confirmed before anything made
# from them ships.
import json, os, sys, numpy as np
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from agea import sample
ID = sys.argv[1] if len(sys.argv) > 1 else 'monza'; STEP = 10.0
T = json.load(open(os.path.join(HERE, '../cache/ground', ID + '-track.json')))
x, z, nx, nz, hw = (np.array(T[k]) for k in ('x', 'z', 'nx', 'nz', 'hw')); N, ds = len(x), T['ds']
offs = np.linspace(-1, 1, 21)[None, :] * (hw[:, None] - 1.5)
px = sample(x[:, None] + nx[:, None] * offs, z[:, None] + nz[:, None] * offs).astype(np.float32)   # N x 21 x 3
lin = (px / 255.0) ** 2.2; seen = px.sum(-1) > 0
k = max(1, int(round(STEP / ds))); out = []
for i in range(0, N, k):
    j = np.arange(i - int(20 / ds), i + int(20 / ds) + 1) % N; m = seen[j]
    out.append(np.median(lin[j][m], 0) if m.sum() > 20 else [np.nan] * 3)
out = np.array(out); mid = np.nanmedian(out, 0); out = np.where(np.isnan(out), mid, out)
out = np.clip(out, mid * 0.75, mid * 1.25)
out = np.stack([ndi.gaussian_filter1d(out[:, c], 1.5, mode='wrap') for c in range(3)], 1)
rgb = (out ** (1 / 2.2) * 255).round().astype(int)
TR = os.path.join(HERE, '../traced', ID + '.json')
d = json.load(open(TR)); d.setdefault('sides', {})['roadTone'] = {'step': k * ds, 'rgb': rgb.tolist()}; json.dump(d, open(TR, 'w'), indent=1)
print('road colour at %d points; the lap\'s middle colour %s, darkest %s, lightest %s' % (len(rgb), (mid ** (1 / 2.2) * 255).round(), rgb[rgb.sum(1).argmin()], rgb[rgb.sum(1).argmax()]))
