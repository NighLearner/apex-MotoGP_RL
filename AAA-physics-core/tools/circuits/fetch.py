"""Download every geometry source into cache/. Safe to re-run: files already in cache/ are not fetched again.

  python3 fetch.py            all circuits
  python3 fetch.py monza spa  only these
"""
import json, os, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from circuits import CIRCUITS
from lib import cached, CACHE

BAC = 'https://raw.githubusercontent.com/bacinger/f1-circuits/master/'
TUM = 'https://raw.githubusercontent.com/TUMFTM/racetrack-database/master/'
OVERPASS = 'https://overpass-api.de/api/interpreter'
MV = 'https://api.multiviewer.app/api/v1/circuits/%d/%d'
OPENF1 = 'https://api.openf1.org/v1/'

# Roads a street circuit can run on (footpaths, cycleways and the like are left out).
ROADS = 'raceway|motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|pedestrian|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link'


def bbox_of(feature, pad=0.004):
    c = feature['geometry']['coordinates']
    return (min(p[1] for p in c) - pad, min(p[0] for p in c) - pad, max(p[1] for p in c) + pad, max(p[0] for p in c) + pad)


def overpass(name, query):
    return cached(name, OVERPASS, data=urllib.parse.urlencode({'data': query}).encode(), pause=2.0,
                  ok=lambda b: b.lstrip()[:1] == b'{')


def main():
    want = set(sys.argv[1:])
    todo = [c for c in CIRCUITS if not want or c['id'] in want]

    cached('bacinger_LICENSE.md', BAC + 'LICENSE.md')
    cached('tum_LICENSE', TUM + 'LICENSE')
    feats = {f['properties']['id']: f for f in json.loads(cached('bacinger_f1-circuits.geojson', BAC + 'f1-circuits.geojson'))['features']}

    # GitHub raw files and the MultiViewer API take a few parallel requests without complaint.
    jobs = []
    for c in todo:
        if c['tum']:
            jobs.append((f"tum_{c['tum']}.csv", TUM + f"tracks/{c['tum']}.csv"))
        if c['mv']:
            jobs.append((f"mv_{c['mv']}_2025.json", MV % (c['mv'], 2025)))
    def get(j):
        try:
            cached(j[0], j[1], tries=2)
            return None
        except RuntimeError as e:
            return str(e)
    with ThreadPoolExecutor(4) as ex:
        for err in ex.map(get, jobs):
            if err:
                print('  skipped', err)

    # Overpass allows two slots per address; one request at a time with a pause is the polite way.
    for c in todo:
        s, w, n, e = bbox_of(feats[c['bac']])
        box = f'{s:.5f},{w:.5f},{n:.5f},{e:.5f}'
        overpass(f"osm_raceway_{c['id']}.json", f'[out:json][timeout:60];way["highway"="raceway"]({box});out body geom;')
        print('fetched', c['id'])
    for c in todo:
        try:
            lap = f1_lap(c)
            print('position lap', c['id'], 'none found' if not lap else f"{lap['year']} qualifying, {len(lap['x'])} points")
        except RuntimeError as e:
            print('  skipped', e)


def openf1(name, query):
    # the free tier allows 30 requests a minute
    try:
        return json.loads(cached(name, OPENF1 + query, pause=2.2, tries=2, ok=lambda b: b.lstrip()[:1] == b'['))
    except RuntimeError:
        return []  # OpenF1 answers 404 when it has nothing (a cancelled or future meeting)


def f1_lap(c, years=(2026, 2025, 2024)):
    """One fast qualifying lap of Formula 1 car positions (x east, y north, z up, metres) from the OpenF1 API,
    cut exactly from timing line to timing line. Used for checking only; none of it is shipped."""
    from datetime import datetime, timedelta
    out = os.path.join(CACHE, f"f1lap_{c['id']}.json")
    if os.path.exists(out):
        return json.load(open(out))
    key = c.get('of') or c['mv']
    for year in years:
        ses = [s for s in openf1(f'of_sessions_{key}_{year}.json', f'sessions?circuit_key={key}&year={year}') if s['session_name'] == 'Qualifying']
        if not ses:
            continue
        sk = ses[-1]['session_key']
        laps = [l for l in openf1(f'of_laps_{sk}.json', f'laps?session_key={sk}') if l.get('lap_duration') and l.get('date_start') and not l.get('is_pit_out_lap')]
        for lap in sorted(laps, key=lambda l: l['lap_duration'])[:3]:
            t0 = datetime.fromisoformat(lap['date_start'])
            t1 = t0 + timedelta(seconds=lap['lap_duration'])
            q = lambda t: urllib.parse.quote(t.isoformat())
            loc = openf1(f"of_loc_{sk}_{lap['driver_number']}_{lap['lap_number']}.json",
                         f"location?session_key={sk}&driver_number={lap['driver_number']}&date%3E={q(t0 - timedelta(seconds=1))}&date%3C={q(t1 + timedelta(seconds=1))}")
            S = [(datetime.fromisoformat(r['date']), r['x'] / 10, r['y'] / 10, r['z'] / 10) for r in loc if r['x'] or r['y']]
            if len(S) < 100 or S[0][0] > t0 or S[-1][0] < t1:
                continue

            def at(t):
                for a, b in zip(S, S[1:]):
                    if a[0] <= t <= b[0]:
                        f = (t - a[0]).total_seconds() / max(1e-6, (b[0] - a[0]).total_seconds())
                        return [a[k] + (b[k] - a[k]) * f for k in (1, 2, 3)]
            P = [at(t0)] + [list(r[1:]) for r in S if t0 < r[0] < t1] + [at(t1)]
            doc = dict(year=year, session=sk, driver=lap['driver_number'], lapTime=lap['lap_duration'], x=[p[0] for p in P], y=[p[1] for p in P], z=[p[2] for p in P])
            json.dump(doc, open(out, 'w'))
            return doc
    return None


def fetch_roads(c, feature):
    """All drivable roads round a street circuit (only asked for when the raceway ways do not close the lap)."""
    s, w, n, e = bbox_of(feature, pad=0.002)
    box = f'{s:.5f},{w:.5f},{n:.5f},{e:.5f}'
    return overpass(f"osm_roads_{c['id']}.json", f'[out:json][timeout:90];way["highway"~"^({ROADS})$"]({box});out body geom;')


if __name__ == '__main__':
    main()
