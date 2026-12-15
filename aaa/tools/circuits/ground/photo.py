# The aerial photo of a circuit, read in the game's own metres: sample(X, Z) -> colours.
# Which photo each circuit uses, who publishes it and under which licence is in sources.json beside this file; a circuit
# that is not listed there has no photo we may use, and every tool that imports this stops with that message.
# Tiles are web-mercator tiles (256 px), kept in tools/circuits/cache/photo/<id>/ (Monza's first set: its own folder) and
# fetched once, a few at a time, when a tool first asks for the ground they cover:
#   kind 'xyz'  url with {z} {x} {y}
#   kind 'wms'  url with {minx} {miny} {maxx} {maxy} (the tile's box in EPSG:3857 metres) and {size}
#   kind 'cache' nothing is fetched: only the tiles already on disk
# 'zoom' is the level the ground tools read (18, about 0.4 m a pixel: their colour and roughness tests were set at that
# size); 'fine' is the level the white-line reader uses where the photo is sharper than that.
import io, json, math, os, sys, time, threading, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ID = os.environ.get('PHOTO_ID') or next((a for a in sys.argv[1:] if not a.startswith('-')), 'monza')
SOURCES = json.load(open(os.path.join(HERE, 'sources.json')))
if ID not in SOURCES: sys.exit(f'{ID}: no aerial photo listed in tools/circuits/ground/sources.json')
SRC = SOURCES[ID]
LABEL = SRC['label']
DIR = os.path.join(HERE, '../cache', SRC['dir'] if 'dir' in SRC else 'photo/' + ID)
_c = json.load(open(os.path.join(HERE, '../../../public/circuits', ID + '.json')))
lonS, latS = _c['startLonLat']; x0, z0 = _c['pts'][0][0], _c['pts'][0][1]; phi = math.radians(latS)
my = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi); mx = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
R = 20037508.342789244
# A photo taken in cool morning light or haze has a colour cast. balance.py measures it on the asphalt of the lap (taken
# as neutral grey) and writes three multipliers into traced/<id>.json (photoBalance); every reading goes through them.
_tr = os.path.join(HERE, '../traced', ID + '.json')
BAL = (json.load(open(_tr)).get('photoBalance') if os.path.exists(_tr) else None) if not os.environ.get('PHOTO_RAW') else None
MAX_NEW = int(os.environ.get('PHOTO_MAX_TILES', 6000))   # most tiles one run may fetch
_tiles, _new, _failed, _lock = {}, [0], [0], threading.Lock()

def metres(zoom=None):   # the photo's pixel size on the ground at this circuit
    return 2 * R / (256 * 2 ** (zoom or SRC['zoom'])) * math.cos(phi)

# 'ask': the size asked of a wms server per tile (then shrunk to 256). 'alts': endings for the address, tried in turn
# when the server sends its black and white placeholder (Texas's image server does where the sheet it would pick is
# missing; asking for the sheets in another order gets the photo).
ASK = SRC.get('ask', 256)

def _path(z, x, y): return f'{DIR}/{z}_{x}_{y}.jpg'

def _fetch(key):
    z, x, y = key; f = _path(z, x, y)
    if os.path.exists(f) or SRC['kind'] == 'cache': return
    size = 2 * R / 2 ** z
    ask = ASK; alt = 0; alts = [''] + SRC.get('alts', [])
    for attempt in range(3 + len(alts)):
        try:
            url = SRC['url'].format(z=z, x=x, y=y, minx=-R + x * size, maxx=-R + (x + 1) * size, maxy=R - y * size, miny=R - (y + 1) * size, size=ask) + alts[alt % len(alts)]
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', **SRC.get('headers', {})})
            data = urllib.request.urlopen(req, timeout=40).read()
            if data[:2] not in (b'\xff\xd8', b'\x89P') and data[:4] != b'RIFF': raise ValueError('not a picture: ' + data[:80].decode('latin1'))
            if ASK != 256 or SRC.get('alts'):
                im = Image.open(io.BytesIO(data)).convert('RGB'); g = np.asarray(im.convert('L'))
                if SRC.get('alts') and (g < 6).mean() > 0.003 and (g > 249).mean() > 0.003:   # also a tile that is only partly placeholder
                    alt += 1; raise ValueError('the server sent its black and white placeholder, not a photo')
                if ask != 256:
                    out = io.BytesIO(); im.resize((256, 256), Image.BOX).save(out, 'JPEG', quality=93); data = out.getvalue()
            tmp = f + '.part'; open(tmp, 'wb').write(data); os.replace(tmp, f); time.sleep(SRC.get('pause', 0.15)); return
        except Exception as e:
            err = e; time.sleep(1.5 * (attempt + 1))
    with _lock: _failed[0] += 1
    if _failed[0] <= 3: print(f'photo tile {z}/{x}/{y} not fetched: {err}', file=sys.stderr)

def _need(keys):
    miss = [k for k in keys if k not in _tiles and not os.path.exists(_path(*k))]
    if miss and SRC['kind'] != 'cache':
        if _new[0] + len(miss) > MAX_NEW: sys.exit(f'{ID}: this run would fetch more than {MAX_NEW} photo tiles (PHOTO_MAX_TILES)')
        _new[0] += len(miss); os.makedirs(DIR, exist_ok=True)
        print(f'{ID}: fetching {len(miss)} photo tiles ({LABEL})', file=sys.stderr)
        with ThreadPoolExecutor(SRC.get('threads', 4)) as ex: list(ex.map(_fetch, miss))
        if _failed[0]: sys.exit(f'{ID}: {_failed[0]} photo tiles could not be fetched; nothing is read from a photo with holes. Run again later.')
    for k in keys:
        if k not in _tiles:
            f = _path(*k)
            try: _tiles[k] = np.asarray(Image.open(f).convert('RGB')) if os.path.exists(f) else None
            except Exception: _tiles[k] = None

def sample(X, Z_, fine=False):   # game metres (x east, z south), arrays of one shape -> rgb, black where there is no photo
    z = SRC.get('fine', SRC['zoom']) if fine else SRC['zoom']; n = 2 ** z * 256
    lon = lonS + (X - x0) / mx; lat = latS - (Z_ - z0) / my
    px = (lon + 180) / 360 * n; py = (1 - np.log(np.tan(np.radians(lat)) + 1 / np.cos(np.radians(lat))) / np.pi) / 2 * n
    out = np.zeros(X.shape + (3,), np.uint8)
    tx = (px // 256).astype(int); ty = (py // 256).astype(int); ix = (px % 256).astype(int); iy = (py % 256).astype(int)
    keys = sorted(set(zip(tx.ravel().tolist(), ty.ravel().tolist())))
    _need([(z, a, b) for a, b in keys])
    for (a, b) in keys:
        t = _tiles[(z, a, b)]
        if t is None: continue
        m = (tx == a) & (ty == b); out[m] = t[iy[m], ix[m]]
    if BAL: out = np.clip(out.astype(np.float32) * np.array(BAL, np.float32), 0, 255).astype(np.uint8)
    return out
