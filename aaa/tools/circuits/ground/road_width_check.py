# The road's width in the game against the aerial photo, round the lap.
#   python road_width_check.py monza   (needs cache/ground/<id>-track.json from export-track.mjs)
# At every lap sample the photo is read across the road; the white line at each edge is the brightest, least coloured
# point within 2.5 m of the game's edge. Width in the photo = between the middles of the two lines (the photo's 0.42 m
# pixels cannot resolve a line's own width). Beside a kerb the brightest point may be the kerb's white paint, which
# lies outside the line: corners can read up to a kerb's width too wide.
# Prints the game's width, the photo's width and the difference, lap wide and by 500 m stretch.
import json, os, sys, numpy as np
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from photo import sample
ID = sys.argv[1] if len(sys.argv) > 1 else 'monza'
T = json.load(open(os.path.join(HERE, '../cache/ground', ID + '-track.json')))
x, z, nx, nz, hw = (np.array(T[k]) for k in ('x', 'z', 'nx', 'nz', 'hw')); N, ds = len(x), T['ds']
LINE = 0.25   # the game paints its white line this far inside the road's edge
offs = np.arange(-2.5, 2.51, 0.1); res = {}
for sgn, name in ((1, 'left'), (-1, 'right')):
    d = sgn * (hw[:, None] + offs[None, :])
    px = sample(x[:, None] + nx[:, None] * d, z[:, None] + nz[:, None] * d).astype(np.float32)
    v = px.mean(-1); sat = px.max(-1) - px.min(-1)
    white = np.where((sat < 32) & (px.sum(-1) > 0), v, 0); white = ndi.uniform_filter1d(white, 3, axis=1)
    k = white.argmax(1); peak = white[np.arange(N), k]
    base = np.median(v[:, :12], 1)                       # the asphalt just inside the edge
    ok = (peak > 150) & (peak > base + 45) & (k > 2) & (k < len(offs) - 3)
    res[name] = (np.where(ok, offs[k] + LINE, np.nan), ok)   # the photo's line against the game's line
L, R = res['left'][0], res['right'][0]; both = ~np.isnan(L) & ~np.isnan(R)
game = 2 * (hw - LINE); photo = game + L + R; diff = L + R   # both between the lines' middles
med = lambda a: np.nanmedian(a)
print('white line found: left %d%%, right %d%%, both %d%% of %d samples' % (100 * res['left'][1].mean(), 100 * res['right'][1].mean(), 100 * both.mean(), N))
print('the game\'s line against the photo\'s line (metres, + = the photo\'s line lies further out): left %+.2f (spread %.2f), right %+.2f (spread %.2f)' % (med(L), np.nanstd(L), med(R), np.nanstd(R)))
print('width between the white lines: game %.2f m, photo %.2f m (middle of the lap); photo minus game: middle %+.2f m, 80%% of the lap between %+.2f and %+.2f' % (med(game[both]), med(photo[both]), med(diff[both]), np.nanquantile(diff[both], 0.1), np.nanquantile(diff[both], 0.9)))
per = int(500 / ds)
for a in range(0, N, per):
    m = both[a:a + per]
    if m.sum() > 20: print('  %4d-%4d m: game %.1f  photo %.1f  (%+.2f)  from %d%% of samples' % (a * ds, min(N, a + per) * ds, med(game[a:a + per][m]), med(photo[a:a + per][m]), med(diff[a:a + per][m]), 100 * m.mean()))
json.dump({'left': [None if np.isnan(v_) else round(float(v_), 2) for v_ in L], 'right': [None if np.isnan(v_) else round(float(v_), 2) for v_ in R]}, open(os.path.join(HERE, '../cache/ground', ID + '-width.json'), 'w'))
