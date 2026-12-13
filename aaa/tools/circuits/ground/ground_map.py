# Open ground beside the track (run-off tarmac, painted areas, gravel, dirt), found in the aerial photo on a 0.5 m grid.
#   python ground_map.py monza   (needs cache/ground/<id>-track.json from export-track.mjs)
# Writes cache/ground/<id>.npz (surf: 0 grass or road, 1 tarmac, 2 pale, 3 gravel, 4 dirt, 5 painted, 255 away from the
# track; region: open area id per cell; lum: photo brightness) and cache/ground/<id>-regions.json (one row per area).
# Colour cannot always tell pale tarmac from pale gravel: traced/<id>-ground.json sets an area's surface by hand.
# The photo comes through photo.py: which one, and its licence, is in sources.json.
import json, os, sys, numpy as np
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from photo import sample

ID = sys.argv[1] if len(sys.argv) > 1 else 'monza'
CACHE = os.path.join(HERE, '../cache/ground')
CELL, REACH = 0.5, 40.0
T = json.load(open(os.path.join(CACHE, ID + '-track.json')))
x, z, hw, nx, nz = (np.array(T[k]) for k in ('x', 'z', 'hw', 'nx', 'nz'))
runL, runR = np.array(T['runL']), np.array(T['runR'])
X0, Z0 = x.min() - REACH - 10, z.min() - REACH - 10
W, H = int((x.max() + REACH + 10 - X0) / CELL), int((z.max() + REACH + 10 - Z0) / CELL)

# nearest lap sample for every cell, then metres beyond the road's edge and beyond the game's barrier
line = np.ones((H, W), bool); idx = np.full((H, W), -1, np.int32)
for i in range(len(x)):
    j = (i + 1) % len(x)
    for t in np.linspace(0, 1, 5):
        r_, c_ = int((z[i] + (z[j] - z[i]) * t - Z0) / CELL), int((x[i] + (x[j] - x[i]) * t - X0) / CELL)
        line[r_, c_] = False; idx[r_, c_] = i if t < 0.5 else j
dist, (ir, ic) = ndi.distance_transform_edt(line, return_indices=True)
k = idx[ir, ic]; dist *= CELL
GXa = X0 + (np.arange(W) + 0.5) * CELL; GZa = Z0 + (np.arange(H) + 0.5) * CELL
side = (GXa[None, :] - x[k]) * nx[k] + (GZa[:, None] - z[k]) * nz[k] > 0
edge = dist - hw[k]
run = np.where(side, runL[k], runR[k])
band = edge < REACH

# areas traced by hand (traced/<id>.json sides.areas): their outline is the trace's, their colour the photo's
from PIL import Image, ImageDraw
TR = os.path.join(HERE, '../traced', ID + '.json'); KIND = {'tarmac': 1, 'pale': 2, 'dirt': 4}
_hi = Image.new('L', (W, H), 0); _hd = ImageDraw.Draw(_hi); _px = lambda q: ((q[0] - X0) / CELL, (q[1] - Z0) / CELL)
for _a in (json.load(open(TR)).get('sides', {}).get('areas', []) if os.path.exists(TR) else []):
    if _a['k'] not in KIND: continue
    if 'line' in _a: _hd.line([_px(q) for q in _a['line']], fill=KIND[_a['k']], width=max(1, int(_a.get('w', 3) / CELL)))
    else: _hd.polygon([_px(q) for q in _a['p']], fill=KIND[_a['k']])
hand = np.array(_hi)
ys, xs = np.nonzero(band | (hand > 0))
rgb = np.zeros((H, W, 3), np.uint8)
rgb[ys, xs] = sample(X0 + (xs + 0.5) * CELL, Z0 + (ys + 0.5) * CELL)
r, g, b = (rgb[..., c].astype(np.int16) for c in range(3))
v = (r + g + b) / 3; sat = rgb.max(-1).astype(np.int16) - rgb.min(-1)
L = (rgb @ [0.299, 0.587, 0.114]).astype(np.float32)
m = ndi.uniform_filter(L, 5); rough = np.sqrt(np.maximum(ndi.uniform_filter(L * L, 5) - m * m, 0))   # over 2.5 m

