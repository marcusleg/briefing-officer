#!/usr/bin/env bash
# Starts an agent in the harness this session runs in, with its task as its
# first message.
#
# Usage: start-agent.sh <model> <directory> <task> [hc-run-option...]
#   <model>, <directory>  as for agent-command.sh, which prints the command
#   <task>                the agent's first message
#   hc-run-option         more options for `hc run`, such as --name and --label
#
# Prints what `hc run --bg --json` prints: the new terminal, with its `address`.
#
# Claude Code and Pi take the task as the command's last argument. OpenCode
# takes none to start on, so its agent gets the task once it is ready for
# input. When that fails, the terminal is still printed, and the exit status
# is 1: the agent runs without a task.
set -euo pipefail

[[ $# -ge 3 ]] || { echo "usage: start-agent.sh <model> <directory> <task> [hc-run-option...]" >&2; exit 2; }
model=$1
dir=$2
task=$3
shift 3

command=$("$(dirname "$0")/agent-command.sh" "$model" "$dir")
mapfile -t command <<<"$command"
run=(hc run --bg --json --no-notify --cwd "$dir" "$@" "${command[@]}")

if [[ ${command[0]} != opencode ]]; then
  exec "${run[@]}" "$task"
fi

started=$("${run[@]}")
echo "$started"
terminal=$(jq -r .address <<<"$started")
hc wait "$terminal" >/dev/null && hc send "$terminal" "$task" >/dev/null ||
  { echo "start-agent.sh: $terminal started, but its task was not sent" >&2; exit 1; }
