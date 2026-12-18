# The fastest qualifying lap of a session from OpenF1 (api.openf1.org, the cars' own speed, throttle, brake, gear and
# revs about 3.7 times a second, plus position): python openf1.py <session_key> <out.json>
import json, sys, urllib.request, datetime as dt
B = 'https://api.openf1.org/v1/'
get = lambda q: json.load(urllib.request.urlopen(B + q, timeout=60))
sk, out = sys.argv[1], sys.argv[2]
laps = [l for l in get(f'laps?session_key={sk}') if l.get('lap_duration') and not l.get('is_pit_out_lap')]
best = min(laps, key=lambda l: l['lap_duration']); dn = best['driver_number']
drv = get(f'drivers?session_key={sk}&driver_number={dn}')[0]
t0 = dt.datetime.fromisoformat(best['date_start']); t1 = t0 + dt.timedelta(seconds=best['lap_duration'])
fmt = lambda t: t.strftime('%Y-%m-%dT%H:%M:%S.%f')
win = lambda kind: get(f'{kind}?session_key={sk}&driver_number={dn}&date>={fmt(t0 - dt.timedelta(seconds=1))}&date<={fmt(t1 + dt.timedelta(seconds=1))}')
car, loc = win('car_data'), win('location')
ts = lambda r: (dt.datetime.fromisoformat(r['date']) - t0).total_seconds()
rows = [r for r in car if 0 <= ts(r) <= best['lap_duration']]
# distance by integrating speed (km/h) over time
d, prev = [], None
for r in rows:
    t = ts(r); d.append(0.0 if prev is None else d[-1] + (r['speed'] + prev[1]) / 2 / 3.6 * (t - prev[0])); prev = (t, r['speed'])
res = {'driver': drv['full_name'], 'team': drv['team_name'], 'lap': best['lap_duration'], 'sectors': [best.get('duration_sector_1'), best.get('duration_sector_2'), best.get('duration_sector_3')],
       't': [round(ts(r), 3) for r in rows], 'd': [round(x, 1) for x in d], 'v': [r['speed'] for r in rows], 'thr': [r['throttle'] for r in rows], 'brk': [r['brake'] for r in rows], 'gear': [r['n_gear'] for r in rows], 'rpm': [r['rpm'] for r in rows], 'drs': [r['drs'] for r in rows],
       'pos': [[round(ts(r), 3), r['x'], r['y']] for r in loc if 0 <= ts(r) <= best['lap_duration']]}
json.dump(res, open(out, 'w'))
print(res['driver'], res['team'], res['lap'], 's; samples', len(rows), '; top', max(res['v']), 'km/h; lowest', min(res['v']), '; distance', round(d[-1]), 'm')
