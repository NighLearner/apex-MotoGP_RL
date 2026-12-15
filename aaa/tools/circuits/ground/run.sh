# Ground map, barrier lines, grass colour and road colour for a circuit, from the cached aerial photo: sh run.sh monza
# (barriers are measured against the game's own barriers, so the auto lines are taken out first)
set -e; set -o pipefail   # a step that fails behind "| tail" stops the run
ID=${1:-monza}; cd "$(dirname "$0")"; PY="env UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= uv run --no-config --with numpy --with pillow --with scipy python"
FLAGS="--realwidth"; [ "$ID" = monza ] && FLAGS="--realwidth --noheights"   # Monza is flat; the others keep their hills
build() { (cd .. && python3 build.py $ID $FLAGS > /dev/null && cd ../.. && git checkout -q public/circuits/index.json && node tools/circuits/ground/export-track.mjs $ID > tools/circuits/cache/ground/$ID-track.json); }
[ -f ../traced/$ID.json ] || python3 -c "import json;json.dump({'source': 'Read by tools/circuits/ground from the aerial photo named in ground/sources.json; nothing traced by hand.', 'sides': {'areas': [], 'lines': []}}, open('../traced/$ID.json', 'w'), indent=1)"
python3 -c "import json,sys;p='../traced/$ID.json';d=json.load(open(p));d['sides']['lines']=[l for l in d['sides'].get('lines',[]) if not l.get('auto')];json.dump(d,open(p,'w'),indent=1)"
build
$PY walls.py $ID | tail -1
build
$PY ground_map.py $ID | tail -1
# the grass's colour and the road's colour round the lap, read off the photo; then the circuit's file once more, to carry them
$PY grass_map.py $ID | tail -1
$PY road_tone.py $ID | tail -1
build
