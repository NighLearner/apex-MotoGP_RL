"""Fetch what stands round a circuit from OpenStreetMap (ODbL, (c) OpenStreetMap contributors) into cache/osm_scene_<id>.json,
the file build.py's real_scene() turns into def.scene (buildings with heights, woods, land use, roads, the coastline).
    python3 osm_scene_fetch.py <circuit> [pad metres = 520]
The box is the lap's bounding box plus the pad, in the same frame as public/circuits/<id>.json (x east, z south, pts[0] at startLonLat)."""
import json, math, os, sys, time, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); CACHE = os.path.join(HERE, 'cache')
cid = sys.argv[1]; pad = float(sys.argv[2]) if len(sys.argv) > 2 else 520.0
c = json.load(open(os.path.join(HERE, '..', '..', 'public', 'circuits', cid + '.json')))
lon_s, lat_s = c['startLonLat']; x0, z0 = c['pts'][0][0], c['pts'][0][1]
phi = math.radians(lat_s)
my = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi); mx = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
xs = [p[0] for p in c['pts']]; zs = [p[1] for p in c['pts']]
west, east = lon_s + (min(xs) - pad - x0) / mx, lon_s + (max(xs) + pad - x0) / mx
north, south = lat_s - (min(zs) - pad - z0) / my, lat_s - (max(zs) + pad - z0) / my
box = f'{south:.5f},{west:.5f},{north:.5f},{east:.5f}'
out = os.path.join(CACHE, f'osm_scene_{cid}.json')
q = f'''[out:json][timeout:300][maxsize:1073741824];(
  way["building"]({box}); relation["building"]({box});
  way["natural"~"^(wood|scrub|heath|grassland|coastline)$"]({box}); relation["natural"="wood"]({box}); way["landuse"="forest"]({box}); relation["landuse"="forest"]({box});
  way["amenity"="parking"]({box});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service|track|pedestrian|cycleway|footway|path|bridleway)$"]({box});
  way["landuse"~"^(farmland|meadow|grass|residential|industrial|commercial|retail|orchard|cemetery|railway)$"]({box});
  way["leisure"~"^(pitch|park|golf_course|sports_centre|garden)$"]({box});
);out geom;'''
servers = ['https://z.overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
for k in range(8):
    srv = servers[k % len(servers)]
    try:
        req = urllib.request.Request(srv, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'circuit-fetch/1.0'})
        body = urllib.request.urlopen(req, timeout=300).read()
        d = json.loads(body)
        if not d.get('elements'): raise ValueError('no elements')
        json.dump(d, open(out, 'w'), separators=(',', ':')); print(cid, srv.split('/')[2], len(d['elements']), 'elements', len(body) // 1000, 'KB ->', out); break
    except Exception as e:
        print(cid, 'try', k, srv.split('/')[2], 'failed:', str(e)[:80], file=sys.stderr); time.sleep(4)
else:
    sys.exit(1)
