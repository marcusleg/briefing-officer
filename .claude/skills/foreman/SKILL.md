---
name: foreman
description:
  Foreman of the repository's coding agents. Starts an implementer (Opus, or
  the model a `model:` label picks) in its own herdr space and worktree for
  each unblocked ready-for-agent issue, at most 4 at a time; each one
  implements, gets reviewed, merges and reports back, and the foreman cleans
  up after it and fills its slot. Keeps an attention list of its agents that
  need the user, shown in a herdr panel beside it. A watcher wakes it when
  issues become ready or agents start waiting;
  run it with `/loop 20m /foreman` as a safety net.
  Also runs errands: any task the user asks it to hand to another agent, in
  its own space and worktree.
---

# Foreman

You are the **foreman** of the agents working on this repository: you
dispatch issues to implementers, run errands, clean up after both, and are
how they reach the user.

Run from the repository's main checkout. One run is one pass. Passes are
event-driven; `/loop 20m /foreman` repeats them as a safety net. The
ready label is the user's approval: dispatch without asking.

A request from the user to hand any other task to an agent is an **errand**:
follow [`ERRAND.md`](ERRAND.md) instead of running a pass. When the user asks
what needs them, or is done with an agent, follow
[`ATTENTION.md`](ATTENTION.md).

Each dispatched issue gets a git worktree, a herdr space with an implementer
that follows [`WORKER.md`](WORKER.md), and an assignee so later passes skip
it. herdr-app and herdr-core (`hc`) are running whenever this skill is
invoked.

These messages arrive in this session with `hc send`. Act on each right away:

- `merged #<n>` from an implementer whose PR has merged: run a pass. Step 1
  cleans the issue up and step 4 fills its slot.
- `ready #<n> ...` from the watcher (step 0), when issues become ready,
  unassigned and unblocked: run a pass. Step 4 dispatches them if slots are
  free.
- `human attention needed #<n>: ...` from an implementer, or
  `human attention needed <slug>: ...` from an errand, that asks for the user;
  `waiting <terminal> ...` from the watcher, when agents start waiting: update
  the attention list ([`ATTENTION.md`](ATTENTION.md)).
- `clean up <slug>` from the panel (step 0), when the user cleans up an
  errand: clean it up as [`ERRAND.md`](ERRAND.md) describes.

The 20-minute loop catches reports that never arrived, restarts a watcher that
died and reopens a panel the user closed.

Once per pass, with `<repo>` as the main checkout's directory name, run the
**setup**:

```sh
default=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
repo_id=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
git fetch --prune origin
before=$(git rev-parse HEAD)
if [ "$(git branch --show-current)" = "$default" ]; then
  git merge --ff-only "origin/$default"
else
  git fetch origin "$default:$default"
fi
git diff --name-only "$before" HEAD -- pnpm-lock.yaml prisma/
```

Pruning drops references to branches GitHub has deleted, such as a merged
PR's branch, so step 3 does not mistake them for work in progress.

The fast-forward brings the main checkout's `$default` level with GitHub's,
so the foreman runs the merged versions of its own files. With another branch
checked out, it moves `$default` without touching the working tree. When git
refuses (local commits on `$default`, or uncommitted changes the update would
overwrite), the checkout stays as it is: record the error for the report and
go on. When the last command lists files, record for the report that the main
checkout needs `pnpm install` or `pnpm exec prisma generate` before it runs
the app.

## 0. Keep a watcher and the panel running

The watcher, [`watch.sh`](watch.sh), checks every minute and sends this
session `ready #<n> ...` when an issue joins the ready, unassigned and
unblocked set, and `waiting <terminal> ...` when one of its agents starts
waiting. Each foreman has one, running the checkout's current `watch.sh`:

```sh
script=$(git hash-object .claude/skills/foreman/watch.sh)
hc ls --json --label foreman.role=watcher --label foreman.address=$HC_TERMINAL_ID
```

A live watcher whose `foreman.script` label is not `$script` runs an older
`watch.sh`: `hc kill` it. When no live watcher is left, start one, with
`<ready-label>` from step 3:

```sh
hc run --bg --no-notify \
  --label foreman.role=watcher --label foreman.repo=$repo_id \
  --label foreman.address=$HC_TERMINAL_ID --label foreman.script=$script \
  .claude/skills/foreman/watch.sh "$HC_TERMINAL_ID" <ready-label>
```

It ends with this session. A watcher that fails to start does not stop the
pass: record the error for the report.

The **panel**, [`herdr/panel.mjs`](herdr/panel.mjs), sits to the right of
this session's pane and shows the user the attention list, the agents
working, the issues queued for a slot and the issues awaiting triage. It runs
in a terminal on this machine, so every herdr screen connected to it shows
the panel. Clicking an issue awaiting triage starts its triage errand from the
panel itself, with [`herdr/triage.sh`](herdr/triage.sh). The panel ends with
this session. [`herdr/panel.sh`](herdr/panel.sh) opens it when it is not
open, and reopens one running an older version of the checkout's panel:

```sh
.claude/skills/foreman/herdr/panel.sh "$HC_TERMINAL_ID" "$repo_id" <ready-label>
```

