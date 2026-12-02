#!/usr/bin/env bash
# Polls GitHub for issues that became dispatchable and tells the dispatcher.
#
# Usage: watch.sh <dispatcher-terminal> <ready-label> [interval-seconds]
#
# Run from the main checkout. Every interval it lists the open issues carrying
# the ready label that are unassigned and have no open blocker. When an issue
# joins that set (newly labeled, unassigned or unblocked), it sends
# `ready #<n> ...` to the dispatcher terminal, which runs a pass. Issues
# already in the set at startup are not announced: the pass that starts the
# watcher handles them.
set -uo pipefail

dispatcher=$1
label=$2
interval=${3:-60}

ready() {
  gh issue list --label "$label" --state open --limit 200 \
    --json number,assignees,blockedBy \
    --jq '.[] | select((.assignees | length) == 0)
          | select([.blockedBy.nodes[] | select(.state == "OPEN")] | length == 0)
          | .number' | sort
}

until seen=$(ready); do sleep "$interval"; done

while sleep "$interval"; do
  # A failed poll (network, rate limit) keeps the last state and tries again.
  current=$(ready) || continue
  new=$(comm -13 <(echo "$seen") <(echo "$current") | sed '/^$/d; s/^/#/')
  if [ -n "$new" ]; then
    hc send "$dispatcher" "ready $(echo $new)" >/dev/null || continue
  fi
  seen=$current
done
