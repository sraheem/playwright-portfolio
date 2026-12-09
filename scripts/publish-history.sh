#!/usr/bin/env bash
# Appends this run's history line to history/runs.jsonl on the ci-history
# branch and pushes it. Usage: scripts/publish-history.sh <dir with results.json files>
#
# Runs in CI after the test matrix. Two runs can finish at the same time, so a
# rejected push is retried on top of the other run's commit.
set -euo pipefail

reports_dir=${1:?usage: publish-history.sh <reports dir>}
branch=ci-history
history_file=history/runs.jsonl
worktree=$(mktemp -d)

mapfile -t results < <(find "$reports_dir" -name results.json | sort)
if [ ${#results[@]} -eq 0 ]; then
  echo "No results.json found under $reports_dir; nothing to record." >&2
  exit 1
fi
echo "Results files: ${results[*]}"

# Check out the history branch in a separate worktree, creating it on first use.
if git fetch --depth=1 origin "$branch" 2>/dev/null; then
  git worktree add --detach "$worktree" FETCH_HEAD
else
  echo "Branch $branch does not exist yet; creating it."
  git worktree add --orphan -b "$branch" "$worktree"
fi

for attempt in 1 2 3 4 5; do
  npx tsx scripts/record-run.ts "$worktree/$history_file" "${results[@]}"
  git -C "$worktree" add "$history_file"
  if git -C "$worktree" diff --cached --quiet; then
    echo "History already up to date."
    exit 0
  fi
  git -C "$worktree" commit -q -m "history: run ${GITHUB_RUN_ID:-local} attempt ${GITHUB_RUN_ATTEMPT:-1} (${HEAD_SHA:-${GITHUB_SHA:-local}})"
  if git -C "$worktree" push -q origin "HEAD:refs/heads/$branch"; then
    echo "Pushed to $branch."
    exit 0
  fi
  echo "Push rejected (attempt $attempt); rebuilding on the latest $branch." >&2
  sleep $((attempt * 3))
  git -C "$worktree" fetch -q --depth=1 origin "$branch"
  git -C "$worktree" reset -q --hard FETCH_HEAD
done

echo "Could not push to $branch after 5 attempts." >&2
exit 1
