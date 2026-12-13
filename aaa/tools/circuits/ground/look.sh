# Pictures to judge a circuit by after circuit.sh: the photo against the game from straight above at the biggest pieces
# of open ground, and the view from the car coming up to each.   sh look.sh spa <out dir> [how many spots = 4]
# Needs the dev server (BASE, default http://localhost:5395/). Writes <out>/<id>-look.jpg.
set -e
ID=$1; OUT=$2; N=${3:-4}; cd "$(dirname "$0")"; PY="env UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= uv run --no-config --with numpy --with pillow --with scipy python"
BASE=${BASE:-http://localhost:5395/}; mkdir -p "$OUT"
SPOTS=$(python3 - "$ID" "$N" <<'PY'
import json, sys
ID, n = sys.argv[1], int(sys.argv[2])
R = sorted(json.load(open('../cache/ground/%s-regions.json' % ID)), key=lambda r: -r['m2'])
T = json.load(open('../cache/ground/%s-track.json' % ID)); L = T['len']
pick = []
for r in R:   # the biggest areas, no two within 250 m of lap of each other
    m = (r['lap_m'][0] + r['lap_m'][1]) / 2
    if all(min(abs(m - q[0]), L - abs(m - q[0])) > 250 for q in pick): pick.append((m, r))
    if len(pick) == n: break
plan = ';'.join('%.0f,%.0f,%d' % (r['centre'][0], r['centre'][1], max(110, min(220, int(1.6 * (r['lap_m'][1] - r['lap_m'][0]) + 60)))) for m, r in pick)
views = ';'.join('%d,0,1.5,%d,0,0.5' % ((r['lap_m'][0] - 70) % L, (r['lap_m'][0] + 20) % L) for m, r in pick)
print(plan + '|' + views)
PY
)
PLAN=${SPOTS%|*}; VIEWS=${SPOTS#*|}
cd ../../..
rm -rf /tmp/browser-gp-look-chrome; perl -e 'alarm 500; exec @ARGV' env W=900 H=900 DSF=1 SHARP=1 COVER=1 PLAN="$PLAN" BASE=$BASE node tools/look/stills.mjs "$OUT" $ID 2 2>&1 | tail -2 | cut -c1-300
rm -rf /tmp/browser-gp-look-chrome; perl -e 'alarm 500; exec @ARGV' env W=1280 H=720 DSF=1 SHARP=1 VIEWS="$VIEWS" BASE=$BASE node tools/look/stills.mjs "$OUT" $ID 2 2>&1 | tail -1 | cut -c1-160
cd tools/circuits/ground
PHOTO_ID=$ID $PY - "$ID" "$OUT" "$PLAN" <<'PY'
import sys, numpy as np
sys.argv = [sys.argv[0]] + sys.argv[1:]
ID, OUT, PLAN = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path.insert(0, '.'); from photo import sample
from PIL import Image
P = [tuple(float(v) for v in p.split(',')) for p in PLAN.split(';')]; n = 426; k = len(P)
c = Image.new('RGB', (k * 430, 2 * 432 + 246), 'white')
for i, (x, z, s) in enumerate(P):
    ys, xs = np.mgrid[0:n, 0:n]
    c.paste(Image.fromarray(sample(x - s / 2 + (xs + .5) / n * s, z - s / 2 + (ys + .5) / n * s)), (i * 430, 0))
    c.paste(Image.open('%s/%s-plan%d.jpg' % (OUT, ID, i)).convert('RGB').resize((n, n)), (i * 430, 432))
    c.paste(Image.open('%s/%s-view%d.jpg' % (OUT, ID, i)).convert('RGB').resize((n, 240)), (i * 430, 864))
c.save('%s/%s-look.jpg' % (OUT, ID), quality=86); print('%s/%s-look.jpg' % (OUT, ID))
PY
