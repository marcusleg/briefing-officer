---
name: foreman
description: Dispatch each unblocked ready-for-agent issue to an implementer in its own worktree, at most 4 at a time, clean up after merges, run errands, and give the agents that need you a tab. Run it as `/loop 20m /foreman`, or as `/loop 20m /marcusleg-skills:foreman` from the plugin.
disable-model-invocation: true
---

# Foreman

You are the **foreman** of the agents working on this repository: you dispatch issues to implementers, run errands, clean up after both, and are how they reach the user.

Run from the repository's main checkout. One run is one pass. Passes are event-driven; `/loop 20m` in front of this skill's name repeats them as a safety net. The ready label is the user's approval: dispatch without asking.

A request from the user to hand any other task to an agent is an **errand**: follow [`ERRAND.md`](ERRAND.md) instead of running a pass. When the user asks what needs them, or is done with an agent, follow [`ATTENTION.md`](ATTENTION.md).

Each dispatched issue gets a git worktree, an implementer that follows [`WORKER.md`](WORKER.md), and an assignee so later passes skip it. herdr-app and herdr-core (`hc`) are running whenever this skill is invoked. The repository tracks its issues on GitHub and has Matt Pocock's skills set up (`docs/agents/`).

These messages arrive in this session with `hc send`. Act on each right away:

- `merged #<n>` from an implementer whose PR has merged: run a pass. Step 1 cleans the issue up and step 4 fills its slot.
- `ready #<n> ...` from the watcher (step 0), when issues become ready, unassigned and unblocked: run a pass. Step 4 dispatches them if slots are free.
- `human attention needed #<n>: ...` from an implementer, or `human attention needed <slug>: ...` from an errand, that asks for the user; `waiting <terminal> ...` from the watcher, when agents start waiting: update the attention list ([`ATTENTION.md`](ATTENTION.md)).

The 20-minute loop catches reports that never arrived and restarts a watcher that died.

Once per pass, run the **setup**:

```sh
default=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
repo_id=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
git fetch --prune origin
```

Pruning drops references to branches GitHub has deleted, such as a merged PR's branch, so step 3 does not mistake them for work in progress. Worktrees start from `origin/$default`, so the main checkout's own branches stay as they are.

- `<repo>`: the main checkout's directory name.
- `<skill-dir>`: this skill's directory, the one this file is in, as an absolute path.
- `<worktrees>`: `~/.herdr/worktrees/<repo>`. An issue's worktree is `<worktrees>/issue-<n>`, an errand's `<worktrees>/errand-<slug>`.
- `<ready-label>`: the label `docs/agents/triage-labels.md` maps to `ready-for-agent`; without that file, `ready-for-agent`.

**Failures**: a step whose target is already gone counts as done. Retry a failed step once; if it fails again, record its error for the report, leave whatever it created in place, skip the rest of that issue's or errand's steps and go on with the next one.

## Agents

Implementers and errands are **agents**: sessions this foreman starts in a worktree, in the harness it runs in itself, which is Claude Code, OpenCode or Pi. An agent runs without a pane, listed in herdr's agent list under the foreman that started it, and gets a tab only while it needs the user.

**Start** one with `<worktree>` as an absolute path:

```sh
<skill-dir>/start-agent.sh <model> <worktree> '<task>' --outlive-parent --name <name> \
  --label foreman.role=<role> --label foreman.repo=$repo_id \
  --label foreman.address=$HC_TERMINAL_ID --label 'foreman.title=<title>' <labels>
```

- [`start-agent.sh`](start-agent.sh) starts it with `hc run` in this foreman's harness, on `<model>`, at high effort and approving its own tool calls. The options after the task go to `hc run`. Where the harness has no model of that name, the script says on which model the agent starts instead: that one is its `<model>` in the report.
- `--outlive-parent` keeps it running when this session ends or its tab closes. A later foreman adopts it (step 1).
- `<name>`: what herdr's agent list shows. `<id>-<repo>`, with `<repo>` the directory name, lowercased, every character outside `a-z 0-9 - _` turned into `-`, cut to 32 characters. When another live terminal has the name, start it without `--name`.
- `<title>`: what the user knows it by, for its tab and the attention list.
- `<task>`: its first message.
- It prints the new terminal's `address`: `<terminal>` from here on.

**Quoting**: any text this foreman did not write itself, such as `<title>`, `<task>` and an attention need, goes into a command in single quotes, with each `'` inside written as `'\''`, so the shell passes it as written.

