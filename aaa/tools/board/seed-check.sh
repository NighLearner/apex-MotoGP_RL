#!/bin/sh
# Tries the made-up drivers (tools/board/seed.mjs) on the Cloudflare version run locally: adds them, looks at a board,
# tries to claim one of their names, runs the tool a second time, reads the admin page's counts, takes them out again.
#   npx wrangler@4 dev --port 8788      (in another terminal, after npm run build)
#   sh tools/board/seed-check.sh
B=http://localhost:8788
of() { curl -s "$B/api/board?circuit=$1" | python3 -c 'import json,sys; print(json.load(sys.stdin)["of"])'; }
echo "before: $(of interlagos) laps at interlagos, $(of monza) at monza"
SEND=1 BASE=$B node tools/board/seed.mjs | grep -E "^sent|laps by"
echo "after adding: $(of interlagos) at interlagos, $(of monza) at monza"
curl -s "$B/api/board?circuit=monza" | python3 -c 'import json,sys; d=json.load(sys.stdin); print("monza top five:", [(l["handle"], l["time"]) for l in d["laps"][:5]])'
N=$(curl -s "$B/api/board?circuit=interlagos" | python3 -c 'import json,sys; print(json.load(sys.stdin)["laps"][0]["handle"])')
echo "claiming the made-up name $N: $(curl -s -X POST -H 'content-type: application/json' -d "{\"handle\":\"$N\"}" "$B/api/claim")"
echo "a second run: $(SEND=1 BASE=$B node tools/board/seed.mjs | tail -1)"
curl -s -H "Authorization: Bearer local-test-key" "$B/admin/api/summary?since=all" | python3 -c 'import json,sys; b=json.load(sys.stdin)["board"]; print("admin page: real laps", b["laps"], "| made up", b["made_up"])'
echo "seeding without the key: $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{"rows":[]}' "$B/admin/api/seed")"
echo "today's track: $(curl -s "$B/api/daily" | python3 -c 'import json,sys; print(json.load(sys.stdin)["of"])') laps (the made-up drivers set none)"
echo "taking them out: $(UNSEED=1 BASE=$B node tools/board/seed.mjs)"
echo "after: $(of interlagos) laps at interlagos, $(of monza) at monza"
