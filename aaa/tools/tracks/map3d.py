"""The surroundings of a circuit for its 3D map (the Today's track card): buildings with heights, roads, water, woods and
green land within `pad` metres of the lap, from OpenStreetMap ((c) OpenStreetMap contributors, ODbL), in the game's own
metres, rounded to whole metres and thinned to keep the file small.
    python3 tools/tracks/map3d.py <circuit> [pad]       (fetches with tools/flyover/osm.py when it has no data yet)
writes public/tracks/<circuit>.map.json = { credit, b: [[height, x, z, x, z ...]], r: [[width, x, z ...]], w: [[x, z ...]],
g: [[x, z ...]], c: [[x, z ...]] }  (b buildings, r roads, w water, g woods and parks, c coastline)"""
import json, math, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..')
cid = sys.argv[1]; pad = float(sys.argv[2]) if len(sys.argv) > 2 else 500.0
src = os.path.join(ROOT, 'tools', 'flyover', 'out', cid + '_osm.json')
if 'startLonLat' not in json.load(open(os.path.join(ROOT, 'public', 'circuits', cid + '.json'))):  # a made-up circuit: nothing round it
    dst = os.path.join(ROOT, 'public', 'tracks', cid + '.map.json'); json.dump({'b': [], 'r': [], 'w': [], 'g': [], 'c': []}, open(dst, 'w'), separators=(',', ':')); print(cid, 'made-up circuit: the lap alone'); sys.exit(0)
if not os.path.exists(src) or json.load(open(src)).get('pad', 0) < pad:
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'flyover', 'osm.py'), cid, str(int(pad))], check=True)
d = json.load(open(src)); c = json.load(open(os.path.join(ROOT, 'public', 'circuits', cid + '.json')))
pts = c['pts'][::4]
x0, x1 = min(p[0] for p in pts) - pad, max(p[0] for p in pts) + pad; z0, z1 = min(p[1] for p in pts) - pad, max(p[1] for p in pts) + pad

def near(p):  # within pad of the lap, not just inside its box (cheap: against every 4th point)
    return any((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 < pad * pad for q in pts)
def thin(r, step):  # drop points closer than step to the last kept one, rounded to whole metres
    out = []
    for x, z in r:
        if not (x0 <= x <= x1 and z0 <= z <= z1): continue
        q = (round(x), round(z))
        if not out or math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) >= step: out.append(q)
    return out
flat = lambda r: [v for q in r for v in q]
DEFAULT = {'house': 7, 'detached': 7, 'garage': 3, 'garages': 3, 'shed': 3, 'roof': 5}
b, r, w, g, cst = [], [], [], [], []
for e in d['buildings']:
    p = thin(e['p'][:-1] if e['p'][0] == e['p'][-1] else e['p'], 1.5)
    if len(p) < 3 or not near(p[0]): continue
    h = e['h'] or DEFAULT.get(e['k'], 9)
    b.append([round(min(h, 120))] + flat(p))
for e in d['roads']:
    p = thin(e['p'], 6)
    if len(p) >= 2 and any(near(q) for q in p[:: max(1, len(p) // 4)]): r.append([round(e['w'])] + flat(p))
for e in d['water']:
    p = thin(e, 4)
    if len(p) >= 3: w.append(flat(p))
for e in d['woods'] + [l['p'] for l in d.get('land', []) if l['k'] in ('park', 'grass', 'meadow', 'golf_course', 'pitch', 'orchard', 'cemetery')]:
    p = thin(e, 5)
    if len(p) >= 3: g.append(flat(p))
for e in d.get('coast', []):
    p = thin(e, 5)
    if len(p) >= 2: cst.append(flat(p))
out = {'credit': '(c) OpenStreetMap contributors, ODbL 1.0', 'b': b, 'r': r, 'w': w, 'g': g, 'c': cst}
dst = os.path.join(ROOT, 'public', 'tracks', cid + '.map.json'); os.makedirs(os.path.dirname(dst), exist_ok=True)
json.dump(out, open(dst, 'w'), separators=(',', ':'))
print(cid, {k: len(v) for k, v in out.items() if isinstance(v, list)}, round(os.path.getsize(dst) / 1024), 'KB')
