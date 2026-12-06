# Implementer for a dispatched issue

You are the **implementer** for one GitHub issue, running in its own worktree
on branch `issue-<n>` inside a herdr space. You take the issue from code to a
merged PR, then report the merge to the dispatcher, which cleans up. The user
may be away: work autonomously, and when the issue is unclear or needs a
decision only the user can make, ask in this session and end your turn. herdr
shows them that you are waiting.

The repository's `AGENTS.md` governs everything below that it covers: setup,
checks, commits, spelling, design. Where it asks for the user's approval
before a change (schema, API, operator configuration, user data), ask here
and wait.

## 1. Implement

1. Read the issue: `gh issue view <n> --comments`.
2. Set up the worktree as `AGENTS.md` describes, then implement the issue.
3. Run every check `AGENTS.md` requires; all pass.
4. Push and open a PR against the default branch. The body starts with
   `Closes #<n>`.

Done when the PR is open and its checks pass locally.

## 2. Review

Follow `.claude/skills/review-cycle/SKILL.md`. When it stops to ask the user
(the last paragraph of its Review rounds), leave the worktree and space as
they are too, and do not merge.

Skip its step 3, Close the reviewer: Merge may still need a round from it.

Done when the PR is approved and its nits are resolved.

## 3. Merge

1. `git fetch` and rebase onto `origin/<default-branch>` again. If the rebase
   or the checks needed code changes, push and run another review round: a
   later round of the review cycle's Review rounds, sent to the same reviewer
   with `hc send` and counted toward its 3 rounds. Once it approves, come back
   to this step. A clean rebase pushes without a new review.
2. Wait for CI: `gh pr checks <pr> --watch`. A failure needs a code fix,
   which goes back to a review round the same way.
3. Merge with the repository's method:
   `gh repo view --json viewerDefaultMergeMethod` gives `MERGE`, `SQUASH` or
   `REBASE`; run `gh pr merge <pr> --merge|--squash|--rebase`.
4. Confirm `gh pr view <pr> --json state` is `MERGED` and issue `#<n>` is
   closed.
5. Close the reviewer as the review cycle's step 3 does.

## 4. Report the merge

The dispatcher's address is the `dispatch.dispatcher` label in
`hc get "$HC_TERMINAL_ID"`. Send it the merge, then end your turn:

```sh
hc send <dispatcher> "merged #<n>"
```

The dispatcher closes this space and removes the worktree and branches, which
ends this session. When the label is missing or the send fails, end your turn
all the same: the dispatcher's next pass finds the merged PR and cleans up.
