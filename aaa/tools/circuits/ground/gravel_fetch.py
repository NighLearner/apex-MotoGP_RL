# The gravel and sand traps OpenStreetMap maps at a circuit (ODbL), into cache/osm_gravel_<id>.json, where build.py
# reads them (real_gravel). Not every circuit has them mapped: the count is printed.   python3 gravel_fetch.py spa
# overpass-api.de refuses this address, so two other public Overpass servers are tried in turn.
import json, math, os, sys, time, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); ID = sys.argv[1]
OUT = os.path.join(HERE, '../cache', 'osm_gravel_%s.json' % ID)
if os.path.exists(OUT) and '--again' not in sys.argv: print(ID, 'already fetched'); sys.exit(0)
c = json.load(open(os.path.join(HERE, '../../../public/circuits', ID + '.json')))
lon0, lat0 = c['startLonLat']; x0, z0 = c['pts'][0][0], c['pts'][0][1]; phi = math.radians(lat0)
my = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi); mx = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
lons = [lon0 + (p[0] - x0) / mx for p in c['pts']]; lats = [lat0 - (p[1] - z0) / my for p in c['pts']]
pad = 150 / my; box = '%.5f,%.5f,%.5f,%.5f' % (min(lats) - pad, min(lons) - pad * 1.5, max(lats) + pad, max(lons) + pad * 1.5)
q = f'[out:json][timeout:60];(way["natural"~"^(sand|shingle)$"]({box});way["surface"~"^(gravel|sand|fine_gravel|pebblestone)$"]({box}););out body geom;'
for url in ('https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter') * 3:
    try:
        req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'Mozilla/5.0'})
        b = urllib.request.urlopen(req, timeout=90).read()
        d = json.loads(b); assert 'elements' in d
        open(OUT, 'wb').write(b)
        print(ID, 'mapped sand or gravel areas:', sum(1 for e in d['elements'] if 'highway' not in e.get('tags', {}) and len(e.get('geometry', [])) >= 4), 'from', url.split('/')[2]); sys.exit(0)
    except Exception as e:
        print('  ', url.split('/')[2], 'failed:', str(e)[:100], file=sys.stderr); time.sleep(3)
sys.exit(ID + ': mapped gravel not fetched')
