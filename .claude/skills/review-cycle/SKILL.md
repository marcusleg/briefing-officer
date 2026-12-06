---
name: review-cycle
description:
  Put the current branch's open PR through up to 3 review rounds by a
  reviewer in its own herdr tab until it approves, then resolve its nits.
disable-model-invocation: true
---

# Review cycle

You are the **author** of the current branch's open PR. A **reviewer** in a
tab of your herdr space judges it, following [`REVIEWER.md`](REVIEWER.md); you
change the code. One reviewer serves every round, so it checks its earlier
findings.

Once per cycle, find the PR with `gh pr view --json number,url,state` and the
default branch with
`gh repo view --json defaultBranchRef --jq .defaultBranchRef.name`. Without
`$HC_TERMINAL_ID` you are not in herdr, and with no open PR for the branch
there is nothing to review: tell the user and stop.

Fold each fix, for findings and nits alike, into the commit it belongs to
(`git commit --fixup=<commit>`, then
`git rebase --autosquash origin/<default-branch>`), as `AGENTS.md` asks.

## 1. Review rounds

Up to **3 review rounds**, counting every round this reviewer runs. Each
round:

1. **Sync**: `git fetch`, rebase onto `origin/<default-branch>`, rerun the
   checks `AGENTS.md` requires and `git push --force-with-lease`.
2. **Request a review**:
   - Round 1: start the reviewer in a new tab of your space. Your space ID is
     the `herdr.space` label in `hc get "$HC_TERMINAL_ID"`. The reviewer's
     model is `fable` when you run on Fable, otherwise `opus`: never weaker
     than Opus, since its approval can lead to an unattended merge.

     ```sh
     herdr-app do tab.new --space <space-id> --name review --folder "$PWD" \
       --argv '["claude","--model","<reviewer-model>","--effort","high","--permission-mode","auto"]' \
       --task "Review PR #<pr>. Follow .claude/skills/review-cycle/REVIEWER.md." \
       --focus false
     ```

     Note the reviewer's terminal and tab IDs it prints.

   - Later rounds, including one a caller starts after approval:
     `hc send <reviewer> "Re-review PR #<pr>: <what changed>"`.

3. **Wait**: `hc wait <reviewer>` until it stops working; a `timeout` reason
   is a check-in, so wait again.
4. **Read the verdict**: the newest PR comment containing `Verdict:`.
   - `Verdict: APPROVE`: go to step 2, Nits.
   - `Verdict: CHANGES REQUESTED`: address each finding, or answer why not
     in a PR comment. Fold in the fixes, then start the next round.

After the third round without an approval, or when a change needs a review
round and 3 rounds have already run, comment on the PR that it needs the user,
listing the open findings or the unreviewed change. Ask the user in this
session and end your turn. Leave the PR and the reviewer as they are.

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

## 3. Close the reviewer

After the final review, end the reviewer:

```sh
herdr-app do tab.close --id <reviewer-tab> --confirmed true
```

A caller that may still need rounds from this reviewer skips this step and
closes it once its last round is done.

Done when `hc get <reviewer>` shows it `finished`.