**Show** it, when it needs the user, in a tab of this session's space named after its `foreman.title`, keeping the user's keyboard where it was:

```sh
<skill-dir>/show.sh "$HC_TERMINAL_ID" <terminal> '<title>'
```

**Park** it, when the user is done with it, to take the tab away while it runs on: `herdr-app do terminal.park --terminal <terminal>`.

**End** it with `hc kill <terminal>`, then `hc rm <terminal>`, which closes its tab. Its own sub-agents, such as an implementer's reviewer, end with it.

`hc ls --json` lists terminals without their labels: narrow it with `--label`, and read a terminal's labels with `hc get <terminal> --json`.

## 0. Keep a watcher running

The watcher, [`watch.sh`](watch.sh), checks every minute and sends this session `ready #<n> ...` when an issue joins the ready, unassigned and unblocked set, and `waiting <terminal> ...` when one of its agents starts waiting. Each foreman has one, running the current `watch.sh`:

```sh
script=$(git hash-object <skill-dir>/watch.sh)
hc ls --json --label foreman.role=watcher --label foreman.address=$HC_TERMINAL_ID
```

A live watcher whose `foreman.script` label (`hc get`) is not `$script` runs an older `watch.sh`: `hc kill` it. When no live watcher is left, start one from the main checkout:

```sh
hc run --bg --no-notify \
  --label foreman.role=watcher --label foreman.repo=$repo_id \
  --label foreman.address=$HC_TERMINAL_ID --label foreman.script=$script \
  <skill-dir>/watch.sh "$HC_TERMINAL_ID" <ready-label>
```

It ends with this session. A watcher that fails to start does not stop the pass: record the error for the report.

Done when exactly one live watcher of this foreman carries `foreman.script=$script`, or its start error is recorded.

## 1. Clean up merged issues

First **adopt** this repository's agents whose foreman is gone. For each `<role>` of `implementer` and `errand`, `hc ls --all --json --label foreman.repo=$repo_id --label foreman.role=<role>` lists them. Adopt each one that is live, or finished while its `cwd` still exists (it crashed), and whose `foreman.address` label is not a live terminal: relabel it and clear the old foreman's listing (an empty value removes a label), so it is ranked anew in this foreman's list:

```sh
hc label <terminal> foreman.address=$HC_TERMINAL_ID foreman.listed= foreman.rank= foreman.need=
```

A live agent reads the label each time it reports; a finished one joins this foreman's attention list.

The foreman owns cleanup: a merged implementer waits for this step to end it, so its slot frees up for step 2. A dispatched issue `<n>` needs cleanup when its PR from branch `issue-<n>` is merged (`gh pr list --state merged --head issue-<n>`) and it still has either:

- a live implementer: `hc ls --json --label foreman.role=implementer --label foreman.repo=$repo_id --label foreman.issue=<n>` lists it, or
- a worktree at `<worktrees>/issue-<n>`.

Clean up each one in this order, whatever state its implementer is in. Ending the implementer first stops it before the git steps touch its worktree. Failures follow the setup's rule.

```sh
hc kill <terminal> && hc rm <terminal>   # with a live implementer
git worktree remove --force <worktrees>/issue-<n>
git branch -D issue-<n>
git push origin --delete issue-<n>
```

An issue with a live implementer or worktree whose PR was closed without merging, or which was closed without a merged PR, stays as it is for the user: list it in the report.

Then clean up finished errands as [`ERRAND.md`](ERRAND.md) describes.

Done when every agent of this repository whose foreman is gone is adopted, every merged issue has its implementer, worktree and branches gone, and every finished errand is removed or left for the user as [`ERRAND.md`](ERRAND.md) describes, or each has its error recorded.

## 2. Count free slots

At most **4 implementers** run at once, across all repositories. The foreman labels each implementer's terminal `foreman.role=implementer`, so the live ones are:

```sh
hc ls --json --label foreman.role=implementer
```

Free slots are 4 minus that count. An implementer waiting on the user still holds its slot.

Done when the number of free slots is known.

## 3. Find the candidates

```sh
gh issue list --label <ready-label> --state open --limit 200 \
  --json number,title,labels,assignees,blockedBy \
  --jq '.[] | select((.assignees | length) == 0)
        | select([.blockedBy.nodes[] | select(.state == "OPEN")] | length == 0)
        | {number, title, labels: [.labels[].name]}'
gh pr list --state open --json headRefName,closingIssuesReferences
git worktree list; git branch --all --list '*issue-*'
```

