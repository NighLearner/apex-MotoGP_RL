#!/bin/sh
# The checks every deploy must pass (Gourav, 12 Dec 2026: nothing overlapping, hidden or cut may ever go out again).
# Builds the game, serves that exact build on a spare port, runs every check below against it, and stops at the first
# failure. `npm run deploy` and `npm run deploy:staging` run this first and deploy only when it passes.
# Add a check here whenever a fault reaches players: the list only grows.
#   sh tools/deploy/gate.sh            all checks (about 10 minutes)
set -u
cd "$(dirname "$0")/../.." || exit 1
PORT=$(node --input-type=module -e "import net from 'node:net'; const s=net.createServer(); s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})") || exit 2
BASE="http://127.0.0.1:$PORT/" LOG=/tmp/browser-gp-gate
mkdir -p "$LOG"
free=$(sysctl -n kern.memorystatus_level 2>/dev/null || echo 100)
if [ "$free" -lt 25 ]; then echo "gate: only $free% of memory free; close something and run again"; exit 2; fi
# code hidden after a // comment never runs (tools/checks/comment-check.mjs): checked first, it takes a moment
echo "gate: comments"; node tools/checks/comment-check.mjs >"$LOG/comments.log" 2>&1 || { echo "gate: FAILED: code hidden after a // comment:"; grep -E "^FAIL" "$LOG/comments.log" | head -15; echo "gate: FAILED: nothing is deployed"; exit 1; }
echo "      passed"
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
fail=0
run() { # name, then the command; each check gets its own time limit so a hung browser cannot stop the gate for ever
  name=$1; shift; echo "gate: $name"
  if BASE="$BASE" perl -e 'alarm 900; exec @ARGV' "$@" >"$LOG/$name.log" 2>&1; then echo "      passed"
  else echo "      FAILED (see $LOG/$name.log):"; grep -E "^(FAIL|  )|cut$|could not" "$LOG/$name.log" | head -15; fail=1; fi
}
# Include label and icon clearance in normal, hover and keyboard focus states.
# Fail closed if either desktop or phone coverage cannot run.
node --check tools/checks/button-fit.mjs || exit 1
run daily-art node tools/checks/daily-art-check.mjs
run daily-recording node tools/checks/daily-recording-check.mjs
run screens-desktop node tools/checks/cut-check.mjs "$LOG/desktop"
run screens-phone env PHONE=1 node tools/checks/cut-check.mjs "$LOG/phone"
# the race drawn with the window's own shape after leaving the menu (13 Dec 2026: stretched sideways)
run camera-shape node tools/checks/camera-shape-check.mjs
run drive-default node tools/checks/drive-default-check.mjs
# the main menu, its room and every screen the menu leads to
run menu node tools/checks/menu-check.mjs
run news node tools/checks/news-check.mjs
# installing as an app: Chrome's own install rules, the Install button, the iPhone steps, the counts it sends
run install node tools/checks/install-check.mjs
# leaderboards: the board, its page, saving a lap and what it is sent with
run leaderboard node tools/checks/board-view-check.mjs
run lap-details env BASE="${BASE}api" node tools/account/lap-info-check.mjs
# phones: touch controls, a race start
run phone-play node tools/phone/phone-check.mjs "$LOG/phone-play"
if [ $fail -ne 0 ]; then echo "gate: FAILED: nothing is deployed"; exit 1; fi
echo "gate: all checks passed"