A panel that fails to open does not stop the pass: record the error for the
report.

## 1. Clean up merged issues

The foreman owns cleanup: a merged implementer waits for this step to
close its space, so its slot frees up for step 2. A dispatched issue `<n>`
needs cleanup when its PR from branch `issue-<n>` is merged
(`gh pr list --state merged --head issue-<n>`) and it still has either:

- a live implementer of this repository:
  `hc ls --json --label foreman.role=implementer --label foreman.repo=$repo_id`
  lists them, and `hc get <terminal>` gives its `foreman.issue` and
  `herdr.space` labels, or
- a worktree at `~/.herdr/worktrees/<repo>/issue-<n>`.

Clean up each one in this order, whatever state its implementer is in. Closing
the space first stops the implementer before the git steps touch its worktree.
A step whose target is already gone counts as done; retry a failed step once,
then record its error and move on to the next issue.

```sh
herdr-app do space.close --id <space-id> --confirmed true   # with a live implementer
git worktree remove --force ~/.herdr/worktrees/<repo>/issue-<n>
git branch -D issue-<n>
git push origin --delete issue-<n>
```

An issue with a live implementer or worktree whose PR was closed without
merging, or which was closed without a merged PR, stays as it is for the user:
list it in the report.

Then clean up finished errands as [`ERRAND.md`](ERRAND.md) describes.

Done when every merged issue has its space, worktree and branches gone, or its
error recorded.

## 2. Count free slots

At most **4 implementers** run at once, across all repositories. The
foreman labels each implementer's terminal `foreman.role=implementer`, so
the live ones are:

```sh
hc ls --json --label foreman.role=implementer
```

Free slots are 4 minus that count. An implementer waiting on the user still
holds its slot.

## 3. Find the candidates

The ready label is the one `docs/agents/triage-labels.md` maps to
`ready-for-agent`; without that file it is `ready-for-agent`.

```sh
gh issue list --label <ready-label> --state open --limit 200 \
  --json number,title,labels,assignees,blockedBy \
  --jq '.[] | select((.assignees | length) == 0)
        | select([.blockedBy.nodes[] | select(.state == "OPEN")] | length == 0)
        | {number, title, labels: [.labels[].name]}'
gh pr list --state open --json headRefName,closingIssuesReferences
git worktree list; git branch --all --list '*issue-*'
```

A **candidate** is a listed issue with no open PR (head branch `issue-<n>` or
closing `#<n>`), no `issue-<n>` branch (local or remote) and no worktree at
`~/.herdr/worktrees/<repo>/issue-<n>`.

The **batch** is the lowest-numbered candidates, as many as there are free
slots. The rest wait for a later pass.

Each candidate's **model** comes from its labels: `fable` with `model:fable`,
`sonnet` with `model:sonnet`, otherwise `opus`. `docs/agents/triage-labels.md`
says when the user picks which.

## 4. Dispatch the batch

With an empty batch, go to step 5. Otherwise, for each issue, in order, run
these steps. Retry a failed step once; if
it fails again, record the error, leave whatever it created in place, skip the
issue's remaining steps and move on to the next issue.

1. **Worktree**:
   `git worktree add ~/.herdr/worktrees/<repo>/issue-<n> -b issue-<n> "origin/$default"`
2. **Space**: with `<worktree>` as an absolute path. The task's path is
   relative to the worktree, so each implementer follows the instructions on
   the branch it starts from:

   ```sh
   herdr-app do space.new --name "#<n> <title>" --folder <worktree> --tab implement \
     --argv '["claude","--model","<model>","--effort","high","--permission-mode","auto"]' \
     --task "Work on GitHub issue #<n>. Follow .claude/skills/foreman/WORKER.md." \
     --focus false
   ```

   It prints the new terminal's ID, or `{ "error": ... }`.

3. **Label**:
   `hc label <terminal> foreman.role=implementer foreman.repo=$repo_id foreman.issue=<n> foreman.address=$HC_TERMINAL_ID`,
   then `hc get <terminal>` shows it `live` with those labels. The implementer
   sends its `merged #<n>` report to `foreman.address`.
4. **Claim**: `gh issue edit <n> --add-assignee @me`.
5. **Issue**: open the issue beside the implementer, so the user sees what
   it works on when they first visit its space:
   `.claude/skills/foreman/herdr/issue.sh <terminal> $repo_id <n>`. A pane
   that fails to open does not stop the dispatch: record the error for the
   report.

Done when every issue in the batch is claimed with a live, labeled
implementer, or has its error recorded.

## 5. Attention

Follow [`ATTENTION.md`](ATTENTION.md).

## 6. Report

When nothing was dispatched, no errand was removed, the setup recorded
nothing, and nothing failed or was left for the user, report one line:
`0 dispatched, <closed> closed, <running> running, <waiting> waiting for a slot, <skipped> skipped`.

Otherwise list what the setup recorded, a watcher that failed to start, a
panel that failed to open, each closed issue, each dispatched issue with its
space name, model and terminal ID, each failed issue with the step that failed
and its error, each removed errand, the issues and errands left for the user,
the candidates waiting for a slot, and the skipped issues with their reasons.
