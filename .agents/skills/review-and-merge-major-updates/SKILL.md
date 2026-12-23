---
name: review-and-merge-major-updates
description: Review the open major-version PRs from Renovate and Dependabot, one agent per PR, and merge the risk-free ones.
disable-model-invocation: true
argument-hint: "[PR number...]"
---

# Review and merge major updates

Each open major-update PR from Renovate or Dependabot gets its own agent, git worktree (`~/.herdr/worktrees/<repo>/pr-<N>`) and herdr space named `#<PR> <dependency> to <version>`, e.g. `#465 kube-prometheus-stack to v94`. The agent runs in the harness you run in, which is Claude Code, OpenCode or Pi, on Opus where that harness has it. Its task is [`prompt.md`](prompt.md). Invoking this skill is the user's permission for each agent to merge its own PR when `prompt.md` calls it risk-free.

1. Start the agents from inside the repository with `launch.sh`, which is the only launcher: it gives each agent a herdr space the user can see. `<skill-dir>` is this skill's directory, the one this file is in, as an absolute path.

   ```sh
   <skill-dir>/launch.sh --dry-run   # preview
   <skill-dir>/launch.sh             # every open major PR
   <skill-dir>/launch.sh 465 383     # only these PRs, any update type
   ```

   It skips a PR whose worktree already exists, so a re-run starts only new PRs, and a bot's PR that doesn't say whether its update is major. Done when every PR has a `started`, `skip` or `failed` line.
2. Tell the user which spaces started and which PRs failed with what error, and which were skipped because their update type is unknown, then stop. The agents report in their own spaces, where the user also answers their permission prompts.

## Cleanup

Once a PR is merged or closed and the user has read its report, close its space (`herdr-app do space.close --id <space>`), then remove the worktree and branch from the main checkout. Leave a worktree in place while its agent runs. An agent's unpushed commits go with the branch: when `git log origin/<branch>..<branch>` lists any, or the remote branch is gone and the PR was closed unmerged, ask the user first.

```sh
git worktree remove ~/.herdr/worktrees/<repo>/pr-<N> && git branch -D <branch>
```
