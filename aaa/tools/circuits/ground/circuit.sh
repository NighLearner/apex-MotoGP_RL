# One circuit from its aerial photo, start to finish: the road's edges from the white lines, then barriers, ground
# picture, grass colour and road colour (run.sh).   sh circuit.sh spa
# The photo is the one listed for the circuit in sources.json. Afterwards: practice.mjs (the Pro plan), then the checks
# (drive-check, hidden-wall-check, race-check, pro-check) and a look from above and from the car.
set -e
ID=$1; cd "$(dirname "$0")"; PY="env UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= uv run --no-config --with numpy --with pillow --with scipy python"
FLAGS="--realwidth"; [ "$ID" = monza ] && FLAGS="--realwidth --noheights"
rm -f ../traced/$ID-edges.json
(cd .. && python3 build.py $ID $FLAGS > /dev/null && cd ../.. && git checkout -q public/circuits/index.json)
$PY road_edges.py $ID
sh run.sh $ID
