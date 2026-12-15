# One circuit from its aerial photo, start to finish: the road's edges from the white lines, then barriers, ground
# picture, grass colour and road colour (run.sh).   sh circuit.sh spa
# The photo is the one listed for the circuit in sources.json. Afterwards: practice.mjs (the Pro plan), then the checks
# (drive-check, hidden-wall-check, race-check, pro-check) and a look from above and from the car.
set -e
ID=$1; cd "$(dirname "$0")"; PY="env UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= uv run --no-config --with numpy --with pillow --with scipy python"
FLAGS="--realwidth"; [ "$ID" = monza ] && FLAGS="--realwidth --noheights"
rm -f ../traced/$ID-edges.json
python3 gravel_fetch.py $ID || true   # the map's gravel traps, where it has them (build.py reads them)
# The first guess of the edges is the edge database's where it holds the current layout: the narrow reading (from 1.2 m
# inside the guess) is tried first. Where it finds the white line at fewer than 80% of points on a side, or the database
# has no entry, the reading starts wide (1.5 m from the map's line outwards) and the better of the two is kept.
# (Spa, database fit 0.84 m: narrow found 94% and 96%; wide locked onto markings inside the road and found 34%.)
FIT=$(cd .. && python3 build.py $ID $FLAGS | python3 -c "
import sys, json
r = [json.loads(l) for l in sys.stdin if l.startswith('{')][-1]
print('database' if r.get('tumRms') is not None and r['tumMax'] < 12 else 'none', r.get('tumRms'))")
(cd ../../.. && git checkout -q public/circuits/index.json)
$PY balance.py $ID
found() { python3 -c "import json;print(int(100*min(json.load(open('../traced/$ID-edges.json'))['found'].values())))"; }
echo "$ID: edge database: $FIT (fit in metres)"
A=0
case "$FIT" in
  database*) $PY road_edges.py $ID ;;
  *) BAND=1 $PY road_edges.py $ID ;;   # no database: the first guess is the band of asphalt about the map's line (road_edges.py)
esac
A=$(found); cp ../traced/$ID-edges.json ../cache/ground/$ID-edges-narrow.json
if [ "$A" -lt 80 ]; then
  WIDE=1 $PY road_edges.py $ID; B=$(found)
  if [ "$A" -ge "$B" ] && [ "$A" -gt 0 ]; then cp ../cache/ground/$ID-edges-narrow.json ../traced/$ID-edges.json; echo "$ID: kept the narrow reading ($A% against $B%)"; else echo "$ID: kept the wide reading ($B% against $A%)"; fi
fi
sh run.sh $ID
