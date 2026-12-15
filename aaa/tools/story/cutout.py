# Cuts a figure out of a flat green background (Gemini pictures asked for on #00FF00) and writes a webp with a soft edge.
#   /opt/homebrew/bin/python3.13 tools/story/cutout.py in.png out.webp [height]
# Green is judged by how much the green channel stands above the other two; the edge is softened over a few pixels and
# green light spilled onto hair and shoulders is taken out (green held down to the larger of red and blue).
# The bottom right corner is cleared: Gemini puts a small sparkle mark there.
import sys
import numpy as np
from PIL import Image, ImageFilter

src, out = sys.argv[1], sys.argv[2]
height = int(sys.argv[3]) if len(sys.argv) > 3 else 1100
im = Image.open(src).convert('RGB')
a = np.asarray(im).astype(np.float32)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
over = g - np.maximum(r, b)
alpha = np.clip(1 - (over - 30) / 60, 0, 1)
m = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
alpha = np.asarray(m).astype(np.float32) / 255
H, W = alpha.shape
alpha[int(H * 0.93):, int(W * 0.9):] = 0  # Gemini's sparkle mark sits in the bottom right corner, on the green
g2 = np.minimum(g, np.maximum(r, b) + 6)
rgb = np.stack([r, g2, b], -1)
rgba = np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8)
res = Image.fromarray(rgba, 'RGBA')
box = res.getbbox()
res = res.crop(box)
w = round(res.width * height / res.height)
res = res.resize((w, height), Image.LANCZOS)
res.save(out, 'WEBP', quality=88, method=6)
print(out, res.size)
