# Claude-only instructions

The kinds of Claude-only instruction that step 3 of [`declaude`](SKILL.md) looks for, each with what other agents make of it and the alternative to recommend. This finds the ones that carry a marker, and some lines that are none; a tool or a mode named in plain words shows only in reading:

```sh
grep -nE 'CLAUDE_|\$ARGUMENTS|\$[0-9]|!`|^@|\.claude/|CLAUDE\.md|[Cc]laude|(^|[^[:alnum:]/])/[a-z0-9-]+:[a-z][a-z0-9-]*|mcp__|[A-Z][A-Za-z]+ tool|(^|[^[:alnum:]/])/(loop|clear|compact|plugin)|^(disable-model-invocation|user-invocable|when_to_use|argument-hint|arguments|context|agent|model|effort|paths|hooks):' <file>
```

| Claude-only instruction | Other agents | Alternative |
| --- | --- | --- |
| A line `@<path>` that imports a file into `AGENTS.md` | read the line as text and never open the file | A sentence that names the file and says when to read it: `Before changing the schema, read docs/schema.md.` |
| A skill by its plugin name: `/<plugin>:<skill>` | have no plugin, and the skill under another name or not at all | `/<skill>`, or `the <skill> skill`, once the skill is a file of the repository ([`PLUGINS.md`](PLUGINS.md) installs it) |
| `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_SESSION_ID}` and the other `${CLAUDE_…}` variables in a skill | read the name as text, and their shell expands it to nothing | A path relative to the skill's directory, which the Agent Skills format resolves there: `scripts/render.sh`, `[REFERENCE.md](REFERENCE.md)`. For the repository's root, `git rev-parse --show-toplevel`. |
| The arguments by placeholder: `$ARGUMENTS`, `$0`, `$1`, a name from `arguments` | read the placeholder as text | Words for what the user passes: `the PR numbers the user names, or every open PR when they name none`. |
| A command run before the skill loads: `` !`<command>` `` or a ```` ```! ```` block | read the command as text, without its output | A step that has the agent run it: `Run git status --short first.` |
| Frontmatter outside the Agent Skills format, which has `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools`: `disable-model-invocation`, `user-invocable`, `when_to_use`, `argument-hint`, `arguments`, `context`, `agent`, `model`, `effort`, `paths`, `hooks` and others | ignore the field | The field stays, for Claude Code. What the skill relies on goes into what every agent reads. `disable-model-invocation`: a description that ends `Run only when the user asks for it by name.` `when_to_use` and `paths`: part of the description. `argument-hint` and `arguments`: what the user passes, in the description. `context: fork`: a first step that hands the task to a subagent. `hooks`: the check as a step of the skill. |
| A tool by Claude Code's name for it: `Bash`, `Read`, `Edit`, `Grep`, `Glob`, `Task`, `Agent`, `Skill`, `TodoWrite`, `AskUserQuestion`, `WebFetch`, `mcp__<server>__<tool>`, a subagent type such as `Explore` | have the same tool under another name | The action in words: `ask the user`, `search the files for …`, `start a subagent for each …`, `use the <name> skill`, `keep a task list`. For an MCP tool, the server and what to do with it. |
| A command or mode of Claude Code: `/loop`, `/compact`, `/clear`, `/plugin`, plan mode, a permission mode, `ultrathink` | have none of that name | What it is for, in words: `repeat the pass every 20 minutes`, `plan before you edit`. |
| The `claude` CLI and its models: `claude -p`, `claude --model opus`, `opus`, `sonnet`, `haiku` | start their own sessions another way, on other models | Where any agent will do, the task instead of the command: `start another agent session in the worktree with this task`, `the strongest model you can start`. |
| A path under `.claude/` or `~/.claude/` as the place to read or write, or `CLAUDE.md` as the file to read or update | keep nothing there | `AGENTS.md` for instructions, with the rules of `.claude/rules/` as sections of it. `.agents/skills/` for skills. |
| The reader addressed as Claude: `Claude should …`, `As Claude, you …` | are not Claude | `you`, or `the agent`. |

A skill that lives in `.claude/skills/` alone, or as a file in `.claude/commands/`, is a finding too: no other agent loads it. The alternative is the directory `.agents/skills/<name>/`, linked from `.claude/skills/<name>`, with a command file becoming its `SKILL.md` under `name` and `description` frontmatter.

Where only Claude Code can do what the instruction asks, the alternative is to say so: the line names the agent it is for (`In Claude Code, run it as /loop 20m /<skill>.`), and a skill that cannot run without Claude Code declares it in its frontmatter: `compatibility: Requires Claude Code, with the claude CLI on the PATH.`
