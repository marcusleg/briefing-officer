#!/usr/bin/env bash
# Installs the foreman panel into herdr and opens it beside the foreman.
#
# Usage: panel.sh <foreman-terminal> <repo> <ready-label>
#
# Run from the main checkout. Installs the foreman's mods into herdr, then
# splits the panel to the right of the foreman's pane unless the pane
# named by the foreman's foreman.panel label still exists.
set -euo pipefail

foreman=$1
repo=$2
ready=$3

"$(dirname "$0")/install.sh"

# herdr lists no mod panes, so ask it to move the panel's border by nothing:
# only a pane that is gone answers `no pane`.
panel=$(hc get "$foreman" --json | jq -r '.labels["foreman.panel"] // empty')
if [ -n "$panel" ]; then
  probe=$(herdr-app do pane.resize "$(jq -nc --arg p "$panel" '{pane: $p, direction: "right", px: 0}')" || true)
  jq -r '.error // empty' <<<"$probe" | grep -q '^no pane' || exit 0
fi

pane=$(herdr-app ls | jq -r --arg t "$foreman" \
  '[.. | objects | select(.terminal? == $t) | .pane][0] // empty')
if [ -z "$pane" ]; then
  echo "panel.sh: no pane shows terminal $foreman" >&2
  exit 1
fi

# A split takes the keyboard: give it back when the foreman had it.
focused=$(herdr-app status | jq -r '.focused_pane // empty')
args=$(jq -nc --arg pane "$pane" --arg f "$foreman" --arg r "$repo" --arg l "$ready" \
  '{direction: "right", pane: $pane, mod: "foreman-panel", props: {foreman: $f, repo: $r, ready: $l}}')
result=$(herdr-app do pane.split "$args" || true)
if jq -e .error <<<"$result" >/dev/null; then
  echo "panel.sh: $result" >&2
  exit 1
fi
hc label "$foreman" "foreman.panel=$(jq -r .pane <<<"$result")" >/dev/null
if [ "$focused" = "$pane" ]; then
  herdr-app do pane.focus "$(jq -nc --arg p "$pane" '{pane: $p}')" >/dev/null
fi
