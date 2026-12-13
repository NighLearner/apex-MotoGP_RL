# kerb_read.py <id>: the kerbs as the aerial photo shows them. For both road edges, every 0.5 m round the lap, the
# photo is read from 0.6 m inside the edge to 3 m outside it. A kerb is where red blocks keep coming (one in every four
# blocks is red): its ends are the first and last painted block, its width is the width over which the red shows at half
# its strongest, its block length comes from how often the red repeats, and its colours are read at the middle of the
# blocks (the edges of a block are mixed with its neighbours in a 0.42 m pixel).
# --colours: a kerb is where red, blue OR yellow blocks keep coming; each kerb also gets its colours ('red/white', 'blue/white',
# 'yellow/red', ...) from how much of each colour shows at the middle of its blocks (a colour counts from 30%). Limit: on COTA the
# photo shows a solid red band along most edges, which this still reads as a red kerb. The sixth number of each kerb is the colours,
# left out when they are red/white.
# Prints the kerbs beside the ones in traced/<id>.json; --write puts them there ([side, from, to, width], kerbBlock,
# kerbPhoto = the photo's red, white, green).
import json, sys, os, numpy as np
from scipy import ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from photo import sample
COL = '--colours' in sys.argv; cid = sys.argv[1]; here = os.path.dirname(os.path.abspath(__file__))
t = json.load(open(os.path.join(here, '..', 'cache', 'ground', cid + '-track.json'))); ds = t['ds']; N = t['N']; LEN = t['len']
x, z, nx, nz, hw = (np.array(t[k]) for k in ('x', 'z', 'nx', 'nz', 'hw'))
STEP = 0.5; s = np.arange(0, LEN, STEP); f = s / ds; i = np.floor(f).astype(int) % N; j = (i + 1) % N; w = f - np.floor(f)
lerp = lambda q: q[i] * (1 - w) + q[j] * w
X, Z, NX, NZ, H = lerp(x), lerp(z), lerp(nx), lerp(nz), lerp(hw); L = np.hypot(NX, NZ); NX /= L; NZ /= L
o = np.arange(-0.6, 3.01, 0.1); M = len(s)
out = []; cols = {'red': [], 'green': [], 'white': []}; periods = []
for side, sg in (('L', 1), ('R', -1)):
    d = sg * (H[:, None] + o[None, :]); P = sample(X[:, None] + NX[:, None] * d, Z[:, None] + NZ[:, None] * d).astype(np.float32)
    r, g, b = P[..., 0], P[..., 1], P[..., 2]; v = P.mean(-1)
    red = (r > g + 28) & (r > b + 28) & (v > 120)
    if COL:
        RED = red; BLUE = (b > r + 40) & (b > 120) & (b > g + 10); YEL = (r > 150) & (g > 120) & (b < r - 70) & (b < g - 40) & (v > 130)
        WHITE = (v > 190) & (P.max(-1) - P.min(-1) < 45); red = RED | BLUE | YEL
    row = red.sum(1) >= 4                                            # a red block at least 0.4 m wide at this point
    has = ndi.uniform_filter1d(row.astype(np.float32), int(11 / STEP), mode='wrap') > 0.12   # red keeps coming within 11 m
    has = ndi.binary_closing(np.concatenate([has, has, has]), np.ones(int(8 / STEP)))[M:2 * M]
    lab, n = ndi.label(np.concatenate([has, has]))
    seen = set()
    for k in range(1, n + 1):
        q = np.where(lab == k)[0]; a, e = q[0], q[-1]
        if a >= M or (a % M, e % M) in seen: continue
        seen.add((a % M, e % M)); idx = np.arange(a, e + 1) % M
        if len(idx) * STEP < 12 or row[idx].sum() * STEP < 3: continue
        share = red[idx].mean(0); pk = share.max(); on = np.where(share >= pk / 2)[0]; inner, outer = o[on[0]], o[on[-1]] + 0.1
        mid = int(np.argmax(ndi.uniform_filter1d(share, 5)))
        # the painted blocks run on past the last red one: white, green, white. Ends = where bright paint stops in the middle column
        paint = (v[:, mid] > 200) | red[:, mid] | ((g[:, mid] > r[:, mid] + 6) & (g[:, mid] > b[:, mid] + 14) & (v[:, mid] > 140))
        rr = np.where(row[idx])[0]; a2, e2 = idx[rr[0]], idx[rr[-1]]
        for _ in range(int(7 / STEP)):
            if paint[(a2 - 1) % M]: a2 = (a2 - 1) % M
        for _ in range(int(7 / STEP)):
            if paint[(e2 + 1) % M]: e2 = (e2 + 1) % M
        seg = np.arange(a2, a2 + ((e2 - a2) % M) + 1) % M; line = P[seg, mid]
        rs = red[seg, mid].astype(np.float32) - red[seg, mid].mean()
        if len(seg) > 60:
            ac = np.correlate(rs, rs, 'full')[len(rs) - 1:]; lo, hi = int(6 / STEP), int(14 / STEP)
            if ac[0] > 0 and len(ac) > hi: p = lo + int(np.argmax(ac[lo:hi])); periods.append((p * STEP, ac[p] / ac[0], len(seg)))
        cls = np.where(red[seg, mid], 1, np.where(line.mean(-1) > 225, 2, np.where((line[:, 1] > line[:, 0] + 6) & (line[:, 1] > line[:, 2] + 14) & (line.mean(-1) > 140), 3, 0)))
        la, m = ndi.label(cls > 0); st = 0
        while st < len(cls):                                             # runs of one class: the middle of each
            en = st
            while en + 1 < len(cls) and cls[en + 1] == cls[st]: en += 1
            if cls[st] and en - st >= 2: cols[{1: 'red', 2: 'white', 3: 'green'}[cls[st]]].append(line[(st + en) // 2])
            st = en + 1
        pal = 'red/white'
        if COL:
            c3 = slice(max(0, mid - 1), mid + 2); sg = seg % M
            cnt = {n: float(m[sg][:, c3].sum()) for n, m in (('red', RED), ('blue', BLUE), ('yellow', YEL))}; tot = sum(cnt.values()) or 1
            have = sorted(n for n, c in cnt.items() if c >= 0.3 * tot)
            pal = {('red',): 'red/white', ('blue',): 'blue/white', ('yellow',): 'yellow/white', ('red', 'yellow'): 'yellow/red', ('blue', 'red'): 'blue/red', ('blue', 'yellow'): 'blue/yellow'}.get(tuple(have), 'red/white')
        if pal != 'red/white' and (inner > 0.8 or len(seg) * STEP < 12): pal = 'red/white'     # a coloured kerb stands at the road's edge: further out it is something else (a roof, a car)
        out.append([side, round(float(s[a2])), round(float(s[e2])), round(float(outer - inner), 1), round(float(inner), 1), pal])
out.sort(key=lambda k: k[1])
T = json.load(open(os.path.join(here, '..', 'traced', cid + '.json'))); old = T.get('kerbs', [])
print('kerbs in the photo: side, from, to, width, begins (m from the edge) | the traced one it overlaps')
for k in out:
    m = [q for q in old if q[0] == k[0] and q[1] < k[2] and q[2] > k[1]]
    print(' ', k[0], '%5d %5d  %.1f m wide, from %+.1f  %s' % (k[1], k[2], k[3], k[4], k[5]), '|', m or 'NEW')
for q in old:
    if not any(k[0] == q[0] and q[1] < k[2] and q[2] > k[1] for k in out): print('  traced but not found in the photo:', q)
W = np.array([p[2] for p in periods], float); per = float(np.average([p[0] for p in periods], weights=W)) if periods else 0
print('red repeats every %.2f m (blocks of %.2f m), from %d kerbs: %s' % (per, per / 4, len(periods), ' '.join('%.1f' % p[0] for p in periods)))
photo = {k: [int(round(c)) for c in np.median(np.array(v), 0)] for k, v in cols.items() if len(v)}
print('colours at the middle of the blocks:', {k: (photo[k], len(cols[k])) for k in photo}, '| widths: middle %.1f m' % np.median([k[3] for k in out]))
if '--write' in sys.argv:
    T['kerbs'] = [k[:4] + ([k[5]] if k[5] != 'red/white' else []) for k in out]; T['kerbBlock'] = round(per / 4, 2); T['kerbPhoto'] = photo
    json.dump(T, open(os.path.join(here, '..', 'traced', cid + '.json'), 'w'), separators=(',', ':')); print('written')