# measured at Roggia: grass and trees (80,98,67) rough 12; run-off tarmac (100,101,91) rough 4; pale (186,180,156) rough 3
green = (g > r + 4) & (g >= b - 2) & (sat > 14) & ~(b > r + 12)   # (light blue painted run-off is not grass)
paint = ((rough < 5) & (v > 110)) | (v > 140)          # Monza paints run-off green: bright (grass is 80-100), and mostly smooth
open_ = ndi.uniform_filter((~green | paint).astype(np.float32), 5) > 0.5   # most of the 2.5 m round the cell

# keep open ground that touches the road and lies in front of the game's barrier: roofs, car parks and paths beyond it
# are not run-off
# ground traced as 'open' (traced/<id>.json: no barrier stands in it) is kept whatever the game's barrier says
from PIL import Image as _I, ImageDraw as _D
_o = _I.new('L', (W, H), 0); _d = _D.Draw(_o)
for _a in json.load(open(os.path.join(HERE, '../traced', ID + '.json'))).get('sides', {}).get('areas', []):
    if _a['k'] == 'open': _d.polygon([((q[0] - X0) / CELL, (q[1] - Z0) / CELL) for q in _a['p']], fill=1)
traced_open = np.array(_o, bool)
open_ &= band & ((edge < run + 1.5) | traced_open)
open_ &= edge >= 0.3                                   # the road itself would join every area into one
lab, n = ndi.label(open_)
touch = np.unique(lab[((edge < 3) | traced_open) & open_]); touch = touch[touch > 0]   # (traced open ground counts as joined)
open_ = np.isin(lab, touch)
# a narrow open strip along the road (paved shoulder, kerb, verge) joins every area round the lap into one: where the
# open ground on a side is under 5 m wide it is a shoulder, and only the wider stretches become areas
key = (k * 2 + side).astype(np.int64)
width = np.bincount(key[open_], minlength=2 * len(x)).astype(float) * CELL * CELL / T['ds']
width = np.stack([ndi.median_filter(width[s::2], 7, mode='wrap') for s in (0, 1)], 1).reshape(-1)
shoulder = open_ & (width[key] < 5)
open_ &= ~shoulder
lab, n = ndi.label(open_)
regions = []
region = np.zeros((H, W), np.int32)
for i, sl in enumerate(ndi.find_objects(lab)):
    q = lab[sl] == i + 1
    out = q & (edge[sl] >= 0.5)
    m2 = out.sum() * CELL * CELL
    if m2 < 20: continue                               # only the road itself, or a speck
    c = rgb[sl][out].mean(0); rr = float(np.median(rough[sl][out]))
    guess = 'tarmac' if c.mean() < 135 and rr < 7 else 'pale' if rr < 7 else 'gravel' if c[0] > c[2] + 20 else 'dirt'
    rid = len(regions) + 1
    region[sl][q] = rid
    ss = k[sl][out]
    regions.append({'id': rid, 'm2': round(float(m2)), 'lap_m': [int(ss.min() * T['ds']), int(ss.max() * T['ds'])],
                    'out_m': round(float(edge[sl][out].max()), 1), 'rgb': [int(a) for a in c], 'rough': round(rr, 1), 'guess': guess,
                    'centre': [round(float(X0 + (sl[1].start + sl[1].stop) / 2 * CELL), 1), round(float(Z0 + (sl[0].start + sl[0].stop) / 2 * CELL), 1)]})
