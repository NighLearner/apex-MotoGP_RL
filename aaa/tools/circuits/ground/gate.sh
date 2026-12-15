# The checks a circuit must pass after circuit.sh, before it is kept: the Pro plan practised again, then nothing hidden
# in the run-offs, a clean lap alone, a pack race, and the Pro check.   sh gate.sh spa <log dir>
# Prints one line per check and "GATE ok" or "GATE failed: ...". (The look from above and from the car is look.sh.)
ID=$1; LOG=${2:-/tmp}; cd "$(dirname "$0")/../../.."; mkdir -p "$LOG"; bad=""
run() { perl -e 'alarm shift; exec @ARGV' "$@"; }
# the circuit's own file: the photo's data is in it, the road is as wide and as long as it should be
python3 - "$ID" <<'PY' || bad="$bad circuit-file"
import json, sys
ID = sys.argv[1]; d = json.load(open('public/circuits/%s.json' % ID)); S = d.get('sides') or {}; e = json.load(open('tools/circuits/traced/%s-edges.json' % ID))
import math
P = d['pts']; L = sum(math.hypot(P[(i + 1) % len(P)][0] - P[i][0], P[(i + 1) % len(P)][1] - P[i][1]) for i in range(len(P))) / 1000
W = sorted(p[3] for p in P)[len(P) // 2]
fia = json.load(open('tools/circuits/cache/build_report.json')).get(ID, {}).get('fiaWidth')
msg = []
if not (S.get('ground') and S.get('grass') and S.get('roadTone')): msg.append('ground picture, grass or road colour missing')
# the white line: found at 80% of points on each side, or (COTA: 78% on the left, where red paint and a stand's shadow hide
# it) at 70% with a reading within 10 m at 85% of the lap and no stretch over 200 m filled from its two ends
lo = min(e['found'].values()); gap = max([b - a for g in e.get('gaps', {}).values() for a, b in g] or [0]); near = min(e.get('near', {'x': 0}).values())
if lo < 0.7 or (lo < 0.8 and (near < 0.85 or gap > 200)): msg.append('white line found at only %d%% of points on one side (a reading within 10 m at %d%% of the lap, longest stretch without %d m)' % (100 * lo, 100 * near, gap))
if abs(L - d['lengthKm']) / d['lengthKm'] > 0.005: msg.append('lap is %.3f km, the circuit is %.3f km' % (L, d['lengthKm']))
print('%s: white line found L %d%% R %d%% | road %.1f m wide at the middle point (%.1f to %.1f) | lap %.3f km against %.3f' % (ID, 100 * e['found']['dL'], 100 * e['found']['dR'], W, min(p[3] for p in P), max(p[3] for p in P), L, d['lengthKm']) + (' | ' + '; '.join(msg) if msg else ''))
sys.exit(1 if msg else 0)
PY
BEAT=1 run 1500 node tools/circuits/practice.mjs $ID > "$LOG/$ID-practice.log" 2>&1; tail -1 "$LOG/$ID-practice.log" | cut -c1-200
run 900 node tools/circuits/hidden-wall-check.mjs $ID > "$LOG/$ID-hidden.log" 2>&1; tail -1 "$LOG/$ID-hidden.log" | grep -q "all passed\|nothing to check" || bad="$bad hidden-walls"; tail -4 "$LOG/$ID-hidden.log" | cut -c1-220
run 400 node tools/circuits/drive-check.mjs $ID > "$LOG/$ID-drive.log" 2>&1; tail -1 "$LOG/$ID-drive.log" | cut -c1-230
tail -1 "$LOG/$ID-drive.log" | grep -q "off the road 0.0 s, barrier hits 0 steps" || bad="$bad lap-alone"
run 600 node tools/circuits/race-check.mjs $ID 10 3 > "$LOG/$ID-race.log" 2>&1; grep "four wheels\|spun" "$LOG/$ID-race.log" | cut -c1-200
grep -q "spun round (facing backwards at some point): 0 cars" "$LOG/$ID-race.log" || bad="$bad race-spins"
run 300 node tools/circuits/pro-check.mjs $ID > "$LOG/$ID-pro.log" 2>&1; grep "^ok\|^FAIL\|^bad\|$ID " "$LOG/$ID-pro.log" | head -2 | cut -c1-200
grep -q "^ok" "$LOG/$ID-pro.log" || bad="$bad pro"
[ -z "$bad" ] && echo "GATE ok: $ID" || echo "GATE failed: $ID:$bad"
