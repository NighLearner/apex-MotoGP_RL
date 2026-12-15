# How well the photo sorter agrees with the hand-traced Roggia areas (traced/monza.json sides.areas), 0.5 m cells.
import json, os, sys, numpy as np
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
G = np.load(os.path.join(HERE, '../cache/ground/monza.npz')); cls = G['surf']; X0, Z0, C = float(G['X0']), float(G['Z0']), float(G['CELL']); edge = G['edge'].astype(float)
S = json.load(open(os.path.join(HERE, '../traced/monza.json')))['sides']
bx, bz, bs = S['treeBox']
KIND = {'tarmac': 1, 'pale': 2, 'dirt': 4}
im = Image.new('L', cls.shape[::-1], 0); d = ImageDraw.Draw(im)
px = lambda x, z: ((x - X0) / C, (z - Z0) / C)
for a in S['areas']:
    k = KIND.get(a['k'])
    if k is None: continue
    if 'w' in a:   # a ribbon
        for (x1, z1), (x2, z2) in zip(a['line'], a['line'][1:]): d.line([px(x1, z1), px(x2, z2)], fill=k, width=max(1, int(a['w'] / C)))
    else: d.polygon([px(x, z) for x, z in a['p']], fill=k)
truth = np.array(im)
i0, i1 = int((bz - Z0) / C), int((bz + bs - Z0) / C); j0, j1 = int((bx - X0) / C), int((bx + bs - X0) / C)
win = (slice(i0, i1), slice(j0, j1))
m = (edge[win] >= 0.5) & (cls[win] != 255)
t, p = truth[win][m], np.where(cls[win][m] == 5, 1, cls[win][m])
names = ['grass/none', 'tarmac', 'pale', 'gravel', 'dirt']
print('rows = hand trace, columns = sorter, m^2')
print(' ' * 12 + ''.join(f'{n[:7]:>9}' for n in names))
for a in (0, 1, 2, 4):
    if (t == a).sum() == 0: continue
    print(f'{['grass/other','tarmac','pale','','dirt'][a]:12s}' + ''.join(f'{int(((t == a) & (p == b)).sum() * C * C):9d}' for b in range(5)))
hard_t, hard_p = t > 0, p > 0
print('open ground found %.0f%%, of what it calls open %.0f%% is open' % (100 * (hard_t & hard_p).sum() / hard_t.sum(), 100 * (hard_t & hard_p).sum() / max(1, hard_p.sum())))
