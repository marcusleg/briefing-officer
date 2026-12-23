# Replace the skill plugins

Step 2 of [`declaude`](SKILL.md). A **plugin** is a key `<plugin>@<marketplace>` set to `true` under `enabledPlugins` in `.claude/settings.json`: Claude Code loads it for everyone in the repository and names its skills `/<plugin>:<skill>`. A plugin in `.claude/settings.local.json` or in the user's own settings is theirs, and stays.

A **skill plugin** ships skills and nothing else. The [`skills`](https://github.com/vercel-labs/skills) CLI installs those skills into the repository, where every agent has them as `/<skill>`, and the plugin is turned off. Every other plugin **stays** enabled, with the reason in the report.

## 1. Find each plugin's source

1. **The marketplace's repository**, from the first of these that names it: `extraKnownMarketplaces.<marketplace>.source` in `.claude/settings.json`, `claude plugin marketplace list --json` where the `claude` CLI is installed, `anthropics/claude-plugins-official` on GitHub for `claude-plugins-official`, the user's answer.
2. **The plugin's entry**: clone that repository into a temporary directory (`git clone --depth 1`) and read the entry with the plugin's `name` under `plugins` in its `.claude-plugin/marketplace.json`. The entry's `source` says where the plugin's files are:

   | `source` | The plugin's files |
   | --- | --- |
   | a path such as `./` or `./plugins/<name>` | that directory of the marketplace's repository |
   | `github` with `repo`, `url` with `url` | the root of that repository: clone it too |
   | `git-subdir` with `url` and `path` | the directory `path` of that repository: clone it too |
   | `npm`, `archive`, `command` | in no git repository: the plugin stays |

3. **`<source>`**, what the `skills` CLI installs from: the repository as `<owner>/<repo>` on GitHub, as its URL on another host. For a plugin in a subdirectory, the URL of that directory: `https://github.com/<owner>/<repo>/tree/<branch>/<path>`, with the branch the clone is on. A `ref` or `sha` in the entry is left out: `skills-lock.json` records what is installed.

`dependencies` in a plugin's `.claude-plugin/plugin.json` name plugins that Claude Code loads with it, whether `enabledPlugins` lists them or not: each one is a plugin of its own in this step and the next.

Done when each plugin has its files in a clone and its `<source>`, or stays.

## 2. Sort the plugins

A plugin's **skills** are the directories `skills/<name>/` of its directory that hold a `SKILL.md`, and the paths that `skills` lists in its `plugin.json` or its marketplace entry, each of them a skill or a directory of skills. A plugin with a `SKILL.md` in its own directory and no `skills/` is that one skill. Each skill is named by `name` in its frontmatter, else by its directory.

A plugin is a skill plugin when all of this holds:

- **Skills only**: it has at least one skill. Its directory has none of `commands/`, `agents/`, `hooks/`, `output-styles/`, `workflows/`, `themes/`, `monitors/`, `bin/`, `.mcp.json` and `.lsp.json`, and neither its `plugin.json` nor its marketplace entry sets `commands`, `agents`, `hooks`, `mcpServers`, `lspServers`, `outputStyles`, `workflows`, `channels`, `userConfig` or `experimental`.
- **Skills that run outside a plugin**: `grep -rn 'CLAUDE_PLUGIN_' <the directories of its skills>` finds nothing. Claude Code fills in `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` for a plugin's skills only.
- **From another repository**: its source is not the repository you are working in, whose skills are files of the repository already.
- **No plugin that stays depends on it.**

Done when each plugin is a skill plugin with the names of its skills, or stays with the reason.

## 3. Install the skills

The installer overwrites a skill directory of the same name without asking. So compare the names first: among all skill plugins, and with the directories in `.agents/skills/` and `.claude/skills/`. For each name taken twice, the user says which of the two skills gets a new name, and which name. Tell them what each choice costs:

- **The repository's own skill**: rename its directory (`git mv`), change `name` in its frontmatter, and fix the references that `git grep -n --untracked -w '<name>'` finds.
- **A plugin's skill**: it is installed under the new name. The plugin's other skills go on calling it by the old name, and reach the other skill of that name.

Then, per skill plugin:

```sh
npx skills@latest add <source> --skill <names> --agent universal claude-code --yes
```

`universal` puts each skill in `.agents/skills/<name>/`, where most agents read it. `claude-code` links it from `.claude/skills/<name>`, the one project directory Claude Code reads. `skills-lock.json` records the source and a hash of each skill. A plugin's skill with a new name is left out of `<names>` and installed in a run of its own:

```sh
npx skills@latest add <source> --skill <name> --rename <new name> --agent universal claude-code --yes
```

For each of those, collect for the report the lines where the plugin's other skills call it: `grep -rnw '<name>' .agents/skills/`.

Done when `npx skills@latest list --json` gives every one of the names `"status": "tracked"`, and each `.claude/skills/<name>/SKILL.md` can be read.

## 4. Turn the plugins off

In `.claude/settings.json`, delete the key of each skill plugin from `enabledPlugins`, and from `extraKnownMarketplaces` each marketplace that no plugin still enabled comes from. A key left with `{}` goes too. Everything else in the file stays.

Done when the file parses (`jq . .claude/settings.json`) and enables only the plugins that stay.

## 5. Fix the references

Per skill plugin, `git grep -n --untracked -e '<plugin>:' -e '<plugin>@'` finds the references:

- **A skill by its plugin name**, `/<plugin>:<skill>` or `<plugin>:<skill>`, as in a permission rule `Skill(<plugin>:<skill>)`: write `/<skill>` or `<skill>`, with the new name where you gave one.
- **How to install or update the plugin**: write in its place that the skills are files of the repository, and that `npx skills@latest update` updates them.
- **A line of an installed skill**: it stays, and goes into the report.

Then delete the clones of step 1.

Done when `git grep` finds no reference to a skill plugin outside the installed skills.
