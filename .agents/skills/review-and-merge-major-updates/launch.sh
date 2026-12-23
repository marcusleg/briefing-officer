#!/usr/bin/env bash
# Starts one review agent per open major-update PR of Renovate or Dependabot,
# each in its own git worktree and its own herdr space. The agents run in the
# harness this session runs in, on Opus where it has that model: see
# agent-command.sh.
#
# Usage: launch.sh [--dry-run] [PR_NUMBER...]
#   no PR numbers: every open Renovate or Dependabot PR with a major update
#   PR numbers:    only these Renovate or Dependabot PRs, any update type
#   --dry-run:     print what would be started, change nothing
#
# Run from inside the repository. Prints one line per PR: `started`, `skip` or
# `failed`. Exits 1 when a PR failed.
set -euo pipefail

dry_run=false
if [[ ${1:-} == --dry-run ]]; then dry_run=true; shift; fi
for arg; do
  [[ $arg =~ ^[0-9]+$ ]] || { echo "launch.sh: not a PR number: $arg" >&2; exit 2; }
done

skill_dir=$(cd "$(dirname "$0")" && pwd)
# The main checkout comes first, also when this runs from a linked worktree.
repo=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
worktrees="$HOME/.herdr/worktrees/$(basename "$repo")"
cd "$repo"

# Reads `gh pr list --json ...`, prints `review`, number, branch and title of
# each PR to review, and the same with `unknown` for a bot's PR that does not
# say which versions it updates from. A bot's PR comes from a branch of this
# repository: a PR from a fork can imitate the branch name, so it never counts.
#
# A PR is major when Renovate says so, in its branch name (a group of majors) or
# in its table's Update column, which many configurations leave out. It is also
# major when a leading version number goes up:
#   Renovate:   | pkg | `^7.28.4` → `^8.0.0` |
#   Dependabot: "from 5 to 7" in the title or a Bumps/Updates line,
#               or | pkg | `5.1.0` | `7.0.0` | for larger groups
# shellcheck disable=SC2016
select_prs='
  def major_version:
    [match("(?:^|[\\s^~<>=|,v])([0-9]+)(?=$|[\\s.,|-])"; "g").captures[0].string | tonumber] | max;
  def goes_up: (.from | major_version) as $from | (.to | major_version) as $to
    | $from != null and $to != null and $to > $from;

  def is_renovate: .headRefName | startswith("renovate/");
  def is_dependabot: .headRefName | startswith("dependabot/");

  # Release notes follow the first rule in the body and can hold tables too.
  def renovate_rows: .body | gsub("\r"; "") | split("\n---\n")[0] // "" | split("\n")[] | select(startswith("|"));
  def is_renovate_major: (.headRefName | startswith("renovate/major-")) or any(renovate_rows;
    test("\\|\\s*major\\s*\\|")
    or ([capture("`(?<from>[^`]+)`\\s*(?:→|->)\\s*`(?<to>[^`]+)`")] | any(goes_up)));

  def dependabot_updates:
    (.title | capture(" from (?<from>.+?) to (?<to>.+?)(?: in .*)?$")),
    (.body | gsub("\r"; "") | split("\n")[]
      | capture("^(?:Bumps|Updates) .*from (?<from>\\S+) to (?<to>\\S+)"),
        capture("^\\|.*\\| `(?<from>[^`]+)` \\| `(?<to>[^`]+)` \\|"));
  def is_dependabot_major: any(dependabot_updates; goes_up);

  def is_renovate_unknown: any(renovate_rows;
    test("`[^`]+`\\s*(?:→|->)\\s*`[^`]+`")
    or test("\\|\\s*(?:minor|patch|digest|pin|pinDigest|lockFileMaintenance|replacement|rollback|bump)\\s*\\|")) | not;
  # Groups of requirement updates can leave out the old version:
  # "Updates `pkg` to 3.0.0".
  def is_dependabot_unknown:
    ([dependabot_updates] | length) == 0 or (.body | test("(?:^|\n)Updates `[^`]+` to "));

  ($ARGS.positional | map(tonumber)) as $want
  | .[]
  | select(.isCrossRepository | not)
  | select(is_renovate or is_dependabot)
  | (if ($want | length) > 0 then (if .number | IN($want[]) then "review" else empty end)
     elif is_renovate then (if is_renovate_major then "review" elif is_renovate_unknown then "unknown" else empty end)
     else (if is_dependabot_major then "review" elif is_dependabot_unknown then "unknown" else empty end) end) as $verdict
  | [$verdict, .number, .headRefName, .title] | @tsv'

