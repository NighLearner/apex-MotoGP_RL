# One circuit from its aerial photo, start to finish: the road's edges from the white lines, then barriers, ground
# picture, grass colour and road colour (run.sh).   sh circuit.sh spa
# The photo is the one listed for the circuit in sources.json. Afterwards: practice.mjs (the Pro plan), then the checks
# (drive-check, hidden-wall-check, race-check, pro-check) and a look from above and from the car.
set -e
ID=$1; cd "$(dirname "$0")"; PY="env UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= uv run --no-config --with numpy --with pillow --with scipy python"
FLAGS="--realwidth"; [ "$ID" = monza ] && FLAGS="--realwidth --noheights"
rm -f ../traced/$ID-edges.json
python3 gravel_fetch.py $ID || true   # the map's gravel traps, where it has them (build.py reads them)
# The first guess of the edges is the edge database's where it holds the circuit and fits our line well (0.7 m or better,
# root mean square); otherwise the reading starts wide (1.5 m from the line outwards), because a guess 2 m off would
# lock the narrow reading onto a kerb or a run-off's line.
FIT=$(cd .. && python3 build.py $ID $FLAGS | python3 -c "
import sys, json
r = [json.loads(l) for l in sys.stdin if l.startswith('{')][-1]
print('narrow' if r.get('tumRms') is not None and r['tumRms'] <= 0.7 and r['tumMax'] < 12 else 'wide', r.get('tumRms'))")
(cd ../../.. && git checkout -q public/circuits/index.json)
echo "$ID: first guess of the edges: $FIT (reading, fit of the edge database in metres)"
case "$FIT" in wide*) WIDE=1 $PY road_edges.py $ID ;; *) $PY road_edges.py $ID ;; esac
sh run.sh $ID
