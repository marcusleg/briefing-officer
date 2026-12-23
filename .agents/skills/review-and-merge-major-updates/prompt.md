You are reviewing dependency update PR #{{PR}} ("{{TITLE}}"), opened by Renovate or Dependabot and checked out here on `{{BRANCH}}`. It most likely crosses at least one major version. You are done when the PR is merged and, where merging deploys it, rolled out healthy, or when the user has your report.

The repository's agent instructions (`AGENTS.md`, `CLAUDE.md`) say how to set up, verify, deploy and inspect this project, and their limits on live systems, secrets and private data hold throughout.

1. Build the **trial merge**, the update combined with the current base branch, and work on it through step 5. `<base>` is `gh pr view {{PR}} --json baseRefName --jq .baseRefName`.

   ```sh
   git fetch origin
   git rev-parse origin/{{BRANCH}} origin/<base>   # note them: <head> and <base-head>
   git switch --detach <head>
   git merge --no-edit <base-head>
   ```

   It stays local and is never pushed. A conflict makes the PR not risk-free: `git merge --abort` and review `<head>` itself.

   Then read the change: `gh pr view {{PR}}`, `gh pr diff {{PR}}`, `gh pr checks {{PR}}`.
2. Read the upstream release notes, changelog and upgrade guide for every major version crossed by every dependency in the PR, not only the newest. The PR body often shortens them, so go to the source. Done when you hold a list of every breaking change: removed or renamed APIs, options, keys, env vars and flags; schema changes; data or DB migrations; minimum versions of runtimes, platforms and peer dependencies; changed defaults.
3. Check each breaking change against this repository: search the code, configuration, manifests and CI for what it touches, and inspect the new package or image itself where the notes are unclear. When the dependency runs in a live system that the agent instructions let you read, check its state there, read-only. Done when every item on the list is marked "affects us" or "doesn't", with the evidence.
4. Verify the trial merge out of band, changing no live system: every check the agent instructions require, plus whatever exercises this dependency, such as a build, the tests, or rendering and dry-running the manifests.
5. Decide. The PR is **risk-free** when all of these hold: no breaking change affects us, the repo needs no changes, no manual step (backup, migration, data conversion) is needed before or after, the trial merge had no conflict, step 4 exercised the update and passed, and no check on the PR is failing or pending. Any doubt makes it not risk-free.
   - Risk-free: right before merging, `git fetch origin` and compare `origin/{{BRANCH}}` and `origin/<base>` with `<head>` and `<base-head>`. Other agents merge updates in parallel and the bot rebases its branch, so either can have moved: then build the trial merge anew from step 1, review what changed, verify it again and decide again. With both unmoved, run `gh pr merge {{PR}} --match-head-commit <head>` with the merge method the agent instructions name, otherwise the repository's default (`gh repo view --json viewerDefaultMergeMethod`): `--merge`, `--squash` or `--rebase`. The user has explicitly authorized this merge, for this PR only. When GitHub refuses because the head moved, start again from the trial merge in the same way. Any other refusal makes the PR blocked: the repository's protections stay in force. Where merging deploys the update, wait for the rollout and confirm the workload is healthy.
   - Otherwise leave it unmerged. Make any repo changes it needs as new commits on top of the bot's: `git switch {{BRANCH}}`, and when the bot has force-pushed since and the branch holds no commits but the bot's, `git reset --hard <head>` first. Keep them local, and ask the user before pushing.

Report: the verdict (merged / needs changes / blocked), the breaking changes that affect us and why, your commits, manual steps before or after merging, and, if merged and deployed, the rollout result.
