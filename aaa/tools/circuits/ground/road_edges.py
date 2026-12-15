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
# How much brighter than the asphalt the line must be (of 255): 28 where it starts, 40 at its brightest. A soft, pale photo
# (Red Bull Ring's: asphalt 155, lines hardly 25 above it) names smaller figures in sources.json ('lineRise', 'linePeak').
from photo import SRC
RISE, PEAK = float(os.environ.get('LINE_RISE', SRC.get('lineRise', 28))), float(os.environ.get('LINE_PEAK', SRC.get('linePeak', 40)))
EDGES = os.path.join(HERE, '../traced', ID + '-edges.json')
if AGAIN: _prev = json.load(open(EDGES)); assert _prev['n'] == n; d['dL'] = [a - 0.25 for a in _prev['dL']]; d['dR'] = [a - 0.25 for a in _prev['dR']]
GUESS = {'dL': np.array(d['dL'], float), 'dR': np.array(d['dR'], float)}
# 'recentre' in sources.json: the first guess's middle can sit a few metres to one side of the real road (Red Bull Ring
# at 3500 m: 1.9 m). One white line is then inside the stretch the reader takes for asphalt and goes unread, and the
# reader finds the barrier's bright edge instead. So first, at each point, the band of asphalt that holds the middle
# line is measured across 10 m each way (grey, and within 22 of 255 of the brightness at the middle); where the band is
# about as wide as the guess (1.5 m narrower to 2.5 m wider), both guesses are moved to sit about the band's middle
# (the move's middle value over 40 m, 3.5 m at most).
BAND = os.environ.get('BAND') == '1'   # no edge database: the guesses are the asphalt band's own two ends (14 m each way)
if (SRC.get('recentre') or BAND) and not WIDE and not AGAIN:
    co = np.arange(-14, 14.01, 0.2) if BAND else np.arange(-10, 10.01, 0.2); Pc = D[:, None, :] + nl[:, None, :] * co[None, :, None]
    pc = sample(Pc[..., 0] - cx, -(Pc[..., 1] - cy), fine=True).astype(np.float32); vc = pc.mean(-1); sc = pc.max(-1) - pc.min(-1)
    z0 = len(co) // 2; v0 = np.median(vc[:, z0 - 7:z0 + 8], 1); asph = (sc < 14) & (np.abs(vc - v0[:, None]) < 22)
    mv = np.full(n, np.nan); eL = np.full(n, np.nan); eR = np.full(n, np.nan)
    for i in range(n):
        if not asph[i, z0]: continue
        a_ = z0
        while a_ > 0 and asph[i, a_ - 1]: a_ -= 1
        b_ = z0
        while b_ < len(co) - 1 and asph[i, b_ + 1]: b_ += 1
        wb = co[b_] - co[a_] + 0.4; wg = GUESS['dL'][i] + GUESS['dR'][i]
        if a_ > 0 and b_ < len(co) - 1 and wg - 1.5 < wb + 1.0 < wg + 2.5: mv[i] = (co[a_] + co[b_]) / 2 - (GUESS['dL'][i] - GUESS['dR'][i]) / 2
        if BAND and a_ > 0 and b_ < len(co) - 1 and 6 < wb < 26: eL[i] = co[b_] + 0.2; eR[i] = -co[a_] + 0.2
    if BAND:
        w_ = int(round(20 / ds)); idx = np.arange(n)
        for key, e_ in (('dL', eL), ('dR', eR)):
            m_ = np.full(n, np.nan)
            for i in range(n):
                q = e_[np.arange(i - w_, i + w_ + 1) % n]; q = q[~np.isnan(q)]
                if len(q) >= 0.4 * (2 * w_ + 1): m_[i] = np.median(q)
            ok_ = ~np.isnan(m_)
            if ok_.sum() < 0.3 * n: sys.exit('%s: the asphalt band was measured at only %d%% of the lap; no guess to read from' % (ID, 100 * ok_.mean()))
            m_ = np.interp(idx, np.concatenate([idx[ok_] - n, idx[ok_], idx[ok_] + n]), np.tile(m_[ok_], 3))
            GUESS[key] = ndi.gaussian_filter1d(m_, 10 / ds, mode='wrap') - 0.5
        print('guesses taken from the asphalt band (measured at %d%% of points): width middle %.1f m (%.1f to %.1f)' % (100 * (~np.isnan(eL)).mean(), np.median(GUESS['dL'] + GUESS['dR']) + 1, (GUESS['dL'] + GUESS['dR']).min() + 1, (GUESS['dL'] + GUESS['dR']).max() + 1))
        mv[:] = np.nan
    w_ = int(round(20 / ds)); m_ = np.zeros(n)
    for i in range(n):
        q = mv[np.arange(i - w_, i + w_ + 1) % n]; q = q[~np.isnan(q)]
        if len(q) >= 0.4 * (2 * w_ + 1): m_[i] = np.median(q)
    m_ = ndi.gaussian_filter1d(np.clip(m_, -3.5, 3.5), 10 / ds, mode='wrap')
    if not BAND: GUESS['dL'] = GUESS['dL'] + m_; GUESS['dR'] = GUESS['dR'] - m_
    if not BAND: print('guess moved sideways onto the asphalt: over 1 m at %d%% of the lap, most %.1f m (band measured at %d%% of points)' % (100 * (np.abs(m_) > 1).mean(), np.abs(m_).max(), 100 * (~np.isnan(mv)).mean()))
