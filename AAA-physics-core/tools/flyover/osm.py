"""What really stands round a circuit, from OpenStreetMap (ODbL, (c) OpenStreetMap contributors): buildings with their
heights, woods, water, roads, railways and how the land is used (fields, housing, industry, parks), within `pad` metres of the lap, turned into the game's own metres (x east, z south,
the same frame as public/circuits/<id>.json).   python3 osm.py <circuit> [pad]   ->  out/<circuit>_osm.json"""
import json, math, os, sys, time, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
cid = sys.argv[1]; pad = float(sys.argv[2]) if len(sys.argv) > 2 else 700.0
c = json.load(open(os.path.join(HERE, '..', '..', 'public', 'circuits', cid + '.json')))
lon_s, lat_s = c['startLonLat']; x0, z0 = c['pts'][0][0], c['pts'][0][1]
phi = math.radians(lat_s)
my = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi); mx = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
to_game = lambda lon, lat: (round(x0 + (lon - lon_s) * mx, 1), round(z0 - (lat - lat_s) * my, 1))
xs = [p[0] for p in c['pts']]; zs = [p[1] for p in c['pts']]
west, east = lon_s + (min(xs) - pad - x0) / mx, lon_s + (max(xs) + pad - x0) / mx
north, south = lat_s - (min(zs) - pad - z0) / my, lat_s - (max(zs) + pad - z0) / my
box = f'{south:.5f},{west:.5f},{north:.5f},{east:.5f}'
raw = os.path.join(OUT, f'{cid}_osm_raw_{int(pad)}.json')
if not os.path.exists(raw) or os.path.getsize(raw) < 1000:
    q = f'''[out:json][timeout:300][maxsize:1073741824];(
      way["building"]({box}); relation["building"]({box});
      way["natural"="wood"]({box}); relation["natural"="wood"]({box}); way["landuse"="forest"]({box}); relation["landuse"="forest"]({box});
      way["natural"="water"]({box}); relation["natural"="water"]({box}); way["natural"="coastline"]({box});
      way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified)$"]({box});
      way["landuse"~"^(farmland|meadow|grass|residential|industrial|commercial|retail|orchard|cemetery|railway)$"]({box}); relation["landuse"~"^(farmland|meadow|grass|residential|industrial|commercial|retail)$"]({box});
      way["leisure"~"^(pitch|park|golf_course|sports_centre)$"]({box}); way["railway"="rail"]({box});
    );out geom;'''
    servers = ['https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter']
    first = sum(map(ord, cid)) % 3  # circuits fetched side by side start on different servers
    for k in range(12):
        try:
            req = urllib.request.Request(servers[(first + k) % len(servers)], data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'circuit-fetch/1.0'})
            body = urllib.request.urlopen(req, timeout=330).read(); json.loads(body); open(raw, 'wb').write(body); break
        except Exception as e:
            print('retry after', e); time.sleep(10 + 6 * k)
els = json.load(open(raw))['elements']
def rings(e):  # the outer outline(s) of a way or a relation
    if e['type'] == 'way': return [[to_game(p['lon'], p['lat']) for p in e.get('geometry', [])]]
    return [[to_game(p['lon'], p['lat']) for p in m.get('geometry', [])] for m in e.get('members', []) if m.get('role') != 'inner' and m.get('type') == 'way']
def height(t):
    for k in ('height', 'building:height'):
        try: return max(3.0, float(str(t[k]).replace('m', '').strip()))
        except Exception: pass
    try: return max(3.0, float(t['building:levels']) * 3.2 + 1.0)
    except Exception: pass
    kind = t.get('building', 'yes')
    return {'house': 7, 'detached': 7, 'residential': 10, 'apartments': 16, 'industrial': 9, 'warehouse': 9, 'retail': 7, 'commercial': 12, 'church': 18, 'garage': 3, 'garages': 3, 'shed': 3, 'roof': 5, 'grandstand': 12, 'stadium': 14, 'hotel': 20, 'office': 18}.get(kind, 0)
out = {'circuit': cid, 'pad': pad, 'credit': '(c) OpenStreetMap contributors, ODbL 1.0', 'buildings': [], 'woods': [], 'water': [], 'coast': [], 'roads': [], 'land': []}
for e in els:
    t = e.get('tags', {})
    for r in rings(e):
        if len(r) < 2: continue
        if 'building' in t and len(r) >= 4: out['buildings'].append({'p': r, 'h': height(t), 'k': t.get('building', 'yes')})
        elif t.get('natural') == 'wood' or t.get('landuse') == 'forest':
            if len(r) >= 4: out['woods'].append(r)
        elif t.get('natural') == 'water':
            if len(r) >= 4: out['water'].append(r)
        elif t.get('natural') == 'coastline': out['coast'].append(r)
        elif t.get('railway') == 'rail': out['roads'].append({'p': r, 'k': 'rail', 'w': 4.5})
        elif t.get('landuse') or t.get('leisure'):
            if len(r) >= 4: out['land'].append({'p': r, 'k': t.get('landuse') or t.get('leisure')})
        elif 'highway' in t: out['roads'].append({'p': r, 'k': t['highway'], 'w': {'motorway': 14, 'trunk': 12, 'primary': 9, 'secondary': 8, 'tertiary': 7}.get(t['highway'], 5.5)})
json.dump(out, open(os.path.join(OUT, cid + '_osm.json'), 'w'), separators=(',', ':'))
known = sum(1 for b in out['buildings'] if b['h'] > 0)
print(cid, {k: len(v) for k, v in out.items() if isinstance(v, list)}, '| buildings with a known height:', known, '| file', round(os.path.getsize(os.path.join(OUT, cid + '_osm.json')) / 1e6, 1), 'MB')
