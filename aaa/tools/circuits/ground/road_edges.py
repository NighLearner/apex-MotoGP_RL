# The road's two edges round the lap, read off the white lines in the aerial photo.
#   python road_edges.py monza   (needs cache/ground/<id>-dense.json, written by build.py --realwidth)
# build.py keeps a line of points 2 m apart with the database's distance to each edge. Here, at every point and on each
# side, the photo is read along the line across the road, from 1.2 m inside the database's edge to 5 m outside it.
# The white line is where the brightness first rises clear of the asphalt and stays white; its inner side is taken
# where the rise is half done (a white kerb block outside the line merges with it in a 0.42 m pixel, so the bright
# band's middle would be wrong, its inner side is not). The line's middle is 0.15 m further out, the road's edge
# 0.25 m beyond that (the game paints its line 0.25 m inside the edge).
# Along the lap: the middle value over 20 m, gaps (shadow, a worn line, a pit lane joining) filled from both ends,
# then smoothed over 6 m, and held to 4 cm a metre along the straights. Written to traced/<id>-edges.json, which build.py uses in place of the database's edges.
# The photo comes through photo.py: which one, and its licence, is in sources.json.
import json, os, sys, numpy as np
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from photo import sample, LABEL
ID = sys.argv[1] if len(sys.argv) > 1 else 'monza'
d = json.load(open(os.path.join(HERE, '../cache/ground', ID + '-dense.json')))
D = np.array(d['D']); cx, cy = d['origin']; n = len(D)
t = np.roll(D, -1, 0) - np.roll(D, 1, 0); t /= np.linalg.norm(t, axis=1)[:, None]
nl = np.stack([-t[:, 1], t[:, 0]], 1)                     # to the driver's left, in the map's frame (y north)
ds = np.linalg.norm(np.roll(D, -1, 0) - D, axis=1).mean()
# WIDE=1: for a circuit the edge database does not hold. The first guess is then only the official width about the map's
# line, which can lie a few metres off the road's middle: the photo is read from 1.5 m from that line out to 7 m beyond
# the guess. FROM=photo: start from the edges already read (a second pass, with the usual narrow reading).
WIDE, AGAIN = os.environ.get('WIDE') == '1', os.environ.get('FROM') == 'photo'
EDGES = os.path.join(HERE, '../traced', ID + '-edges.json')
if AGAIN: _prev = json.load(open(EDGES)); assert _prev['n'] == n; d['dL'] = [a - 0.25 for a in _prev['dL']]; d['dR'] = [a - 0.25 for a in _prev['dR']]
LO = min(min(d['dL']), min(d['dR'])) - 1.5 if WIDE else 3.0; HI = 7.0 if WIDE else 5.0
offs = np.arange(-LO, HI + 0.01, 0.1); out = {}; found = {}
_dt = np.roll(t, -1, 0) - np.roll(t, 1, 0); curv = np.abs(t[:, 0] * _dt[:, 1] - t[:, 1] * _dt[:, 0]) / (2 * ds); curv = ndi.gaussian_filter1d(curv, 10 / ds, mode='wrap')   # 1 / the bend's radius
for name, sgn, d0 in (('dL', 1, np.array(d['dL'])), ('dR', -1, np.array(d['dR']))):
    r = d0[:, None] + offs[None, :]
    P = D[:, None, :] + sgn * nl[:, None, :] * r[..., None]
    px = sample(P[..., 0] - cx, -(P[..., 1] - cy), fine=True).astype(np.float32)   # the game's x east, z south
    v = px.mean(-1); white = (px.max(-1) - px.min(-1) < 40) & (px.sum(-1) > 0)
    base = np.median(v[:, :19], 1)                       # the asphalt, 3 m to 1.2 m inside the database's edge (WIDE: the 1.8 m nearest the map's line)
    mid = np.full(n, np.nan)
    for i in range(n):
        up = np.nonzero((v[i, 18:] > base[i] + 28) & white[i, 18:])[0]
        if not len(up): continue
        k = 18 + up[0]; peak = v[i, k:k + 7].max()
        if peak < base[i] + 40: continue
        half = base[i] + (peak - base[i]) / 2; j = k
        while j > 0 and v[i, j - 1] >= half: j -= 1
        while v[i, j] < half: j += 1
        f = (half - v[i, j - 1]) / max(v[i, j] - v[i, j - 1], 1e-3) if j > 0 else 0
        mid[i] = offs[j - 1] + 0.1 * f + 0.15 if j > 0 else offs[0]
    found[name] = float((~np.isnan(mid)).mean())
    w = int(round(10 / ds)); m2 = np.full(n, np.nan)
    for i in range(n):
        q = mid[np.arange(i - w, i + w + 1) % n]; q = q[~np.isnan(q)]
        if len(q) >= 0.3 * (2 * w + 1): m2[i] = np.median(q)
    ok = ~np.isnan(m2); idx = np.arange(n)
    m3 = np.interp(idx, np.concatenate([idx[ok] - n, idx[ok], idx[ok] + n]), np.tile(m2[ok], 3))
    m3 = ndi.gaussian_filter1d(np.clip(m3, 1.8 - LO, HI - 0.5), 6 / ds, mode='wrap')
    # along a straight an edge does not step sideways: where a pit lane's line joins or leaves, the reading jumps from
    # one line to the other in a few metres. There the edge is held to 4 cm a metre, on the inner side of the reading.
    rate = np.where(curv < 1 / 400, 0.04, 1.0) * ds
    for _ in range(3):
        for i in list(range(n)) + list(range(n)): m3[i] = min(m3[i], m3[i - 1] + rate[i])
        for i in list(range(n - 1, -1, -1)) * 2: m3[i] = min(m3[i], m3[(i + 1) % n] + rate[i])
    out[name] = d0 + m3 + 0.25
    print('%s: line found at %d%% of points; the photo\'s edge against the database\'s: middle %+.2f m, from %+.2f to %+.2f; longest stretch with no line %d m' % (
        'left ' if sgn > 0 else 'right', 100 * found[name], np.median(m3 + 0.25), (m3 + 0.25).min(), (m3 + 0.25).max(),
        ds * max((len(s_) for s_ in ''.join('x' if b else ' ' for b in np.concatenate([ok, ok])).split('x')), default=0)))
W0, W1 = np.array(d['dL']) + np.array(d['dR']), out['dL'] + out['dR']
print('width: database middle %.2f m (%.1f to %.1f), photo middle %.2f m (%.1f to %.1f)' % (np.median(W0), W0.min(), W0.max(), np.median(W1), W1.min(), W1.max()))
json.dump({'source': LABEL, 'origin': [cx, cy], 'n': n, 'found': found,
           'dL': [round(float(a), 3) for a in out['dL']], 'dR': [round(float(a), 3) for a in out['dR']]}, open(EDGES, 'w'))