LO = min(GUESS['dL'].min(), GUESS['dR'].min()) - 1.5 if WIDE else 3.0; HI = 7.0 if WIDE else 5.0
offs = np.arange(-LO, HI + 0.01, 0.1); out = {}; found = {}; gaps = {}; near = {}; M2 = {}
_dt = np.roll(t, -1, 0) - np.roll(t, 1, 0); curv = np.abs(t[:, 0] * _dt[:, 1] - t[:, 1] * _dt[:, 0]) / (2 * ds); curv = ndi.gaussian_filter1d(curv, 10 / ds, mode='wrap')   # 1 / the bend's radius
for name, sgn, d0 in (('dL', 1, GUESS['dL']), ('dR', -1, GUESS['dR'])):
    r = d0[:, None] + offs[None, :]
    P = D[:, None, :] + sgn * nl[:, None, :] * r[..., None]
    px = sample(P[..., 0] - cx, -(P[..., 1] - cy), fine=True).astype(np.float32)   # the game's x east, z south
    v = px.mean(-1); white = (px.max(-1) - px.min(-1) < 40) & (px.sum(-1) > 0)
    base = np.median(v[:, :19], 1)                       # the asphalt, 3 m to 1.2 m inside the database's edge (WIDE: the 1.8 m nearest the map's line)
    mid = np.full(n, np.nan)
    for i in range(n):
        up = np.nonzero((v[i, 18:] > base[i] + RISE) & white[i, 18:])[0]
        if not len(up): continue
        k = 18 + up[0]; peak = v[i, k:k + 7].max()
        if peak < base[i] + PEAK: continue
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
    ok = ~np.isnan(m2)
    g_ = []; i = 0                                        # stretches over 30 m with no reading (their edge is filled from both ends)
    while i < n:
        if ok[i]: i += 1; continue
        j = i
        while j < n and not ok[j]: j += 1
        if (j - i) * ds > 30: g_.append([int(i * ds), int(j * ds)])
        i = j
    gaps[name] = g_; near[name] = float(ok.mean())
    M2[name] = m2
# 'pair' in sources.json: where one side's line is read and the other's is not, the unread side is put at the road's
# width (as read where both lines show, carried along the lap) from the read one. The database's middle line can sit a
# few metres to one side of the real road (Red Bull Ring at 3600 m: 2.5 m): one line is then inside the stretch the
# reader takes for asphalt and goes unread, and filling it from its own ends would leave the road 3 m too wide there.
if SRC.get('pair'):
    L_, R_ = M2['dL'], M2['dR']; both = ~np.isnan(L_) & ~np.isnan(R_); idx = np.arange(n)
    if both.sum() > 10:
        wid = np.interp(idx, np.concatenate([idx[both] - n, idx[both], idx[both] + n]), np.tile((L_ + R_)[both], 3))
        a_ = np.isnan(L_) & ~np.isnan(R_); b_ = np.isnan(R_) & ~np.isnan(L_)
        L_[a_] = wid[a_] - R_[a_]; R_[b_] = wid[b_] - L_[b_]; print('filled from the other side: left %d points, right %d points' % (a_.sum(), b_.sum()))
