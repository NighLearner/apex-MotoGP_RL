#!/bin/sh
# The checks every deploy must pass (Gourav, 12 Dec 2026: nothing overlapping, hidden or cut may ever go out again).
# Builds the game, serves that exact build on a spare port, runs every check in tools/deploy/gate-run.mjs against it
# (several at once) and fails if any fails. `npm run deploy` and `npm run deploy:staging` run this first and deploy only when it passes.
# Add a check here whenever a fault reaches players: the list only grows.
#   sh tools/deploy/gate.sh            all checks, three at a time (GATE_JOBS=n for another number)
set -u
cd "$(dirname "$0")/../.." || exit 1
PORT=$(node --input-type=module -e "import net from 'node:net'; const s=net.createServer(); s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})") || exit 2
BASE="http://127.0.0.1:$PORT/" LOG=/tmp/browser-gp-gate-$$
mkdir -p "$LOG"
# the leaderboard and Player hub checks need local laps; a new worktree has none (it then fails after minutes)
[ -f tools/server-data/board.json ] || { echo "gate: tools/server-data/board.json is missing; copy it from ~/Documents/repos/apex-gp/aaa/tools/server-data/"; exit 2; }
free=$(sysctl -n kern.memorystatus_level 2>/dev/null || echo 100)
if [ "$free" -lt 25 ]; then echo "gate: only $free% of memory free; close something and run again"; exit 2; fi
# code hidden after a // comment never runs (tools/checks/comment-check.mjs): checked first, it takes a moment
echo "gate: comments"; node tools/checks/comment-check.mjs >"$LOG/comments.log" 2>&1 || { echo "gate: FAILED: code hidden after a // comment:"; grep -E "^FAIL" "$LOG/comments.log" | head -15; echo "gate: FAILED: nothing is deployed"; exit 1; }
echo "      passed"
# the far AI cars' speeds must exist for every circuit and match its length (tools/checks/far-data-check.mjs)
echo "gate: far AI speeds"; node tools/checks/far-data-check.mjs >"$LOG/far-data.log" 2>&1 || { echo "gate: FAILED: far AI speeds:"; grep -E "^FAIL" "$LOG/far-data.log" | head -15; exit 1; }
# the Keyboard and Stick steering settings must change the 2026 car (player report, 16 Dec 2026)
echo "gate: steering settings"; node tools/physics/steer-sens-check.mjs >"$LOG/steer-sens.log" 2>&1 || { echo "gate: FAILED: steering settings:"; tail -8 "$LOG/steer-sens.log"; exit 1; }
echo "gate: building"; npm run build >"$LOG/build.log" 2>&1 || { echo "gate: FAILED: build (see $LOG/build.log)"; exit 1; }
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port "$PORT" --strictPort >"$LOG/preview.log" 2>&1 & PREVIEW=$!
trap 'kill "$PREVIEW" 2>/dev/null || true' EXIT
trap 'exit 2' INT TERM
ready=0
for i in $(seq 1 60); do
  kill -0 "$PREVIEW" 2>/dev/null || break
  if curl -sf --max-time 3 -o "$LOG/served.html" "$BASE"; then
    if cmp -s dist/index.html "$LOG/served.html"; then ready=1; fi
    break
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then echo "gate: FAILED: preview did not serve the current build (see $LOG/preview.log)"; exit 2; fi
echo "gate: verified local preview at $BASE"
# Include label and icon clearance in normal, hover and keyboard focus states.
# Fail closed if either desktop or phone coverage cannot run.
node --check tools/checks/button-fit.mjs || exit 1
# the checks themselves, several at once: the list lives in tools/deploy/gate-run.mjs
BASE="$BASE" node tools/deploy/gate-run.mjs "$LOG" || { echo "gate: FAILED: nothing is deployed"; exit 1; }
echo "gate: all checks passed"
