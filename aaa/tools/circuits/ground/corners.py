# Photo beside the found open ground, with area numbers, along the lap: python corners.py <id> <outdir> [step_m] [extra x,z ...]
import json, os, sys, numpy as np
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from photo import sample
ID, OUT = sys.argv[1], sys.argv[2]; STEP = float(sys.argv[3]) if len(sys.argv) > 3 else 200
G = np.load(os.path.join(HERE, '../cache/ground', ID + '.npz')); cls, reg, ed = G['surf'], G['region'], G['edge']; X0, Z0, C = float(G['X0']), float(G['Z0']), float(G['CELL'])
R = {a['id']: a for a in json.load(open(os.path.join(HERE, '../cache/ground', ID + '-regions.json')))}
T = json.load(open(os.path.join(HERE, '../cache/ground', ID + '-track.json')))
GC = {'tarmac': (60, 60, 64), 'pale': (225, 222, 205), 'gravel': (230, 185, 110), 'dirt': (150, 105, 60)}
spots = [(T['x'][int(s / T['ds'])], T['z'][int(s / T['ds'])], int(s)) for s in np.arange(0, T['len'], STEP)]
spots += [tuple(map(float, a.split(','))) + ('xz',) for a in sys.argv[4:]]
os.makedirs(OUT, exist_ok=True)
for kk, (cx, cz, tag) in enumerate(spots):
    S, n = 160.0, 480
    ys, xs = np.mgrid[0:n, 0:n]; X = cx - S / 2 + (xs + .5) / n * S; Z = cz - S / 2 + (ys + .5) / n * S
    a = sample(X, Z)
    ii = np.clip(((Z - Z0) / C).astype(int), 0, cls.shape[0] - 1); jj = np.clip(((X - X0) / C).astype(int), 0, cls.shape[1] - 1)
    c, rg = cls[ii, jj], reg[ii, jj]
    pal = np.zeros((256, 3), np.uint8); pal[:6] = [(70, 140, 60), (70, 70, 76), (225, 222, 205), (230, 185, 110), (150, 105, 60), (110, 190, 210)]
    b = pal[c]; b[ed[ii, jj] < 0.3] = (25, 25, 28)
    im = Image.fromarray(np.concatenate([a, np.full((n, 6, 3), 255, np.uint8), b], 1)); d = ImageDraw.Draw(im)
    for rid in np.unique(rg[rg > 0]):
        yy, xx = np.nonzero(rg == rid); d.text((n + 6 + int(xx.mean()) - 6, int(yy.mean()) - 6), str(rid), fill=(255, 0, 0))
    d.text((4, 4), f'{tag} m', fill=(255, 255, 0))
    im.save(f'{OUT}/{kk:02d}-{tag}.jpg', quality=85)
print(len(spots))
