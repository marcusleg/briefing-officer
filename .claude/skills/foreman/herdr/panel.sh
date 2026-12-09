#!/usr/bin/env bash
# Opens the foreman panel beside the foreman, unless it is already open and
# runs the checkout's current version.
#
# Usage: panel.sh <foreman-terminal> <repo> <ready-label>
#
# Run from the main checkout. The panel, panel.mjs, runs in its own terminal
# split to the right of the foreman's pane and labeled foreman.role=panel, so
# every herdr screen connected to this machine shows it. A panel running an
# older panel.mjs or tui.mjs is closed and opened again.
set -euo pipefail

foreman=$1
repo=$2
ready=$3

here=$(cd "$(dirname "$0")" && pwd)
script=$(cat "$here/panel.mjs" "$here/tui.mjs" | git hash-object --stdin)

for t in $(hc ls --json --label foreman.role=panel --label "foreman.address=$foreman" |
  jq -r '.terminals[].address'); do
  # A terminal that lost its program shows a shell: it is no longer the panel.
  if hc get "$t" --json | jq -e --arg s "$script" \
    '.labels["foreman.script"] == $s and any(.foreground.argv[]?; endswith("/panel.mjs"))' >/dev/null; then
    exit 0
  fi
  hc kill "$t" >/dev/null || true
done

pane=$(herdr-app ls | jq -r --arg t "$foreman" \
  '[.. | objects | select(.terminal? == $t) | .pane][0] // empty')
if [ -z "$pane" ]; then
  echo "panel.sh: no pane shows terminal $foreman" >&2
  exit 1
fi

# A split takes the keyboard: give it back when the foreman had it.
focused=$(herdr-app status | jq -r '.focused_pane // empty')
args=$(jq -nc --arg pane "$pane" --arg node "$(command -v node)" --arg s "$here/panel.mjs" \
  --arg f "$foreman" --arg r "$repo" --arg l "$ready" \
  '{direction: "right", pane: $pane, argv: [$node, $s, $f, $r, $l, $pane]}')
result=$(herdr-app do pane.split "$args" || true)
panel=$(jq -r '.pane // empty' <<<"$result" 2>/dev/null || true)
terminal=$(jq -r '.terminal // empty' <<<"$result" 2>/dev/null || true)
if [ -z "$panel" ] || [ -z "$terminal" ]; then
  echo "panel.sh: $result" >&2
  exit 1
fi
hc label "$terminal" foreman.role=panel "foreman.address=$foreman" \
  "foreman.repo=$repo" "foreman.script=$script" >/dev/null
herdr-app do pane.rename "$(jq -nc --arg p "$panel" '{pane: $p, name: "Foreman"}')" >/dev/null || true
if [ "$focused" = "$pane" ]; then
  herdr-app do pane.focus "$(jq -nc --arg p "$pane" '{pane: $p}')" >/dev/null
fi
