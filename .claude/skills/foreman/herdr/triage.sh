#!/usr/bin/env bash
# Starts a triage errand for an issue, as ERRAND.md describes, with the issue
# open beside it. The foreman panel runs it when the user clicks an issue
# awaiting triage.
#
# Usage: triage.sh <foreman-terminal> <repo> <issue>
#
# Run from the main checkout. The errand's slug is triage-<issue>, which the
# panel matches to the issue. Starts nothing and fails when the errand's
# worktree exists: a triage of the issue is already running or waits to be
# cleaned up.
set -euo pipefail

foreman=$1
repo=$2
issue=$3

slug=triage-$issue
checkout=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
worktree=$HOME/.herdr/worktrees/$(basename "$checkout")/errand-$slug
if [ -e "$worktree" ]; then
  echo "triage.sh: $worktree exists: a triage of #$issue is already running" >&2
  exit 1
fi

default=$(gh repo view "$repo" --json defaultBranchRef --jq .defaultBranchRef.name)
git fetch --quiet origin "$default"
git worktree add --quiet --detach "$worktree" "origin/$default"

task="/mattpocock-skills:triage #$issue When you need the user, write your question here, run hc send $foreman \"human attention needed $slug: <what you need, in a few words>\" and end your turn."
args=$(jq -nc --arg name "#$issue triage" --arg folder "$worktree" --arg task "$task" \
  '{name: $name, folder: $folder, tab: "errand", task: $task, focus: false,
    argv: ["claude", "--model", "opus", "--effort", "high", "--permission-mode", "auto"]}')
result=$(herdr-app do space.new "$args" || true)
terminal=$(jq -r '.terminal // empty' <<<"$result" 2>/dev/null || true)
if [ -z "$terminal" ]; then
  echo "triage.sh: $result" >&2
  exit 1
fi

hc label "$terminal" foreman.role=errand "foreman.repo=$repo" \
  "foreman.errand=$slug" "foreman.address=$foreman" >/dev/null

# The errand runs without the issue beside it when the pane fails to open.
"$(dirname "$0")/issue.sh" "$terminal" "$repo" "$issue" || true

echo "$terminal"
