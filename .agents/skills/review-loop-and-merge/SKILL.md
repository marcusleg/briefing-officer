---
name: review-loop-and-merge
description: Put the current branch's open PR through up to 3 review rounds by a reviewer agent in herdr, resolve its nits, then merge it once CI is green.
disable-model-invocation: true
---

# Review loop and merge

You are the **author** of the current branch's open PR. A **reviewer** that you start in herdr judges it, following [`REVIEWER.md`](REVIEWER.md); you change the code. One reviewer serves every round, so it checks its earlier findings.

Invoking this skill is the user's permission to merge: once the reviewer approves and CI is green, merge without asking again.

Once per run, read the PR with `gh pr view --json number,url,state,baseRefName` and the repository with `gh repo view --json nameWithOwner,viewerDefaultMergeMethod`. `<pr>` is the PR's `number`, `<base>` its base branch and `<repo>` the `nameWithOwner`. `<skill-dir>` is this skill's directory, the one this file is in, as an absolute path. With no open PR for the branch there is nothing to review: tell the user and stop.

Two rules cover every change you make to the PR:

- **Follow-up commits**: the PR opened with a tidy history, and the reviewer has read it. Each fix, for a finding or a nit, is a new commit on top whose message says what it fixes.
- **Checks**: CI runs them on every push, and section 3 waits for them before the merge. This skill asks for no local run before a push; one that the repository's agent instructions (`AGENTS.md`, `CLAUDE.md`) require still happens.

**Hand back** when the loop cannot go on without the user: comment on the PR what is open, ask the user in this session and end your turn. The PR stays open, and the reviewer stays live until your session ends: a later session starts a new one.

## 1. Review rounds

A **verdict comment** is a PR comment from your own GitHub account (`gh api user --jq .login`), which the reviewer posts with, whose last line is exactly `Verdict: APPROVE` or `Verdict: CHANGES REQUESTED`. Comments from other accounts never count, and other comments may mention `Verdict:`. Up to **3 review rounds** per PR, one per verdict comment. Each round:

1. **Sync**: `git fetch origin <base>`, rebase onto `origin/<base>` and `git push --force-with-lease`. Fetching only the base keeps the lease meaningful: a push it rejects means someone else pushed to the PR's branch, so hand back.
2. **Find the reviewer**: the live terminal that `hc ls --json --label review-loop.repo=<repo> --label review-loop.pr=<pr>` lists. With none, start one and wait until it is ready for input:

   ```sh
   <skill-dir>/agent-command.sh <model> "$(git rev-parse --show-toplevel)"
   hc run --bg --no-notify \
     --label review-loop.repo=<repo> --label review-loop.pr=<pr> \
     --label herdr.space=<space> \
     <command>
   hc wait <reviewer>
   herdr-app do tab.rename --id adopt:tb:<reviewer> --name "review #<pr>"
   ```

   [`agent-command.sh`](agent-command.sh) prints `<command>`, one argument per line: what starts an agent in the harness you run in (Claude Code, OpenCode or Pi), on `<model>`, at high effort and approving its own tool calls. `<reviewer>` is the `address` that `hc run` prints. `<space>` is the `herdr.space` label in `hc get "$HC_TERMINAL_ID"`: carrying it, the reviewer opens in a new tab of your space, where the user can watch it. Without that label (you run without a pane, as a foreman's implementer does), leave out `--label herdr.space=<space>` and the rename: the reviewer runs without a pane too, under you in herdr's agent list. The rename only names that tab, whose id `herdr-app ls` lists: when it fails, go on. `<model>` is `fable` when you run on Fable, otherwise `opus`: never weaker than Opus, since its approval leads to an unattended merge. Where your harness has neither, the script starts the reviewer on another model and says which.

3. **Request a review**, noting the time first (`date -u +%FT%TZ`): `hc send --wait <reviewer> "<request>"`.
   - To a reviewer that has not reviewed this PR: `Review PR #<pr>. Follow <reviewer-md>.` and nothing more, so it judges the PR on its own reading. `<reviewer-md>` is the absolute path of [`REVIEWER.md`](REVIEWER.md), which is beside this file. A reviewer started in a later round reads the earlier verdicts from the PR.
   - To a reviewer that has reviewed this PR: `Re-review PR #<pr>: <each follow-up commit and what it fixes>`.

   A `timeout` reason means it is still working: run `hc wait <reviewer>` in a new tool call, again until its turn ends.

4. **Read the verdict**: the last line of the newest verdict comment created after the time you noted (`createdAt` and `author.login` in `gh pr view --json comments`).
   - `Verdict: APPROVE`: go to section 2, Nits.
   - `Verdict: CHANGES REQUESTED`: address each finding in a follow-up commit, or answer why not in a PR comment. Then start the next round.
   - No such comment: the reviewer's turn ended without a verdict. `hc get <reviewer>` and `hc read <reviewer>` show where it stands:
     - working again: `hc wait <reviewer>`, then read the verdict again.
     - waiting on its own sub-agents: the review is still running. `hc wait --children any` returns when its next turn ends, and also on a timeout or a message to you, so look again each time it returns.
     - stopped with nothing running: request the review again once, then hand back.

After the third round without an approval, or when a change needs a review round and 3 have already run, hand back, listing the open findings or the unreviewed change.

## 2. Nits

**Boy Scout rule**, scoped to the reviewer's nits: the PR leaves with every nit resolved. The nits of every verdict comment count, those listed under a `Verdict: CHANGES REQUESTED` too.

- **Fix** a nit whose change is local and keeps behavior the same: a comment, doc line, name, type or small readability edit.
- **Answer** the others in one PR comment, one line each: why not now.

The fixes get no new review: `git push` them. A fix that turns out to change behavior goes back to section 1 for another round.

Done when the PR is approved and every nit is fixed or answered, with the fixes pushed.

## 3. Merge

1. **Sync** as in a review round. A rebase that needed code changes needs another review round, counted toward the PR's 3: once the reviewer approves, come back to this step. A clean rebase needs none.
2. **Wait for CI**: `gh pr checks <pr> --watch`. A failure that needs a code fix needs another review round, as in step 1. The checks take a moment to appear after a push: while it reports none, try again for up to 2 minutes. A PR that still has none is outside what this skill merges, so hand back.
3. **Merge** with the repository's method: `viewerDefaultMergeMethod` is `MERGE`, `SQUASH` or `REBASE`, so run `gh pr merge <pr> --merge|--squash|--rebase`. When GitHub refuses the merge (a required approval, for one), hand back: the repository's protections stay in force.
4. **Close the reviewer**: `hc kill <reviewer>`, then `hc rm <reviewer>`, which also closes its tab.

Done when `gh pr view <pr> --json state` gives `MERGED` and `hc ls --all` no longer lists the reviewer. Report the PR's URL, the review rounds it took and the nits you answered instead of fixing.
