# What counts as open ground (run-off a car can reach) in a photo where vegetation is not green: a photo flown with the
# trees bare or the grass dormant. The green test of ground_map.py and walls.py calls all of that open. For a circuit
# whose source says "open": "asphalt" the rule is instead:
#   paved   = looks like asphalt or concrete: hardly any colour (after the cast is taken out), not as dark as deep shadow,
#             and smooth over 2.5 m (or very bright: white lines, concrete)
#   paint   = strongly coloured and bright (painted run-off, kerb paint), but not plain green
#   gravel  = inside a gravel or sand trap that OpenStreetMap maps (the circuit file's 'gravel' outlines)
# (Smooth = under 13 of 255: Spa's run-off asphalt with its tyre marks reads 11, bare forest 15 to 30.)
# Everything else is grass or woods. Tried on Spa's April photo: the forest floor, dry verges and fields drop out, the
# road, tarmac run-off and paint stay.
import json, os, numpy as np
from PIL import Image, ImageDraw
from photo import sample, SRC, ID
HERE = os.path.dirname(os.path.abspath(__file__))
MODE = SRC.get('open', 'green')
SAT, DARK, ROUGH = SRC.get('paveSat', 22), SRC.get('paveDark', 15), SRC.get('paveRough', 13)
# ('paveFloor': 200 in sources.json switches this off: at COTA the January sun lays the grandstand's shadow on the
# straight, and shadowed ground was being drawn beside the road as a dark blue strip.)
FLOOR = SRC.get('paveFloor', 55)   # run-off asphalt is often newer and darker than the racing surface (La Source at Spa): anything smooth and grey above this counts

def road_low(T):   # the road's darkest twentieth, from 1.5 m either side of its middle all round the lap
    x, z, nx, nz = (np.array(T[k]) for k in ('x', 'z', 'nx', 'nz')); o = np.array([-1.5, 0.0, 1.5])
    v = sample(x[:, None] + nx[:, None] * o, z[:, None] + nz[:, None] * o).reshape(-1, 3).astype(np.float32).mean(1)
    return float(np.percentile(v[v > 30], 5))

def paved_paint(rgb, rough, lo):
    r, g, b = (rgb[..., c].astype(np.int16) for c in range(3)); v = (r + g + b) / 3; sat = rgb.max(-1).astype(np.int16) - rgb.min(-1)
    paved = (sat < SAT) & (v > min(lo - DARK, FLOOR)) & ((rough < ROUGH) | (v > 190))
    paint = (sat > 60) & (v > 100) & ~((g > r) & (g > b) & (sat < 90))
    return paved, paint

def gravel_grid(X0, Z0, CELL, W, H):   # the map's gravel traps on the tools' grid
    c = json.load(open(os.path.join(HERE, '../../../public/circuits', ID + '.json')))
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    for p in c.get('gravel') or []: d.polygon([((q[0] - X0) / CELL, (q[1] - Z0) / CELL) for q in p], fill=1)
    return np.array(im, bool)
