# Sections

The text each rule of [`setup-agents-md`](SKILL.md) is written from. A new `AGENTS.md` is the heading `# AGENTS.md` and the three sections in this order. The notes under each template say how to fill its placeholders. `<number>` and `<branch>` in a command stay as written, for the agent that runs it.

## Git remote

```markdown
## Git remote

The remote is on <forge>. Use the `<cli>` CLI on it: for pull requests (`<open one>`, `<show one>`) and for CI status (`<show it>`).
```

- `<forge>` and `<cli>` are the ones step 2 found.
- Each command comes from `<cli> --help`, so it exists in the installed version: the ones that open a pull request, show one, and show the CI status of a branch or pull request. Two commands for CI status are fine where one shows the result and another the failing log. For a CLI that is not installed, write the sentence without the parentheses.
- Where the forge has its own name for a pull request, introduce it in the first sentence and use it in the second. On GitLab: `The remote is on GitLab, where a pull request is a merge request.`, then `merge requests (…)`.

With no CLI, the section says how agents work on the remote instead, in the target's own words where it already says so and from the user's answer in step 2 for the rest:

```markdown
## Git remote

The remote is on <forge>, and no CLI is used for it. <How to open a pull request and how to check CI status.>
```

## Pull requests

```markdown
## Pull requests

You may open a pull request for your own changes. Merge a pull request only with explicit approval, from the human user or from an agent in charge of orchestrating the work.

Merge with <method> and delete the merged branch from `origin`: `<merge command>`.
```

- `<method>` is the one step 3 found, as the forge calls it: `a squash`, `a rebase`, `a merge commit`.
- `<merge command>` comes from the remote CLI's `--help`: the command that merges a pull request with that method and deletes its branch, as in `gh pr merge <number> --squash --delete-branch`. Where the CLI's merge command cannot delete the branch, follow it with `git push origin --delete <branch>`. For a CLI that is not installed, name the CLI in place of its merge command and keep the `git push`: `Merge with a squash, using the glab CLI, and delete the merged branch from origin: git push origin --delete <branch>.`, with the backticks of the template.
- Where the forge deletes merged branches itself, the command leaves the deletion out and the paragraph says who does it:

  ```markdown
  Merge with <method>: `<merge command>`. <forge> deletes the merged branch itself.
  ```

With no CLI, the second paragraph says who merges instead, from the same two sources as the Git remote section:

```markdown
Pull requests are merged with <method>. <Who merges, and how.> Then delete the merged branch from `origin`: `git push origin --delete <branch>`.
```

Where someone else opens the pull requests too, the section starts `You may ask for a pull request for your own changes.`

## Code comments

```markdown
## Code comments

Comments describe the code as it is: what it does when that isn't obvious, and why. They don't record history: what was removed, replaced, restored or fixed, or which bug or review led to a change. That belongs in the commit message and the PR description.
```
