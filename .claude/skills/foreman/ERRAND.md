# Errands

An **errand** is any task the user asks the foreman to hand to another
agent: triage an issue, investigate a bug, try out an idea. Like an
implementer, it runs in its own worktree and herdr space. Unlike one, it takes
no slot and gets no `WORKER.md`: its instructions are the user's request.

Run from the main checkout, after the setup at the start of a pass in
[`SKILL.md`](SKILL.md), and report what it records.

## Start an errand

Retry a failed step once; if it fails again, report its error and leave
whatever it created in place.

1. **Slug**: a short kebab-case name for the task, such as `triage-941`. The
   worktree is `~/.herdr/worktrees/<repo>/errand-<slug>`; when it exists,
   pick another slug. A triage of issue `<n>` takes the slug `triage-<n>`,
   which the panel matches to the issue (see [From the panel](#from-the-panel)).
2. **Worktree**: `git worktree add --detach <worktree> "origin/$default"`.
   The errand creates a branch itself when it commits.
3. **Space**: with `<worktree>` as an absolute path:

   ```sh
   herdr-app do space.new --name "<title>" --folder <worktree> --tab errand \
     --argv '["claude","--model","<model>","--effort","high","--permission-mode","auto"]' \
     --task "<task>" --focus false
   ```

   - `<title>`: a few words naming the task, such as `#941 triage`.
   - `<model>`: the one the user names, otherwise `opus`.
   - `<task>`: the user's request, complete on its own: a slash command such
     as `/mattpocock-skills:triage #941`, or a sentence carrying every issue,
     PR and link the request mentions. Then, so the errand reaches the user
     through the attention list ([`ATTENTION.md`](ATTENTION.md)), append:
     `When you need the user, write your question here, run hc send $HC_TERMINAL_ID "human attention needed <slug>: <what you need, in a few words>" and end your turn.`,
     with this session's `$HC_TERMINAL_ID` filled in.

   It prints the new terminal's ID, or `{ "error": ... }`.

4. **Label**:
   `hc label <terminal> foreman.role=errand foreman.repo=$repo_id foreman.errand=<slug> foreman.address=$HC_TERMINAL_ID`.

5. **Issue**: when the task is about one issue `<n>`, open it beside the
   errand: `.claude/skills/foreman/herdr/issue.sh <terminal> $repo_id <n>`.
   A pane that fails to open does not stop the errand: report the error.

Done when `hc get <terminal>` shows it `live` with those labels. Report its
space name, model and terminal ID.

## From the panel

Clicking an issue awaiting triage runs [`herdr/triage.sh`](herdr/triage.sh),
which starts its triage errand as above, with slug `triage-<n>`, title
`#<n> triage`, task `/mattpocock-skills:triage #<n>` and the issue beside
it. The foreman is not involved.

Cleaning up an errand sends `clean up <slug>`: clean up that errand as below.

## Clean up errands

Step 1 of every pass runs this, and so does a request from the user to clean
up an errand. In the second case, first close its space:
`hc get <terminal>` gives its `herdr.space`, then
`herdr-app do space.close --id <space-id> --confirmed true`.

An errand is **finished** when a worktree `~/.herdr/worktrees/<repo>/errand-<slug>`
exists and no live terminal carries its label:
`hc ls --json --label foreman.errand=<slug>` lists none.

Remove a finished errand's worktree only when nothing in it would be lost:

- `git -C <worktree> status --porcelain` prints nothing, and
- its commits are on GitHub: `git -C <worktree> branch -r --contains HEAD`
  prints a branch, or its branch's PR is merged
  (`gh pr list --state merged --head <branch>`).

```sh
git worktree remove <worktree>
git branch -D <branch>   # when the errand created one
```

Its remote branch stays: an open PR still needs it, and a merge deletes it.

Done when every finished errand has its worktree removed, or is listed in the
report with what it would lose.
