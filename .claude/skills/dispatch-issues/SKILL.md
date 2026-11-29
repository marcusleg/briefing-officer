---
name: dispatch-issues
description:
  Start an Opus implementer in its own herdr space and worktree for each
  unblocked ready-for-agent issue, at most 4 at a time; each one implements,
  gets reviewed, merges and cleans up after itself. Run it periodically with
  `/loop 20m /dispatch-issues`.
disable-model-invocation: true
---

# Dispatch issues

Run from the repository's main checkout. One run is one pass; `/loop 20m
/dispatch-issues` repeats it so newly labeled or newly unblocked issues get
picked up. The ready label is the user's approval: dispatch without asking.

Each dispatched issue gets a git worktree, a herdr space with an implementer
that follows [`WORKER.md`](WORKER.md), and an assignee so later passes skip
it. herdr-app and herdr-core (`hc`) are running whenever this skill is
invoked.

## 1. Count free slots

At most **4 implementers** run at once, across all repositories. The
dispatcher labels each implementer's terminal `dispatch.role=implementer`, so
the live ones are:

```sh
hc ls --json --label dispatch.role=implementer
```

Free slots are 4 minus that count. An implementer waiting on the user still
holds its slot.

## 2. Find the candidates

The ready label is the one `docs/agents/triage-labels.md` maps to
`ready-for-agent`; without that file it is `ready-for-agent`.

```sh
gh issue list --label <ready-label> --state open --limit 200 \
  --json number,title,assignees,blockedBy \
  --jq '.[] | select((.assignees | length) == 0)
        | select([.blockedBy.nodes[] | select(.state == "OPEN")] | length == 0)
        | {number, title}'
gh pr list --state open --json headRefName,closingIssuesReferences
git worktree list; git branch --all --list '*issue-*'
```

A **candidate** is a listed issue with no open PR (head branch `issue-<n>` or
closing `#<n>`), no `issue-<n>` branch (local or remote) and no worktree at
`~/.herdr/worktrees/<repo>/issue-<n>`, where `<repo>` is the main checkout's
directory name.

The **batch** is the lowest-numbered candidates, as many as there are free
slots. The rest wait for a later pass.

## 3. Dispatch the batch

With an empty batch, go to step 4. Otherwise, once:

```sh
default=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
repo_id=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
git fetch origin "$default"
```

Then for each issue, in order, run these steps. Retry a failed step once; if
it fails again, record the error, leave whatever it created in place, skip the
issue's remaining steps and move on to the next issue.

1. **Worktree**:
   `git worktree add ~/.herdr/worktrees/<repo>/issue-<n> -b issue-<n> "origin/$default"`
2. **Space**: with `<worktree>` as an absolute path. The task's path is
   relative to the worktree, so each implementer follows the instructions on
   the branch it starts from:

   ```sh
   herdr-app do space.new --name "#<n> <title>" --folder <worktree> --tab implement \
     --argv '["claude","--model","opus","--effort","high","--permission-mode","auto"]' \
     --task "Work on GitHub issue #<n>. Follow .claude/skills/dispatch-issues/WORKER.md." \
     --focus false
   ```

   It prints the new terminal's ID, or `{ "error": ... }`.

3. **Label**:
   `hc label <terminal> dispatch.role=implementer dispatch.repo=$repo_id dispatch.issue=<n>`,
   then `hc get <terminal>` shows it `live` with those labels.
4. **Claim**: `gh issue edit <n> --add-assignee @me`.

Done when every issue in the batch is claimed with a live, labeled
implementer, or has its error recorded.

## 4. Report

When nothing was dispatched and nothing failed, report one line:
`0 dispatched, <running> running, <waiting> waiting for a slot, <skipped> skipped`.

Otherwise list each dispatched issue with its space name and terminal ID, each
failed issue with the step that failed and its error, the candidates waiting
for a slot, and the skipped issues with their reasons.
