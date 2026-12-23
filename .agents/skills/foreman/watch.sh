#!/usr/bin/env bash
# Wakes the foreman when an issue becomes dispatchable or an agent it
# dispatched starts waiting.
#
# Usage: watch.sh <foreman-terminal> <ready-label> [interval-seconds]
#
# Run from the main checkout. Every interval it checks two sets:
#
# - Ready issues: open issues carrying the ready label that are unassigned and
#   have no open blocker. When an issue joins this set (newly labeled,
#   unassigned or unblocked), it sends `ready #<n> ...`, and the foreman
#   runs a pass.
# - Waiting agents: terminals labeled with this foreman whose turn ended
#   (done, or as OpenCode reports it, idle after the first turn), that are
#   blocked or in error, or that finished while their worktree still exists. When an agent joins this set, or waits again on a
#   later turn, it sends `waiting <terminal> ...`, and the foreman updates
#   its attention list.
#
# Members of either set at startup are not announced: the pass that starts the
# watcher handles them.
set -uo pipefail

foreman=$1
ready_label=$2
interval=${3:-60}

ready() {
  gh issue list --label "$ready_label" --state open --limit 200 \
    --json number,assignees,blockedBy \
    --jq '.[] | select((.assignees | length) == 0)
          | select([.blockedBy.nodes[] | select(.state == "OPEN")] | length == 0)
          | .number' | sort
}

# One line per waiting agent, `<terminal>:<turn>`, so the same agent waiting
# again on a later turn counts as new.
waiting() {
  local role terminals=
  for role in implementer errand; do
    terminals+=$(hc ls --all --json --label "foreman.address=$foreman" \
      --label "foreman.role=$role" |
      jq -r '.terminals[]
        | select((.state == "live" and (.status == "done" or .status == "blocked" or .status == "error"
                                         or (.status == "idle" and .turn > 0)))
                 or .state == "finished")
        | [.address, .turn, .state, .cwd] | @tsv')$'\n' || return 1
  done
  while IFS=$'\t' read -r address turn state cwd; do
    [ -n "$address" ] || continue
    # A finished agent whose worktree is gone was cleaned up, not lost.
    if [ "$state" = finished ] && [ ! -d "$cwd" ]; then continue; fi
    echo "$address:$turn"
  done <<<"$terminals" | sort
}

# Prints the lines of $2 that are not in $1.
added() {
  comm -13 <(echo "$1") <(echo "$2") | sed '/^$/d'
}

until seen=$(ready); do sleep "$interval"; done
until agents=$(waiting); do sleep "$interval"; done

while sleep "$interval"; do
  # A failed check (network, rate limit) keeps the last state and tries again.
  if current=$(ready); then
    new=$(added "$seen" "$current" | sed 's/^/#/')
    if [ -z "$new" ] || hc send "$foreman" "ready ${new//$'\n'/ }" >/dev/null; then
      seen=$current
    fi
  fi

  if current=$(waiting); then
    new=$(added "$agents" "$current" | cut -d: -f1 | sort -u)
    if [ -z "$new" ] || hc send "$foreman" "waiting ${new//$'\n'/ }" >/dev/null; then
      agents=$current
    fi
  fi
done
