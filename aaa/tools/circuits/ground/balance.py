# The photo's colour cast, measured on the road: the asphalt of the lap is taken as neutral grey, and the three
# multipliers that make its middle colour grey (at the same brightness) are written to traced/<id>.json (photoBalance),
# which photo.py applies to every reading. Held to 0.85-1.18 a channel; a photo within 3% of neutral is left alone.
#   python balance.py spa   (needs cache/ground/<id>-dense.json)
import json, os, sys, numpy as np
os.environ['PHOTO_RAW'] = '1'
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from photo import sample
ID = sys.argv[1]
if ID == 'monza': sys.exit('monza: its colours were fitted by hand against the photo as it is; no correction')
d = json.load(open(os.path.join(HERE, '../cache/ground', ID + '-dense.json'))); D = np.array(d['D']); cx, cy = d['origin']
t = np.roll(D, -1, 0) - np.roll(D, 1, 0); t /= np.linalg.norm(t, axis=1)[:, None]; nl = np.stack([-t[:, 1], t[:, 0]], 1)
mid = (np.array(d['dL']) - np.array(d['dR'])) / 2
offs = np.array([-1.5, -0.75, 0, 0.75, 1.5])
P = D[::3, None, :] + nl[::3, None, :] * (mid[::3, None] + offs[None, :])[..., None]
px = sample(P[..., 0] - cx, -(P[..., 1] - cy)).reshape(-1, 3).astype(np.float32)
px = px[(px.sum(1) > 120) & (px.max(1) - px.min(1) < 60)]            # not shadow, not paint
m = np.median(px, 0); k = np.clip(m.mean() / m, 0.85, 1.18)
TR = os.path.join(HERE, '../traced', ID + '.json'); T = json.load(open(TR)) if os.path.exists(TR) else {'source': 'Read by tools/circuits/ground from the aerial photo named in ground/sources.json; nothing traced by hand.', 'sides': {'areas': [], 'lines': []}}
if np.abs(k - 1).max() < 0.03: T.pop('photoBalance', None); print('%s: road in the photo %s: neutral enough, no correction' % (ID, m.round().astype(int).tolist()))
else: T['photoBalance'] = [round(float(v), 3) for v in k]; print('%s: road in the photo %s: colour cast taken out with x%s' % (ID, m.round().astype(int).tolist(), T['photoBalance']))
json.dump(T, open(TR, 'w'), indent=1)
