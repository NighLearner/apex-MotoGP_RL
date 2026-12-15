# Where the barrier really stands: the far edge of the open ground (run-off, gravel, painted areas) that starts at the
# road, measured along the line square to the road in the aerial photo. Written into traced/<id>.json as sides.lines of
# kind 'wall' (auto: 1), which track.js uses as the barrier line (T.wallL / wallR). Only where the photo's open ground
# reaches further than the game's own barrier; the corner traced by hand (sides.treeBox) and the pit lane keep theirs.
#   python walls.py monza   (needs cache/ground/<id>-track.json, then rebuild the circuit and run ground_map.py again)
import json, os, sys, numpy as np
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from photo import sample

ID = sys.argv[1] if len(sys.argv) > 1 else 'monza'
T = json.load(open(os.path.join(HERE, '../cache/ground', ID + '-track.json')))
x, z, hw, nx, nz = (np.array(T[k]) for k in ('x', 'z', 'hw', 'nx', 'nz'))
N, ds = len(x), T['ds']
STEP, REACH, GAP = 0.5, 40.0, 2.0
STRAIGHT = {'monza': (300, 900)}.get(ID, (0, 0))   # metres before and after the line kept as the game has them
OUT = np.arange(0.5, REACH + STEP, STEP)

TRP = os.path.join(HERE, '../traced', ID + '.json'); TR = json.load(open(TRP)); S = TR['sides']
box = S.get('treeBox')
pit = T.get('pit')
inpit = np.zeros(N, bool)
if pit:
    for q in range(pit['count'] + 10): inpit[(pit['from'] - 5 + q) % N] = True

import openground as OG
if OG.MODE == 'asphalt':
    LOW = OG.road_low(T); GX0, GZ0 = x.min() - 60, z.min() - 60
    GRAV = OG.gravel_grid(GX0, GZ0, 0.5, int((x.max() + 60 - GX0) / 0.5), int((z.max() + 60 - GZ0) / 0.5))
# how far from the road's edge the open ground may begin: within 2 m, or 6 m where kerbs and the strip behind them do not
# read as paved (a photo read by the asphalt rule: a blend of red and white blocks is neither grey nor bright)
START = 6 if OG.MODE == 'asphalt' else 2
walls = {}
for s, name in ((1, 'L'), (-1, 'R')):
    d = (hw[:, None] + OUT[None, :]) * s
    X, Z = x[:, None] + nx[:, None] * d, z[:, None] + nz[:, None] * d
    rgb = sample(X, Z).astype(np.int16)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    sat = rgb.max(-1) - rgb.min(-1); v = rgb.mean(-1)
    green = (g > r + 4) & (g >= b - 2) & (sat > 14) & ~(v > 110) & ~(b > r + 12)        # same test as ground_map.py, along each line
    open_ = ~green & (v > 60)                                         # very dark = tree shadow or a fence's shade
    if OG.MODE == 'asphalt':   # a photo where vegetation is not green (openground.py); roughness here is along the line, over 2.5 m
        vf = v.astype(np.float32); m = ndi.uniform_filter1d(vf, 5, axis=1); rough = np.sqrt(np.maximum(ndi.uniform_filter1d(vf * vf, 5, axis=1) - m * m, 0))
        pv, pt = OG.paved_paint(rgb.clip(0, 255).astype(np.uint8), rough, LOW)
        open_ = pv | pt | GRAV[((Z - GZ0) / 0.5).astype(int).clip(0, GRAV.shape[0] - 1), ((X - GX0) / 0.5).astype(int).clip(0, GRAV.shape[1] - 1)]
    far = np.zeros(N)
    for i in range(N):
        e, gap = -1, 0
        for k in range(len(OUT)):
            if open_[i, k]: e, gap = k, 0
            else:
                gap += STEP
                if (e >= 0 and gap >= GAP) or (e < 0 and OUT[k] >= START): break
        far[i] = OUT[e] if e >= 0 else 0
    far = ndi.median_filter(far, 9, mode='wrap')                      # 18 m: single gaps and spikes
    walls[name] = far

lines = [l for l in S.get('lines', []) if not l.get('auto')]
def handBox(i):
    return box and box[0] <= x[i] <= box[0] + box[2] and box[1] <= z[i] <= box[1] + box[2]
added = 0
for s, name, run in ((1, 'L', np.array(T['runL'])), (-1, 'R', np.array(T['runR']))):
    w = walls[name]
    # trust it only where the open ground is a real run-off: at least 5 m, short of the reach (a road or a car park runs
    # on and on), wider than the game's barrier by more than a metre, and not the pit lane or the corner traced by hand
    ok = (w >= 5) & (w < REACH - 2) & (w > run + 1) & ~inpit & np.array([not handBox(i) for i in range(N)])
    # the main straight is walled in (pit wall, grandstands): the open ground behind its walls is service roads and
    # aprons, not run-off (seen at 450-800 m)
    ok &= ~np.array([(i * ds) < STRAIGHT[1] or (i * ds) > T['len'] - STRAIGHT[0] for i in range(N)])
    ok = ndi.binary_opening(ok, iterations=3)                         # at least 7 samples (14 m) in a row
    lab, n = ndi.label(ok)
    for k in range(1, n + 1):
        idx = np.nonzero(lab == k)[0]
        e = w[idx] + 0.5
        pts = [[round(float(x[i] + nx[i] * s * (hw[i] + e[q])), 2), round(float(z[i] + nz[i] * s * (hw[i] + e[q])), 2)] for q, i in enumerate(idx)]
        lines.append({'k': 'wall', 'auto': 1, 'p': pts[::2] + ([pts[-1]] if len(pts) % 2 == 0 else [])})
        added += 1
        print(f'{name} {int(idx[0] * ds)}-{int(idx[-1] * ds)} m: barrier {run[idx].mean():.1f} -> {e.mean():.1f} m')
S['lines'] = lines
json.dump(TR, open(TRP, 'w'), indent=1)
print(added, 'stretches')
