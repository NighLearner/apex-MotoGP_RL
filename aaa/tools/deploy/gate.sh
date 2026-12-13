#!/bin/sh
# The checks every deploy must pass (Gourav, 12 Dec 2026: nothing overlapping, hidden or cut may ever go out again).
# Builds the game, serves that exact build on a spare port, runs every check below against it, and stops at the first
# failure. `npm run deploy` and `npm run deploy:staging` run this first and deploy only when it passes.
# Add a check here whenever a fault reaches players: the list only grows.
#   sh tools/deploy/gate.sh            all checks (about 10 minutes)
set -u
cd "$(dirname "$0")/../.." || exit 1
PORT=5398 BASE="http://localhost:5398/" LOG=/tmp/browser-gp-gate
mkdir -p "$LOG"
free=$(sysctl -n kern.memorystatus_level 2>/dev/null || echo 100)
if [ "$free" -lt 25 ]; then echo "gate: only $free% of memory free; close something and run again"; exit 2; fi
# code hidden after a // comment never runs (tools/checks/comment-check.mjs): checked first, it takes a moment
echo "gate: comments"; node tools/checks/comment-check.mjs >"$LOG/comments.log" 2>&1 || { echo "gate: FAILED: code hidden after a // comment:"; grep -E "^FAIL" "$LOG/comments.log" | head -15; echo "gate: FAILED: nothing is deployed"; exit 1; }
echo "      passed"
echo "gate: building"; npm run build >"$LOG/build.log" 2>&1 || { echo "gate: FAILED: build (see $LOG/build.log)"; exit 1; }
npx vite preview --port $PORT --strictPort >"$LOG/preview.log" 2>&1 & PREVIEW=$!
trap 'kill $PREVIEW 2>/dev/null' EXIT INT TERM
for i in $(seq 1 60); do curl -sf -o /dev/null "$BASE" && break; sleep 1; done
fail=0
run() { # name, then the command; each check gets its own time limit so a hung browser cannot stop the gate for ever
  name=$1; shift; echo "gate: $name"
  if BASE="$BASE" perl -e 'alarm 900; exec @ARGV' "$@" >"$LOG/$name.log" 2>&1; then echo "      passed"
  else echo "      FAILED (see $LOG/$name.log):"; grep -E "^(FAIL|  )|cut$|could not" "$LOG/$name.log" | head -15; fail=1; fi
}
# nothing cut, overlapping or covered (a button a tap cannot reach), on every screen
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
run story node tools/checks/story-check.mjs
run story-phone env PHONE=1 node tools/checks/story-check.mjs
# leaderboards: the board, its page, saving a lap and what it is sent with
run leaderboard node tools/checks/board-view-check.mjs
run lap-details env BASE="${BASE}api" node tools/account/lap-info-check.mjs
# phones: touch controls, a race start
run phone-play node tools/phone/phone-check.mjs "$LOG/phone-play"
if [ $fail -ne 0 ]; then echo "gate: FAILED: nothing is deployed"; exit 1; fi
echo "gate: all checks passed"
