# Bakes the globe's land picture: public/globe/land.webp, 4096 x 2048, longitude -180..180 left to right, latitude 90..-90
# top to bottom, white = land. From Natural Earth 1:50m (public domain), as cut for doc-maps.
#   /opt/homebrew/bin/python3.13 tools/globe/land.py [path to world50.js]
import json, sys, subprocess, os
from PIL import Image, ImageDraw, ImageFilter
src = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/Movies/doc-maps/lib/data/world50.js')
txt = open(src).read(); d = json.loads(txt[txt.index('register(') + 9:txt.rindex(')')])
W, H, S = 4096, 2048, 2  # drawn at twice the size, then shrunk: smooth coasts
img = Image.new('L', (W * S, H * S), 0); dr = ImageDraw.Draw(img)
def ring(flat): return [((flat[i] + 180) / 360 * W * S, (90 - flat[i + 1]) / 180 * H * S) for i in range(0, len(flat) - 1, 2)]
for poly in d['land']:
    for k, r in enumerate(poly): dr.polygon(ring(r), fill=255 if k == 0 else 0)
for poly in d.get('lakes', []):
    dr.polygon(ring((poly['r'] if isinstance(poly, dict) else poly)[0]), fill=0)
img = img.resize((W, H), Image.LANCZOS)
out = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'globe')
png = os.path.join(out, 'land.png'); img.save(png)
subprocess.run(['cwebp', '-quiet', '-q', '90', '-m', '6', png, '-o', os.path.join(out, 'land.webp')], check=True); os.remove(png)
print('land.webp', os.path.getsize(os.path.join(out, 'land.webp')) // 1024, 'KB')
