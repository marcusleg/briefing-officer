# Errands

An **errand** is any task the user asks the foreman to hand to another agent: triage an issue, investigate a bug, try out an idea. Like an implementer, it is an agent ([`SKILL.md`](SKILL.md#agents)) with its own worktree. Unlike one, it takes no slot and gets no `WORKER.md`: its instructions are the user's request.

Run from the main checkout, after the setup at the start of a pass in [`SKILL.md`](SKILL.md).

## Start an errand

Failures follow the rule in the setup of [`SKILL.md`](SKILL.md).

1. **Slug**: a short kebab-case name for the task, such as `triage-941`. The worktree is `<worktrees>/errand-<slug>`; when it exists, pick another slug.
2. **Worktree**: `git worktree add --detach <worktree> "origin/$default"`. The errand creates a branch itself when it commits.
3. **Errand**: start an agent with role `errand`, id `<slug>`, the label `--label foreman.errand=<slug>`, and:

   - `<title>`: a few words naming the task, such as `#941 triage`.
   - `<model>`: the one the user names, otherwise `opus`.
   - `<task>`: the user's request, complete on its own: a slash command such as `/triage #941`, or a sentence carrying every issue, PR and link the request mentions. Then, so the errand reaches the user through the attention list ([`ATTENTION.md`](ATTENTION.md)), append: `When you need the user, write your question here, then send human attention needed <slug>: <what you need, in a few words> with hc send to the foreman.address label of your own terminal (hc get with your HC_TERMINAL_ID), and end your turn.`

Done when `hc get <terminal>` shows it `live` with those labels. Report its title, model and terminal address.

## Clean up errands

Step 1 of every pass runs this, and so does a request from the user to clean up an errand. In the second case, first end it as [`SKILL.md`](SKILL.md#agents) describes.

An errand is **finished** when a worktree `<worktrees>/errand-<slug>` exists and no live terminal carries its label: `hc ls --json --label foreman.repo=$repo_id --label foreman.errand=<slug>` lists none.

Remove a finished errand's worktree only when nothing in it would be lost:

- `git -C <worktree> status --porcelain` prints nothing, and
- its commits are on GitHub: `git -C <worktree> branch -r --contains HEAD` prints a branch, or its branch's PR is merged (`gh pr list --state merged --head <branch>`).

```sh
git worktree remove <worktree>
git branch -D <branch>   # when the errand created one
```

Its remote branch stays: an open PR still needs it, and a merge deletes it.

Done when every finished errand has its worktree removed, or is listed in the report with what it would lose.
