# The half-size copies of the ground pictures (1024 px) that the game shows first (src/world.js).
#   /opt/homebrew/bin/python3.13 tools/textures/half.py        from the game's folder; needs cwebp, numpy and Pillow
# A colour picture is averaged in real light, as the graphics card does when it shrinks the full one; averaged in its
# stored values it comes out darker (the asphalt by 2%). The other two kinds hold numbers, and are averaged as they are.
import numpy as np, subprocess, os, tempfile
from PIL import Image
T = 'public/assets/tex'
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda l: np.where(l <= 0.0031308, l * 12.92, 1.055 * np.power(l, 1 / 2.4) - 0.055)
box = lambda a: a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2, 3).mean(axis=(1, 3))
for n in ['asphalt_track', 'sparse_grass']:
    for kind, args in [('diff', ['-q', '82']), ('nor', ['-q', '90', '-sharp_yuv']), ('arm', ['-q', '82', '-sharp_yuv'])]:
        a = np.asarray(Image.open(f'{T}/{n}_{kind}.jpg').convert('RGB')).astype(np.float64) / 255
        out = srgb(box(lin(a))) if kind == 'diff' else box(a)
        tmp = os.path.join(tempfile.gettempdir(), f'{n}_{kind}_1k.png'); Image.fromarray(np.clip(np.round(out * 255), 0, 255).astype(np.uint8)).save(tmp)
        subprocess.run(['cwebp', '-quiet', '-m', '6', *args, tmp, '-o', f'{T}/{n}_{kind}_1k.webp'], check=True); os.remove(tmp)
        print(f'{os.path.getsize(f"{T}/{n}_{kind}_1k.webp") / 1024:6.0f} KB  {n}_{kind}_1k.webp')
