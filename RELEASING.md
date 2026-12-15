# How code reaches players

These rules apply to every person and every agent working on Browser GP: Claude sessions, ChatGPT/Codex and helpers.
Read this file before starting work. If it disagrees with an older note anywhere else, this file wins.

## Three kinds of branch

| Branch | What it holds | Who changes it |
|---|---|---|
| `main` | Exactly what runs on browsergp.com. Nothing else. | Only by merging `staging` into it, after Gourav says yes |
| `staging` | What runs on the staging copy (apex-gp-staging.herculeswarrior-in.workers.dev) | Only by merging `release/*` branches into it |
| `release/<short-name>` | One piece of work (one feature or one fix) | The one agent that made it |

Never commit straight to `main` or `staging`. Never deploy from any other branch.

## The steps

1. **Start from production.** `git fetch origin`, then `git switch -c release/<short-name> origin/main`.
   One piece of work per branch, and one agent per branch. Give it its own worktree so agents never share a folder.
2. **Do the work** on that branch. Commit as you go. Push the branch to GitHub so others can see it.
3. **Show Gourav** the design before code and the result after (screenshots), as always.
4. **Into staging.** When the work is done and checked, in your own folder (never check out the `staging` or `main`
   branch itself: two folders on one branch overwrite each other's view of it):
   ```
   git fetch origin
   git switch --detach origin/staging
   git merge --no-ff release/<short-name>
   git push origin HEAD:staging
   ```
   If the push is refused, someone merged first: fetch, `git switch --detach origin/staging` and merge again.
   If the merge clashes, keep both sides' work. If you cannot tell how both can live together, stop and ask Gourav;
   never throw away another agent's changes. Then `npm run deploy:staging` from `aaa/`.
5. **Check on staging.** Look at the change on the staging copy. Other agents' work is there too: make sure you did
   not break theirs.
6. **Into production, only on Gourav's yes.** Announce first (`node tools/deploy/announce.mjs 7` from `aaa/`),
   then at the announced time:
   ```
   git fetch origin
   git switch --detach origin/staging
   git push origin HEAD:main            (refused unless it only moves main forward)
   git fetch origin && cd aaa && npm run deploy
   ```
   `main` only ever moves forward to a commit that was on staging, so production never gets code staging did not run.
7. **After production:** run `LIVE=1 node tools/deploy/check.mjs` about 6 minutes later. Delete your release branch
   once it is in `main`.

Everything on `staging` goes to production together. If one piece on staging is not ready, tell Gourav before
step 6: either wait, or take that piece back out of `staging` with `git revert -m 1 <its merge commit>`.

## What the deploy commands check

`npm run deploy` and `npm run deploy:staging` both run `tools/deploy/deploy.sh`, which refuses to deploy when:

- the folder does not hold exactly GitHub's `main` (production) or `staging` (staging);
- there are uncommitted changes;
- for production: `main` has a commit that `staging` never had;
- another deploy is already running on this Mac (lock folder `~/.browser-gp-deploy.lock`; if no deploy is running
  and the lock is still there, a deploy was killed half-way: delete the folder);
- any check in `tools/deploy/gate.sh` fails.

After a production deploy it tags the commit `prod-YYYYMMDD-HHMM` and pushes the tag, so we always know which commit
is live. To find it: `git tag -l 'prod-*' | tail -1`.

## Urgent fixes

Same path, just quicker: `release/fix-<name>` from `origin/main`, into `staging`, check, into `main`.
No skipping staging.

## Never

- Deploy production from a release branch, `staging`, or a folder with uncommitted changes.
- Force-push `main` or `staging`.
- Reset, rebase or rewrite another agent's branch.
- Deploy without Gourav's yes for that deploy.
