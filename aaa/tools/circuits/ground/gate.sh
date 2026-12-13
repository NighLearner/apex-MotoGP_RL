# The checks a circuit must pass after circuit.sh, before it is kept: the Pro plan practised again, then nothing hidden
# in the run-offs, a clean lap alone, a pack race, and the Pro check.   sh gate.sh spa <log dir>
# Prints one line per check and "GATE ok" or "GATE failed: ...". (The look from above and from the car is look.sh.)
ID=$1; LOG=${2:-/tmp}; cd "$(dirname "$0")/../../.."; mkdir -p "$LOG"; bad=""
run() { perl -e 'alarm shift; exec @ARGV' "$@"; }
BEAT=1 run 1500 node tools/circuits/practice.mjs $ID > "$LOG/$ID-practice.log" 2>&1; tail -1 "$LOG/$ID-practice.log" | cut -c1-200
run 900 node tools/circuits/hidden-wall-check.mjs $ID > "$LOG/$ID-hidden.log" 2>&1; tail -1 "$LOG/$ID-hidden.log" | grep -q "all passed\|nothing to check" || bad="$bad hidden-walls"; tail -4 "$LOG/$ID-hidden.log" | cut -c1-220
run 400 node tools/circuits/drive-check.mjs $ID > "$LOG/$ID-drive.log" 2>&1; tail -1 "$LOG/$ID-drive.log" | cut -c1-230
tail -1 "$LOG/$ID-drive.log" | grep -q "off the road 0.0 s, barrier hits 0 steps" || bad="$bad lap-alone"
run 600 node tools/circuits/race-check.mjs $ID 10 3 > "$LOG/$ID-race.log" 2>&1; grep "four wheels\|spun" "$LOG/$ID-race.log" | cut -c1-200
grep -q "spun round (facing backwards at some point): 0 cars" "$LOG/$ID-race.log" || bad="$bad race-spins"
run 300 node tools/circuits/pro-check.mjs $ID > "$LOG/$ID-pro.log" 2>&1; grep "^ok\|^FAIL\|^bad\|$ID " "$LOG/$ID-pro.log" | head -2 | cut -c1-200
grep -q "^ok" "$LOG/$ID-pro.log" || bad="$bad pro"
[ -z "$bad" ] && echo "GATE ok: $ID" || echo "GATE failed: $ID:$bad"
