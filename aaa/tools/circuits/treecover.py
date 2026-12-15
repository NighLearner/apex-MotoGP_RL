"""Where trees stand round a circuit, from ESA WorldCover (10 m land cover of the whole world, 2021, v200, CC BY 4.0):
the squares of class 10 (tree cover) in a box round the circuit, as one bit each, into cache/treecover_<id>.json.
build.py puts them in the circuit file (scene.trees) and the game plants trees on them.

  UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= uv run --no-config --with rasterio --with numpy \\
      python treecover.py <circuit> <west> <south> <east> <north>

Reads only the window it needs from the 3x3 degree tile on ESA's public bucket (a few MB)."""
import base64, json, math, os, sys
import numpy as np
import rasterio
from rasterio.windows import from_bounds

cid, W, S, E, N = sys.argv[1], *map(float, sys.argv[2:6])
lat_t, lon_t = math.floor(S / 3) * 3, math.floor(W / 3) * 3
tile = f"{'N' if lat_t >= 0 else 'S'}{abs(lat_t):02d}{'E' if lon_t >= 0 else 'W'}{abs(lon_t):03d}"
url = f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif'
with rasterio.open(url) as r:
    win = from_bounds(W, S, E, N, r.transform)
    a, t = r.read(1, window=win), r.window_transform(win)
bits = np.packbits((a == 10).astype(np.uint8), axis=None)
out = dict(source='ESA WorldCover 10 m 2021 v200, class 10 (tree cover), CC BY 4.0', lon0=t.c, lat0=t.f, dlon=t.a, dlat=t.e,
           cols=int(a.shape[1]), rows=int(a.shape[0]), bits=base64.b64encode(bits.tobytes()).decode())
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache', f'treecover_{cid}.json'), 'w'))
print(cid, a.shape, 'tree squares', int((a == 10).sum()))