# "chore(deps): update helm release kube-prometheus-stack to v94" -> "kube-prometheus-stack to v94"
# "chore(deps): update ghcr.io/renovatebot/renovate docker tag to v45" -> "renovate to v45"
# "Update dependency @babel/runtime to v8" -> "@babel/runtime to v8"
# "Bump actions/checkout from 5 to 7" -> "checkout to 7"
short_title() {
  sed -E -e 's/^([A-Za-z]+(\([^)]*\))?!?: )?([Uu]pdate|[Bb]ump) (the )?//' \
    -e 's/^(helm release|dependency|module|package|tool|crate) //' \
    -e 's/ (docker tag|image|action|requirement) / /' \
    -e 's/ from .+ to / to /' <<<"$1" |
    awk '$1 !~ /^@/ { n = split($1, p, "/"); $1 = p[n] } { print }'
}

# start <pr> <branch> <title> <name> <dir>
# Sets new_branch to whether it created the local branch.
start() {
  local pr=$1 branch=$2 title=$3 name=$4 dir=$5 task argv result
  new_branch=false
  if git show-ref -q --verify "refs/heads/$branch"; then
    git worktree add -q "$dir" "$branch" &&
      git -C "$dir" merge -q --ff-only "origin/$branch" || return 1
  else
    git worktree add -q --track -b "$branch" "$dir" "origin/$branch" || return 1
    new_branch=true
  fi
  task=$(jq -Rrs --arg pr "$pr" --arg branch "$branch" --arg title "$title" \
    'gsub("\\{\\{PR\\}\\}"; $pr) | gsub("\\{\\{BRANCH\\}\\}"; $branch) | gsub("\\{\\{TITLE\\}\\}"; $title)' \
    "$skill_dir/prompt.md") || return 1
  argv=$("$skill_dir/agent-command.sh" opus "$dir" | jq -Rn '[inputs]') || return 1
  # herdr-app prints its error to stdout.
  result=$(herdr-app do space.new "$(jq -n --arg name "$name" --arg folder "$dir" --arg task "$task" --argjson argv "$argv" \
    '{name: $name, folder: $folder, tab: "review", task: $task, focus: false, argv: $argv}')") || { echo "launch.sh: $result" >&2; return 1; }
}

$dry_run || git fetch -q origin

prs=$(gh pr list --state open --limit 200 --json number,title,headRefName,isCrossRepository,body |
  jq -r "$select_prs" --args "$@")

for pr; do
  grep -q "^review"$'\t'"$pr"$'\t' <<<"$prs" || echo "skip  #$pr: not an open Renovate or Dependabot PR of this repository"
done
if [[ -z $prs ]]; then
  [[ $# -gt 0 ]] || echo "No open major-update PRs."
  exit 0
fi

failed=false
while IFS=$'\t' read -r -u 3 verdict pr branch title; do
  name="#$pr $(short_title "$title")"
  dir="$worktrees/pr-$pr"

  if [[ $verdict == unknown ]]; then
    echo "skip  $name: can't tell whether it is a major update, pass $pr to review it"
  elif [[ -e $dir ]]; then
    echo "skip  $name: $dir already exists"
  elif $dry_run; then
    echo "would start  $name  in $dir"
  elif start "$pr" "$branch" "$title" "$name" "$dir"; then
    echo "started  $name  in $dir"
  else
    # Without its worktree and a branch that can fall behind a force-push, the
    # next run tries this PR again. A branch from before may hold commits.
    [[ ! -e $dir ]] || git worktree remove --force "$dir"
    ! $new_branch || git branch -q -D "$branch"
    echo "failed  $name"
    failed=true
  fi
done 3<<<"$prs"
! $failed
