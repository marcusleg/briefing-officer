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

Up to **3 review rounds**. Each round:

1. **Sync**: rebase onto `origin/<default-branch>`, rerun the checks and
   `git push --force-with-lease`.
2. **Request a review**:
   - Round 1: start the reviewer in a new tab of your space. Your space ID is
     the `herdr.space` label in `hc get "$HC_TERMINAL_ID"`. The reviewer's
     model is `fable` when your `dispatch.model` label is `fable`, otherwise
     `opus`: never weaker than Opus, since its approval leads to an
     unattended merge.

     ```sh
     herdr-app do tab.new --space <space-id> --name review --folder "$PWD" \
       --argv '["claude","--model","<reviewer-model>","--effort","high","--permission-mode","auto"]' \
       --task "Review PR #<pr> for issue #<n>. Follow .claude/skills/dispatch-issues/REVIEWER.md." \
       --focus false
     ```

     Note the reviewer's terminal ID it prints.

   - Later rounds: `hc send <reviewer> "Re-review PR #<pr>: <what changed>"`.

3. **Wait**: `hc wait <reviewer>` until it stops working; a `timeout` reason
   is a check-in, so wait again.
4. **Read the verdict**: the newest PR comment containing `Verdict:`.
   - `Verdict: APPROVE`: go to step 3, Merge.
   - `Verdict: CHANGES REQUESTED`: address each finding, or answer why not
     in a PR comment. Commit, then start the next round.

After the third round without an approval, comment on the PR that it needs the
user, listing the open findings. Ask the user in this session and end your
turn. Leave the PR, worktree and space as they are.

## 3. Merge

1. **Boy Scout rule**, scoped to the reviewer's nits: the PR leaves with every
   nit resolved.
   - **Fix** a nit whose change is local and keeps behavior the same: a
     comment, doc line, name, type or small readability edit.
   - **Answer** the others in one PR comment, one line each: why not now.

   The fixes go in one commit and get no new review. A fix that turns out to
   change behavior goes back to step 2 for another round.

2. Rebase onto `origin/<default-branch>` again. If the rebase or the checks
   needed code changes, push and go back to step 2 for another round. A clean
   rebase pushes without a new review.
3. Wait for CI: `gh pr checks <pr> --watch`. A failure needs a code fix,
   which goes back to step 2.
4. Merge with the repository's method:
   `gh repo view --json viewerDefaultMergeMethod` gives `MERGE`, `SQUASH` or
   `REBASE`; run `gh pr merge <pr> --merge|--squash|--rebase`.
5. Confirm `gh pr view <pr> --json state` is `MERGED` and issue `#<n>` is
   closed.

## 4. Report the merge

The dispatcher's address is the `dispatch.dispatcher` label in
`hc get "$HC_TERMINAL_ID"`. Send it the merge, then end your turn:

```sh
hc send <dispatcher> "merged #<n>"
```

The dispatcher closes this space and removes the worktree and branches, which
ends this session. When the label is missing or the send fails, end your turn
all the same: the dispatcher's next pass finds the merged PR and cleans up.
