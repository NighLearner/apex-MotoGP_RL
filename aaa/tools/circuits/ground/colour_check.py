# Every surface's colour in the game against the aerial photo, from pictures taken straight down.
#   node tools/look/stills.mjs <dir> monza 2   with PLAN="x,z,size;..." COVER=1 SHARP=1   (writes <dir>/monza-plan<k>.jpg)
#   python colour_check.py monza <dir> "x,z,size;..." [<dir before>]
# Surfaces come from the ground map (cache/ground/<id>.npz: tarmac run-off, pale, gravel, dirt, paint), the road from
# the lap (a metre and a half in from its edges, clear of the white lines), grass from the photo (green, lit, no wood
# near). Kerb paint is found by colour within 2.5 m outside the road's edge, in each picture on its own.
# Prints the middle colour (median, 0-255) of each surface in the photo and in the game, and photo / game in linear
# light: the factor the game's colour for that surface should be multiplied by.
import json, os, sys, numpy as np
from scipy import ndimage as ndi
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from photo import sample
ID, DIRS, PLAN = sys.argv[1], [sys.argv[2]] + sys.argv[4:5], [tuple(map(float, a.split(','))) for a in sys.argv[3].strip().split(';')]
G = np.load(os.path.join(HERE, '../cache/ground', ID + '.npz')); X0, Z0, C = float(G['X0']), float(G['Z0']), float(G['CELL'])
surf, edge = G['surf'], G['edge'].astype(np.float32)
drawn = np.asarray(Image.open(os.path.join(HERE, '../cache/ground', ID + '-ground.png')))[..., 3] > 0   # ground the game draws with the photo's own colour
# what the game feeds its lighting for a photo colour p on that ground: FED_S * p ** FED_G (linear light; world.js gFit)
FED_S, FED_G = (np.array([float(v) for v in os.environ.get(k, d).split(',')]) for k, d in (('FED_S', '0.88,0.84,0.79'), ('FED_G', '1,1,1')))
fit = [[], []]
n = 600; acc = {}
def put(name, *cols):
    for q, c in enumerate(cols): acc.setdefault(name, [[] for _ in cols])[q].append(c)
for k, (x, z, s) in enumerate(PLAN):
    ys, xs = np.mgrid[0:n, 0:n]; gx = x - s / 2 + (xs + .5) / n * s; gz = z - s / 2 + (ys + .5) / n * s
    A = sample(gx, gz).astype(np.float32)
    R = [np.asarray(Image.open(os.path.join(d, f'{ID}-plan{k}.jpg')).convert('RGB').resize((n, n)), np.float32) for d in DIRS]
    i, j = np.clip(((gz - Z0) / C).astype(int), 0, surf.shape[0] - 1), np.clip(((gx - X0) / C).astype(int), 0, surf.shape[1] - 1)
    sf, ed, dr = surf[i, j], edge[i, j], drawn[i, j]; er = lambda m, it=4: ndi.binary_erosion(m, iterations=it)
    r, g, b = A[..., 0], A[..., 1], A[..., 2]; v = A.mean(-1); L = A @ [0.299, 0.587, 0.114]
    masks = {'road': er(ed < -1.5), 'tarmac run-off': er((sf == 1) & dr), 'pale run-off': er((sf == 2) & dr), 'gravel': er((sf == 3) & dr), 'dirt': er((sf == 4) & dr), 'paint': er((sf == 5) & dr, 2),
             'traced tarmac': er((sf == 1) & ~dr), 'traced pale': er((sf == 2) & ~dr), 'traced other': er((sf > 2) & (sf < 255) & ~dr),
             'grass': er((g > r + 4) & (g >= b - 2) & ((A.max(-1) - A.min(-1)) > 14) & (v > 42) & (v < 140) & (ndi.uniform_filter((L < 34).astype(np.float32), 31) < 0.03), 6)}
    for B in R: masks['grass'] &= (B[..., 1] > B[..., 0] + 6) & (B.mean(-1) > 45)   # the game's grass, not one of its trees or roofs
    for name, m in masks.items():
        if m.sum() > 300: put(name, A[m], *[B[m] for B in R])
    m = er(dr & (ed > 1)); fit[0].append(A[m]); fit[1].append(R[0][m])
    zone = (ed > 0.2) & (ed < 2.5)
    def kerb(P):
        r, g, b = P[..., 0], P[..., 1], P[..., 2]
        return {'kerb red': zone & (r > g + 45) & (r > b + 45), 'kerb green': zone & (g > r + 25) & (g > b + 15) & (P.mean(-1) > 95), 'kerb white': zone & (P.min(-1) > 185) & (P.max(-1) - P.min(-1) < 28)}
    ka, kr = kerb(A), [kerb(B) for B in R]
    for name in ka:
        if ka[name].sum() > 40 and all(q[name].sum() > 40 for q in kr): put(name, A[ka[name]], *[B[q[name]] for B, q in zip(R, kr)])
med = lambda l: np.median(np.concatenate(l), 0)
print('%-15s %-16s %s%-16s %s' % ('surface', 'photo', 'before           ' if len(DIRS) > 1 else '', 'game', 'photo / game, linear'))
for name, cols in acc.items():
    c = [med(l) for l in cols]; f = lambda a: '%3.0f %3.0f %3.0f     ' % tuple(a)
    ratio = (np.maximum(c[0], 1) / np.maximum(c[1], 1)) ** 2.2
    print('%-15s %s%s%s%.2f %.2f %.2f   off %2.0f%s' % (name, f(c[0]), f(c[2]) if len(c) > 2 else '', f(c[1]), *ratio, np.abs(c[0] - c[1]).mean(), ('  (before %2.0f)' % np.abs(c[0] - c[2]).mean()) if len(c) > 2 else ''))
# the ground drawn with the photo's colour: what must be fed for the game to show the photo's colour. Pixels are
# grouped by what was fed, the game's middle output read for each group, and fed = S * shown ** G fitted per channel.
P, O = np.concatenate(fit[0]) / 255, np.concatenate(fit[1]) / 255; S_, G_ = [], []
for c in range(3):
    fed = FED_S[c] * (P[:, c] ** 2.2) ** FED_G[c]; q = np.quantile(fed, np.linspace(0.02, 0.98, 25)); xs_, ys_ = [], []
    for a_, b_ in zip(q[:-1], q[1:]):
        m = (fed >= a_) & (fed < b_)
        if m.sum() > 200: xs_.append(np.log(np.median(O[m, c]) ** 2.2)); ys_.append(np.log(np.median(fed[m])))
    g_, s_ = np.polyfit(xs_, ys_, 1); S_.append(np.exp(s_)); G_.append(g_)
print('photo ground, to show the photo\'s colour feed S * p ** G:  S %s  G %s' % (','.join('%.3f' % v for v in S_), ','.join('%.3f' % v for v in G_)))