for name, sgn, d0 in (('dL', 1, GUESS['dL']), ('dR', -1, GUESS['dR'])):
    m2 = M2[name]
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
# 'dips' in sources.json: trees over the road and their shadows hide a line, and the reader then takes the shadow's
# edge, up to 3 m inside the real one (Imola at 630 m and 3350 m). A road does not pinch like that: where the width
# read is over 1.2 m under what it is nearby (the value three tenths from the top over 100 m each way), both edges are
# drawn straight across from the stretch's two ends (plus 10 m each way).
if SRC.get('dips'):
    W_ = out['dL'] + out['dR']; w_ = int(round(100 / ds)); ref = np.array([np.percentile(W_[np.arange(i - w_, i + w_ + 1) % n], 70) for i in range(n)])
    dip = ndi.binary_dilation(W_ < ref - 1.2, iterations=int(round(10 / ds))); idx = np.arange(n); keep = ~dip
    if dip.any() and keep.sum() > 0.5 * n:
        for k_ in ('dL', 'dR'): out[k_] = np.interp(idx, np.concatenate([idx[keep] - n, idx[keep], idx[keep] + n]), np.tile(out[k_][keep], 3))
        lab_, nd = ndi.label(dip); print('pinched by shadow, drawn across: %d stretches, %d m in all, at %s' % (nd, dip.sum() * ds, [int(np.nonzero(lab_ == q)[0][0] * ds) for q in range(1, nd + 1)]))
# 'bulges': the same the other way. Where red paint lies against the line, the thin line reads pink in a 25 cm photo and
# the reader runs on to the paint's far side (Catalunya at 2520 m and 4320 m: 2 to 4 m too wide). Where the width read
# is over 2 m above what it is nearby (three tenths from the bottom over 100 m each way), both edges are drawn across.
if SRC.get('bulges'):
    W_ = out['dL'] + out['dR']; w_ = int(round(100 / ds)); ref = np.array([np.percentile(W_[np.arange(i - w_, i + w_ + 1) % n], 30) for i in range(n)])
    bul = ndi.binary_dilation(W_ > ref + 2.0, iterations=int(round(10 / ds))); idx = np.arange(n); keep = ~bul
    if bul.any() and keep.sum() > 0.5 * n:
        for k_ in ('dL', 'dR'): out[k_] = np.interp(idx, np.concatenate([idx[keep] - n, idx[keep], idx[keep] + n]), np.tile(out[k_][keep], 3))
        lab_, nd = ndi.label(bul); print('bulged past the line, drawn across: %d stretches, %d m in all, at %s' % (nd, bul.sum() * ds, [int(np.nonzero(lab_ == q)[0][0] * ds) for q in range(1, nd + 1)]))
W0, W1 = (GUESS['dL'] + GUESS['dR'] if BAND else np.array(d['dL']) + np.array(d['dR'])), out['dL'] + out['dR']
print('width: database middle %.2f m (%.1f to %.1f), photo middle %.2f m (%.1f to %.1f)' % (np.median(W0), W0.min(), W0.max(), np.median(W1), W1.min(), W1.max()))
over = (W1 - W0) > 3.0; wide = []; i = 0      # stretches of 20 m or more read over 3 m wider than the first guess: a pit lane joining, or a misreading
while i < n:
    if not over[i]: i += 1; continue
    j = i
    while j < n and over[j]: j += 1
    if (j - i) * ds >= 20: wide.append([int(i * ds), int(j * ds), round(float((W1 - W0)[i:j].max()), 1)])
    i = j
if wide: print('read over 3 m wider than the guess:', wide)
json.dump({'source': LABEL, 'origin': [cx, cy], 'n': n, 'found': found, 'near': near, 'gaps': gaps, 'wide': wide,
           'dL': [round(float(a), 3) for a in out['dL']], 'dR': [round(float(a), 3) for a in out['dR']]}, open(EDGES, 'w'))
