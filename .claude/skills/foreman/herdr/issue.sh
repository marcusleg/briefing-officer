#!/usr/bin/env bash
# Opens the issue an agent works on in a pane to the right of the agent's.
#
# Usage: issue.sh <agent-terminal> <repo> <issue>
#
# The pane is a terminal running issue.mjs: the issue's title, labels,
# description and comments. Every herdr screen connected to this machine
# shows it. The user closes it like any pane.
set -euo pipefail

terminal=$1
repo=$2
issue=$3

here=$(cd "$(dirname "$0")" && pwd)

pane=$(herdr-app ls | jq -r --arg t "$terminal" \
  '[.. | objects | select(.terminal? == $t) | .pane][0] // empty')
if [ -z "$pane" ]; then
  echo "issue.sh: no pane shows terminal $terminal" >&2
  exit 1
fi

# A split takes the keyboard: give it back to the pane that had it.
focused=$(herdr-app status | jq -r '.focused_pane // empty')
args=$(jq -nc --arg pane "$pane" --arg node "$(command -v node)" --arg s "$here/issue.mjs" \
  --arg r "$repo" --arg n "$issue" \
  '{direction: "right", pane: $pane, argv: [$node, $s, $r, $n, $pane]}')
result=$(herdr-app do pane.split "$args" || true)
if ! jq -e .pane <<<"$result" >/dev/null 2>&1; then
  echo "issue.sh: $result" >&2
  exit 1
fi
# The pane's header names the issue.
title=$(gh issue view "$issue" --repo "$repo" --json title --jq .title || true)
herdr-app do pane.rename "$(jq -nc --arg p "$(jq -r .pane <<<"$result")" --arg n "#$issue $title" \
  '{pane: $p, name: $n}')" >/dev/null || true
if [ -n "$focused" ]; then
  herdr-app do pane.focus "$(jq -nc --arg p "$focused" '{pane: $p}')" >/dev/null
fi
