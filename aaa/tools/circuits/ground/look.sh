# Pictures to judge a circuit by after circuit.sh: the photo against the game from straight above at the biggest pieces
# of open ground, and the view from the car coming up to each.   sh look.sh spa <out dir> [how many spots = 4]
# Needs the dev server (BASE, default http://localhost:5395/). Writes <out>/<id>-look.jpg.
set -e
ID=$1; OUT=$2; N=${3:-4}; cd "$(dirname "$0")"; PY="env UV_INDEX_URL=https://pypi.org/simple UV_EXTRA_INDEX_URL= uv run --no-config --with numpy --with pillow --with scipy python"
BASE=${BASE:-http://localhost:5395/}; mkdir -p "$OUT"
SPOTS=$(python3 - "$ID" "$N" <<'PY'
import json, sys
ID, n = sys.argv[1], int(sys.argv[2])
T = json.load(open('../cache/ground/%s-track.json' % ID)); L = T['len']; N = T['N']; ds = T['ds']
room = [max(a, b) for a, b in zip(T['gameRunL'], T['gameRunR'])]
pick = [0]                                     # the start straight always, then the widest run-offs, 350 m of lap apart
for i in sorted(range(N), key=lambda i: -room[i]):
    if all(min(abs(i - q), N - abs(i - q)) * ds > 350 for q in pick): pick.append(i)
    if len(pick) == n: break
plan = ';'.join('%.0f,%.0f,%d' % (T['x'][i], T['z'][i], 170) for i in pick)
views = ';'.join('%d,0,1.5,%d,0,0.5' % ((i * ds - 90) % L, (i * ds) % L) for i in pick)
print(plan + '|' + views)
PY
)
PLAN=${SPOTS%|*}; VIEWS=${SPOTS#*|}
cd ../../..
clean() { pkill -f browser-gp-look-chrome 2>/dev/null || true; rm -rf /tmp/browser-gp-look-chrome 2>/dev/null || { perl -e 'select(undef,undef,undef,2)'; rm -rf /tmp/browser-gp-look-chrome 2>/dev/null || true; }; }
clean; perl -e 'alarm 500; exec @ARGV' env Q='&all' W=900 H=900 DSF=1 SHARP=1 COVER=1 PLAN="$PLAN" BASE=$BASE node tools/look/stills.mjs "$OUT" $ID 2 2>&1 | tail -2 | cut -c1-1500
clean; perl -e 'alarm 500; exec @ARGV' env Q='&all' W=1280 H=720 DSF=1 SHARP=1 VIEWS="$VIEWS" BASE=$BASE node tools/look/stills.mjs "$OUT" $ID 2 2>&1 | tail -1 | cut -c1-160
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
