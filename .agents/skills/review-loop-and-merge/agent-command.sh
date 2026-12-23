#!/usr/bin/env bash
# Prints the command that starts an interactive agent in the harness this
# session runs in, one argument per line, for `hc run` or herdr-app's `argv`.
#
# Usage: agent-command.sh <model> <directory>
#   <model>      fable, opus, sonnet, or another name the harness knows a model by
#   <directory>  where the agent will run, as an absolute path
#
# The harness is the one herdr reports for this session's terminal:
#   Claude Code  claude --model <model> --effort high --permission-mode auto
#   OpenCode     opencode --auto --session <session>
#   Pi           pi --approve --model <model> --thinking high
#
# Each one works at high effort and approves its own tool calls, as far as the
# harness has those settings. A harness that has no model of that name starts
# the agent on the one it would pick itself: OpenCode on this session's model,
# Pi on its default. A line on stderr says so.
#
# The command carries no task, since the harnesses disagree on where one goes:
# send it once the agent is ready, or pass it as herdr-app's `task`.
#
# The same file ships with every skill that starts agents, and CI compares the
# copies.
set -euo pipefail

[[ $# -eq 2 ]] || { echo "usage: agent-command.sh <model> <directory>" >&2; exit 2; }
model=$1
dir=$2

harness=$(hc get "$HC_TERMINAL_ID" --json | jq -r '.status.app // .foreground.name // empty')

case $harness in
  claude-code | claude)
    printf '%s\n' claude --model "$model" --effort high --permission-mode auto
    ;;

  opencode)
    # Its interface takes no model: the session is created with one, in the
    # agent's directory, and the command opens that session.
    own=$(opencode api get "/api/session/$OPENCODE_SESSION_ID" | jq -ce '.data.model')
    # Of this session's provider: the model with that id, else the newest of
    # that family, with its `high` variant where it has one.
    ref=$(opencode api get /api/model | jq -c --arg name "$model" --argjson own "$own" '
      [.data[]
        | select(.providerID == $own.providerID and .enabled)
        | select(.id == $name or ((.family // "") | . == $name or endswith("-" + $name)))]
      | sort_by(.id == $name, .time.released, -(.id | length)) | last
      | if . == null then empty
        else {providerID, id}
          + (if any(.variants[]?; .id == "high") then {variant: "high"} else {} end)
        end')
    if [[ -z $ref ]]; then
      echo "agent-command.sh: OpenCode's $(jq -r .providerID <<<"$own") has no model \"$model\", so the agent starts on this session's $(jq -r .id <<<"$own")" >&2
      ref=$own
    fi
    session=$(opencode api post /api/session --data "$(jq -n --arg dir "$dir" --argjson model "$ref" \
      '{location: {directory: $dir}, model: $model}')" | jq -er '.data.id') ||
      { echo "agent-command.sh: OpenCode created no session in $dir" >&2; exit 1; }
    printf '%s\n' opencode --auto --session "$session"
    ;;

  pi)
    # --approve trusts the directory's own skills and settings, as the checkout
    # it is a worktree of is trusted. Without it, Pi asks at every start.
    if [[ $(pi --list-models "$model" 2>/dev/null | wc -l) -gt 1 ]]; then
      printf '%s\n' pi --approve --model "$model" --thinking high
    else
      echo "agent-command.sh: Pi has no model \"$model\", so the agent starts on Pi's default" >&2
      printf '%s\n' pi --approve --thinking high
    fi
    ;;

  *)
    echo "agent-command.sh: no command for the harness \"$harness\": it starts agents in Claude Code, OpenCode and Pi" >&2
    exit 1
    ;;
esac
