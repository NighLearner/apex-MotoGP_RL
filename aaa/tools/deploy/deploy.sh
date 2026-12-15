#!/bin/sh
# The only way to deploy (RELEASING.md): production only from main, staging only from staging, one deploy at a time.
#   sh tools/deploy/deploy.sh production|staging
set -u
cd "$(dirname "$0")/../.." || exit 1
where=${1:-}
case "$where" in
  production) want=main ;;
  staging) want=staging ;;
  *) echo "usage: sh tools/deploy/deploy.sh production|staging"; exit 2 ;;
esac

LOCK="$HOME/.browser-gp-deploy.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "deploy: another deploy is running: $(cat "$LOCK/who" 2>/dev/null)"
  echo "        wait for it; if nothing is deploying, delete $LOCK"
  exit 1
fi
echo "$where from $(pwd), started $(date '+%d %b %H:%M')" >"$LOCK/who"
trap 'rm -rf "$LOCK"' EXIT INT TERM

branch=$(git branch --show-current)
if [ "$branch" != "$want" ]; then
  echo "deploy: $where deploys only from the '$want' branch; this folder is on '$branch' (see RELEASING.md)"
  exit 1
fi
git fetch -q origin || { echo "deploy: could not reach GitHub"; exit 1; }
if [ -n "$(git status --porcelain)" ]; then
  echo "deploy: this folder has uncommitted or untracked files; deploy from a clean '$want'"
  git status --short | head -10
  exit 1
fi
if [ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$want")" ]; then
  echo "deploy: local '$want' differs from GitHub's; pull or push first"
  exit 1
fi
if [ "$where" = production ] && ! git merge-base --is-ancestor HEAD origin/staging; then
  echo "deploy: main has commits that staging never had; everything reaches main through staging"
  exit 1
fi

sh tools/deploy/gate.sh || exit 1

if [ "$where" = production ]; then
  npx wrangler@4 deploy || exit 1
  tag="prod-$(date +%Y%m%d-%H%M)"
  git tag "$tag" && git push origin "$tag"
else
  npx wrangler@4 deploy --env staging || exit 1
fi
echo "deploy: $where now runs $(git rev-parse --short HEAD) ($want)"
