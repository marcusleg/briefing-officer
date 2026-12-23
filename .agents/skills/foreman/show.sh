#!/usr/bin/env bash
# Gives an agent that runs without a pane a tab in the foreman's space, named
# after the agent, and gives the keyboard back to the pane that had it.
#
# Usage: show.sh <foreman-terminal> <agent-terminal> <tab-name>
#
# Terminals are addresses (`t7`), not names. Does nothing when the agent
# already has a pane. herdr opens the tab in the space of the focused pane, so
# the foreman's pane takes focus for a moment; without a pane of its own, the
# tab opens in the space the user is in.
set -euo pipefail

foreman=$1
agent=$2
name=$3

pane_of() {
  herdr-app ls | jq -r --arg t "$1" '[.. | objects | select(.terminal? == $t) | .pane][0] // empty'
}

if [ -n "$(pane_of "$agent")" ]; then exit 0; fi

focused=$(herdr-app status | jq -r '.focused_pane // empty')
foreman_pane=$(pane_of "$foreman")
if [ -n "$foreman_pane" ]; then
  herdr-app do pane.focus --pane "$foreman_pane" >/dev/null
fi

result=$(herdr-app do terminal.keep --terminal "$agent" --place tab || true)
tab=$(jq -r '.tab // empty' <<<"$result" 2>/dev/null || true)
if [ -z "$tab" ]; then
  [ -n "$focused" ] && herdr-app do pane.focus --pane "$focused" >/dev/null
  echo "show.sh: $result" >&2
  exit 1
fi

# The tab opens after terminal.keep returns, and takes the keyboard when it
# does: wait for its pane before giving the keyboard back.
for _ in $(seq 50); do
  [ -n "$(pane_of "$agent")" ] && break
  sleep 0.1
done
sleep 0.2
herdr-app do tab.rename --id "$tab" --name "$name" >/dev/null || true
if [ -n "$focused" ]; then
  herdr-app do pane.focus --pane "$focused" >/dev/null
fi