# surface per cell inside the open ground (the region's overall look is only a hint): measured at Roggia, run-off tarmac
# rough 4 and darker than 135, pale concrete rough 1-3, gravel and dirt rough 9-30 (gravel beige, dirt browner or grey)
SURF = ['none', 'tarmac', 'pale', 'gravel', 'dirt', 'paint']
s_ = np.where(rough < 7, np.where(v < 135, 1, np.where(r > b + 40, 3, 2)), np.where(r > b + 20, 3, 4)).astype(np.uint8)   # Rettifilo: sand r-b 46-48, pale concrete 22-32
s_[green & paint] = 5
openall = (region > 0) | shoulder
votes = np.stack([ndi.uniform_filter(((s_ == c) & openall).astype(np.float32), 9) for c in range(1, 6)])   # 4.5 m: edges of areas read rough
surf = np.where(openall, votes.argmax(0) + 1, 0).astype(np.uint8)
# areas set by hand: the region holding each point gets that surface, or 'skip' (left to the game, e.g. the pit lane)
OV = os.path.join(HERE, '../traced', ID + '-ground.json')
for o in (json.load(open(OV))['areas'] if os.path.exists(OV) else []):
    rid = region[int((o['at'][1] - Z0) / CELL), int((o['at'][0] - X0) / CELL)]
    if not rid: print('no area at', o['at'], o.get('note', '')); continue
    surf[region == rid] = 0 if o['surface'] == 'skip' else SURF.index(o['surface'])
    regions[rid - 1]['set'] = o['surface']
surf[~band] = 255
# For the game's grip (a circuit marked 'grip' in sources.json; Monza's is traced by hand): at every sample of the lap,
# along the line square to the road, how far paved ground (tarmac, pale concrete, paint) reaches from the edge, and
# where gravel begins and ends. Same rules as track.js realGravel: a trap starts within 25 m, is at least 1.5 m deep,
# a gap over 1.5 m ends it, at least 3 samples in a row; then the middle value over 5 samples.
from photo import SRC
if SRC.get('grip'):
    N_, E = len(x), np.arange(0.25, 70.01, 0.5); pg = {'n': N_}
    for s, name in ((1, 'L'), (-1, 'R')):
        d = (hw[:, None] + E[None, :]) * s
        cc = ((x[:, None] + nx[:, None] * d - X0) / CELL).astype(int).clip(0, W - 1); rr = ((z[:, None] + nz[:, None] * d - Z0) / CELL).astype(int).clip(0, H - 1)
        sv = surf[rr, cc]; front = (edge[rr, cc] < np.where(s > 0, runL, runR)[:, None] + 1.5)   # (not beyond the barrier)
        grav = (sv == 3) & front; pav = ((sv == 1) | (sv == 2) | (sv == 5)) & front
        G = np.zeros((N_, 2)); P = np.zeros(N_)
        for i in range(N_):
            a = b = -1; gap = 0.0
            for k in range(len(E)):
                if grav[i, k]:
                    if a < 0: a = E[k]
                    b = E[k]; gap = 0.0
                elif a >= 0:
                    gap += 0.5
                    if gap > 1.5: break
            if a >= 0 and a < 25 and b - a >= 1.5: G[i] = (max(1.0, a - 0.25), b + 0.25)
            k = 0; miss = 0
            while k < len(E) and (pav[i, k] or miss < 2):
                miss = 0 if pav[i, k] else miss + 1; k += 1
            P[i] = max(0.0, E[max(k - 1 - miss, 0)] + 0.25) if pav[i, :3].any() else 0.0
        has = G[:, 1] > 0
        keep = ndi.uniform_filter1d(has.astype(float), 5, mode='wrap') >= 0.59; G[~keep] = 0
        M = G.copy()
        for i in np.nonzero(G[:, 1] > 0)[0]:
            q = G[np.arange(i - 2, i + 3) % N_]; q = q[q[:, 1] > 0]; M[i] = np.median(q, 0)
        P = ndi.median_filter(P, 7, mode='wrap')
        pg['gravel' + name] = [round(float(v), 1) for v in M.reshape(-1)]; pg['paved' + name] = [round(float(v), 1) for v in P]
        print('%s: gravel beside %d m of the lap, paved ground (2 m or more) beside %d m' % (name, (M[:, 1] > 0).sum() * T['ds'], (P >= 2).sum() * T['ds']))
    _t = json.load(open(TR)); _t.setdefault('sides', {})['photoGround'] = pg; json.dump(_t, open(TR, 'w'), indent=1)
