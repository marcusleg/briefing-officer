---
name: review-cycle
description:
  Put the current branch's open PR through up to 3 review rounds by a
  reviewer subagent until it approves, then resolve its nits.
disable-model-invocation: true
---

# Review cycle

You are the **author** of the current branch's open PR. A **reviewer**
subagent judges it, following [`REVIEWER.md`](REVIEWER.md); you change the
code. Later rounds go to the same reviewer while this session holds its ID,
so it checks its earlier findings.

Once per cycle, find the PR with `gh pr view --json number,url,state` and the
default branch with
`gh repo view --json defaultBranchRef --jq .defaultBranchRef.name`. With no
open PR for the branch there is nothing to review: tell the user and stop.

Fold each fix, for findings and nits alike, into the commit it belongs to
(`git commit --fixup=<commit>`, then
`git rebase --autosquash origin/<default-branch>`), as `AGENTS.md` asks.

## 1. Review rounds

A **verdict comment** is a PR comment whose last line is exactly
`Verdict: APPROVE` or `Verdict: CHANGES REQUESTED`; other comments may mention
`Verdict:`. Up to **3 review rounds** per PR, one per verdict comment. Each
round:

1. **Sync**: `git fetch`, rebase onto `origin/<default-branch>`, rerun the
   checks `AGENTS.md` requires and `git push --force-with-lease`.
2. **Request a review**, noting the time (`date -u +%FT%TZ`):
   - Round 1: start the reviewer with the Agent tool: `subagent_type`
     `general-purpose`, `effort` `high`, and `model` `fable` when you run on
     Fable, otherwise `opus`: never weaker than Opus, since its approval can
     lead to an unattended merge. Its whole prompt is
     `Review PR #<pr>. Follow .claude/skills/review-cycle/REVIEWER.md.`, so
     it judges the PR on its own reading. Note the agent ID it returns.
   - Later rounds, including one a caller starts after approval:
     `SendMessage` to the reviewer's ID: `Re-review PR #<pr>: <what changed>`.
     When this session no longer holds the ID, start a fresh reviewer as in
     round 1; it reads the earlier verdicts from the PR.
3. **Wait** for the reviewer's completion notification.
4. **Read the verdict**: the last line of the newest verdict comment created
   after the time you noted (`createdAt` in `gh pr view --json comments`).
   With none, the reviewer stopped without a verdict: request the review
   again once, then ask the user as below.
   - `Verdict: APPROVE`: go to step 2, Nits.
   - `Verdict: CHANGES REQUESTED`: address each finding, or answer why not
     in a PR comment. Fold in the fixes, then start the next round.

After the third round without an approval, or when a change needs a review
round and 3 rounds have already run, comment on the PR that it needs the user,
listing the open findings or the unreviewed change. Ask the user in this
session and end your turn. Leave the PR as it is.

## 2. Nits

**Boy Scout rule**, scoped to the reviewer's nits: the PR leaves with every
nit resolved.

- **Fix** a nit whose change is local and keeps behavior the same: a comment,
  doc line, name, type or small readability edit.
- **Answer** the others in one PR comment, one line each: why not now.

The fixes get no new review: rerun the checks and
`git push --force-with-lease`. A fix that turns out to change behavior goes
back to step 1 for another round.

Done when the PR is approved and every nit is fixed or answered, with the
fixes pushed.