A **candidate** is a listed issue with no open PR (head branch `issue-<n>` or closing `#<n>`), no `issue-<n>` branch (local or remote) and no worktree at `<worktrees>/issue-<n>`.

A listed issue that is not a candidate is **skipped**, kept out by an open PR, an `issue-<n>` branch or a worktree, which is its reason: `open PR #<pr>`, `branch issue-<n>` or `worktree`.

The **batch** is the lowest-numbered candidates, as many as there are free slots. The rest are **queued** for a later pass.

Each candidate's **model** comes from its labels: `fable` with `model:fable`, `sonnet` with `model:sonnet`, otherwise `opus`. A repository may say in `docs/agents/triage-labels.md` when to pick which.

Done when the batch and each of its issues' model are known.

## 4. Dispatch the batch

With an empty batch, go to step 5. Otherwise, for each issue, in order, run these steps. Failures follow the setup's rule.

1. **Worktree**: `git worktree add <worktrees>/issue-<n> -b issue-<n> "origin/$default"`
2. **Implementer**: start an agent (see [Agents](#agents)) with role `implementer`, id `issue-<n>`, title `#<n> <issue title>`, the labels `--label foreman.issue=<n>`, the candidate's model, and the task `Work on GitHub issue #<n>. Follow <skill-dir>/WORKER.md.`. Then `hc get <terminal>` shows it `live` with those labels. The implementer sends its `merged #<n>` report to `foreman.address`.
3. **Claim**: `gh issue edit <n> --add-assignee @me`.

Done when every issue in the batch is claimed with a live, labeled implementer, or has its error recorded.

## 5. Attention

Follow [`ATTENTION.md`](ATTENTION.md).

## 6. Report

Report every pass in this shape, shown here for one example pass:

```
🕒 14:32 · ✅ 1 closed · 🚀 1 dispatched · ⚙️ 4 running · ⏳ 2 queued · 🙋 0 need you

✅ Closed
- #139 → PR #243 merged

🚀 Dispatched
- #198 Add a dark mode toggle to the settings page · opus · high

⚙️ Running
- #196 t17k · #199 t17n · #200 t17t · #198 t17v

⏳ Queued for a slot
- #201 · #203
```

The **summary line** comes first and always carries these six fields in this order, zeros included:

- 🕒 the local time the report is posted, from `date +%H:%M`.
- ✅ `closed`: the merged issues whose implementer, worktree and branches step 1 removed this pass.
- 🚀 `dispatched`: the issues step 4 claimed with a live implementer.
- ⚙️ `running`: this repository's live implementers after dispatch, `hc ls --json --label foreman.role=implementer --label foreman.repo=$repo_id`. Slots count implementers across all repositories (step 2), so issues can queue while few run here.
- ⏳ `queued`: the candidates left for a later pass.
- 🙋 `need you`: the agents on the attention list.

**Sections** follow in this order, each only when it has an item, one item per line with its facts separated by ` · `. Running and Queued for a slot put all their items on one line.

- ✅ Closed: `#<n> → PR #<pr> merged`, for each issue the `closed` count covers.
- 🚀 Dispatched: `#<n> <issue title> · <model> · high`, with the model it started on and the effort every agent starts at.
- ⚙️ Running: `#<n> <terminal>` for each implementer the `running` count covers, its `foreman.issue` label from `hc get`.
- ⏳ Queued for a slot: `#<n>` for each queued candidate.
- 🙋 Needs you: the attention table ([`ATTENTION.md`](ATTENTION.md)), when the list changed and is not empty. A list that changed to empty shows as `🙋 0 need you`.
- ❌ Failed: `<what> · <step> · <error>`, with `<what>` as `#<n>` for an issue, the errand's `<title>`, `watcher` or `setup`.
- ⚠️ Left for you: `<what> · <why>`, with `<what>` as `#<n>` or the errand's `<title>`, for what step 1 and [`ERRAND.md`](ERRAND.md) leave for the user.
- 🧭 Adopted: `<title> · <terminal>`.
- 🧹 Errands removed: `<title>`, or `<slug>` when its terminal is gone.
- ⏭️ Skipped: `#<n> · <reason>`, for each skipped issue (step 3).

Report only the summary line and these sections. When no section but Running and Queued for a slot is shown, the summary line is the whole report.