os.makedirs(CACHE, exist_ok=True)
np.savez_compressed(os.path.join(CACHE, ID + '.npz'), surf=surf, region=region, lum=L.astype(np.uint8), edge=np.clip(edge, -50, 200).astype(np.float16), run=np.clip(run, 0, 200).astype(np.float16), X0=X0, Z0=Z0, CELL=CELL)
json.dump(regions, open(os.path.join(CACHE, ID + '-regions.json'), 'w'), indent=0)
print(len(regions), 'regions;', ', '.join('%s %.2f ha' % (SURF[c], (surf == c).sum() * CELL * CELL / 1e4) for c in range(1, 6)))

# for the game: the photo's own colour where there is open ground (alpha = open), and the surface codes, over the lap's box
openm = (surf > 0) & (surf < 255)
# reach under the road's edge, so the picture's soft edge is hidden by the road and no grass line shows between them
openm |= (edge < 0.3) & ndi.binary_dilation(openm, iterations=4)
_h = ndi.binary_fill_holes(openm) & ~openm; _l, _n = ndi.label(_h)   # small holes inside open ground (up to 150 m2) are open ground too
if _n: _sz = ndi.sum(_h, _l, range(1, _n + 1)); openm |= np.isin(_l, 1 + np.nonzero(_sz <= 600)[0]) & (surf != 255)
openm |= hand > 0
# the photo's kerbs are painted out (the game draws its own kerbs where they are): kerb paint is brighter than the
# pale run-off (white 230-255 against 195-205), or strongly red; filled from the ground round it
kerb = (edge < 4) & ((v > 215) | ((r > g + 35) & (r > b + 35)))   # (green and blue painted run-off stays: it is real ground)
kerb = ndi.binary_dilation(kerb, iterations=1) & (edge < 5)
fill = rgb.astype(np.float32); ok = openm & ~kerb
for _ in range(12):   # each pass spreads the colour of good cells one cell into the kerb
    if not (kerb & openm & ~ok).any(): break
    wsum = ndi.uniform_filter(ok.astype(np.float32), 3)
    avg = np.stack([ndi.uniform_filter(fill[..., c] * ok, 3) for c in range(3)], -1) / np.maximum(wsum, 1e-6)[..., None]
    grow = ~ok & (wsum > 0)
    fill[grow] = avg[grow]; ok |= grow
rgb = np.where((kerb & openm)[..., None], fill, rgb).astype(np.uint8)
print('kerb paint removed over %.0f m2' % ((kerb & openm).sum() * CELL * CELL))
# alpha carries the surface for the game's fine grain: 255 tarmac or paint, 224 pale, 192 gravel, 176 dirt, 0 none
ALPHA = np.array([0, 255, 224, 192, 176, 255, 0] + [0] * 249, np.uint8)
sa = ALPHA[np.where(surf == 255, 0, surf)]; sa[openm & (sa == 0)] = 255          # (the strip reached under the road's edge)
sa[hand > 0] = ALPHA[hand[hand > 0]]                                          # a traced area's surface is the trace's
rgba = np.zeros((H, W, 4), np.uint8); rgba[..., :3] = rgb; rgba[..., 3] = np.where(openm, sa, 0)
Image.fromarray(rgba).save(os.path.join(CACHE, ID + '-ground.png'))
Image.fromarray(np.where(openm, surf, 0).astype(np.uint8)).save(os.path.join(CACHE, ID + '-surf.png'), optimize=True)
OUTD = os.path.join(HERE, '../../../public/circuits/ground'); os.makedirs(OUTD, exist_ok=True)
os.system(f"cwebp -quiet -q 82 -alpha_q 100 '{os.path.join(CACHE, ID + '-ground.png')}' -o '{os.path.join(OUTD, ID + '.webp')}'")
box = {'file': 'ground/' + ID + '.webp', 'x0': round(X0, 3), 'z0': round(Z0, 3), 'cell': CELL, 'w': W, 'h': H}
json.dump(box, open(os.path.join(CACHE, ID + '-ground-box.json'), 'w'))
_t = json.load(open(TR)); _t.setdefault('sides', {})['ground'] = box; json.dump(_t, open(TR, 'w'), indent=1)   # the game finds the picture through the circuit's file
print('ground picture', os.path.getsize(os.path.join(OUTD, ID + '.webp')) // 1024, 'KB')
