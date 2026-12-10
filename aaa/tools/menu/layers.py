# Turns the captures of tools/menu/stills.mjs into the landing page's layers: the car on its own with see-through edges
# (from the car drawn over black and over white: how much the white shows through is how see-through a pixel is), and
# checks that the garage plus the car put back together match the game's own frame.
#   /opt/homebrew/bin/python3.13 tools/menu/layers.py <capture folder> <team> [out folder]
import sys, numpy as np
from PIL import Image
src, team = sys.argv[1].rstrip('/') + '/', sys.argv[2]; out = (sys.argv[3] if len(sys.argv) > 3 else src).rstrip('/') + '/'
L = lambda n: np.asarray(Image.open(src + n + '.png').convert('RGB')).astype(float)
B, Wt, F, G = L(team + '-black'), L(team + '-white'), L(team + '-full'), L('garage')
white = Wt[5, 5]  # what pure white became after the game's picture steps
a = np.clip(1 - (Wt - B).mean(2) / white.mean(), 0, 1)
a[a < 0.02] = 0
C = np.where(a[..., None] > 0, B / np.maximum(a[..., None], 1e-3), 0).clip(0, 255)
ys, xs = np.nonzero(a); x0, x1, y0, y1 = xs.min() - 4, xs.max() + 5, ys.min() - 4, ys.max() + 5
rgba = np.dstack([C, a * 255]).astype(np.uint8)
Image.fromarray(rgba[y0:y1, x0:x1], 'RGBA').save(out + team + '.png')
back = G * (1 - a[..., None]) + C * a[..., None]
err = np.abs(back - F).mean(2)
print(team, 'car box', x0, y0, x1 - x0, y1 - y0, '| put back vs the game: mean', round(err.mean(), 2), 'of 255, pixels off by >12:', round((err > 12).mean() * 100, 2), '%')
Image.fromarray(back.clip(0, 255).astype(np.uint8)).save(out + team + '-back.png')
import json, os
jp = out + 'cars.json'; boxes = json.load(open(jp)) if os.path.exists(jp) else {}
boxes[team] = [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]; boxes['frame'] = [int(F.shape[1]), int(F.shape[0])]
json.dump(boxes, open(jp, 'w'))
