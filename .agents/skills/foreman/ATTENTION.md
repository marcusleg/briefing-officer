# Attention list

The foreman manages the agents it dispatched, implementers and errands, and is how they reach the user. An agent that needs the user writes its question in its own session; the foreman gives that session a tab and points the user there with the **attention list**: the waiting agents in the order the user should take them, each with what it needs. The conversation itself happens in the agent's session: the foreman leaves the answers to the user.

## Waiting agents

List this foreman's agents, for each `<role>` of `implementer` and `errand`:

```sh
hc ls --all --json --label foreman.address=$HC_TERMINAL_ID --label foreman.role=<role>
```

A **waiting agent** is one of them that is either:

- live with status `done` (its turn ended), `blocked` (a permission prompt or question) or `error`, or with status `idle` after its first turn (a `turn` above 0), which is how OpenCode reports a turn that ended, or
- finished while its worktree, its `cwd`, still exists: it crashed or was closed without cleanup.

These are not waiting: an implementer whose PR has merged (step 1 of a pass cleans it up), and an agent the user dismissed at its current turn (its `foreman.dismissed` label, from `hc get <terminal>`, equals its `turn`).

## Keep the list

The list lives on the waiting agents as labels, so it survives between turns. Each waiting agent gets:

- `foreman.listed`: its current `turn`, so later updates know the rest is current.
- `foreman.rank`: its position in the list, from 1.
- `foreman.need`: `<emoji> <what it needs>`.

```sh
hc label <terminal> foreman.listed=<turn> foreman.rank=<position> 'foreman.need=<emoji> <what it needs>'
```

Quote the need as [`SKILL.md`](SKILL.md#agents) says.

- `<emoji>`: the kind of need, one of:
  - ❓ a question or decision
  - 🔐 a permission prompt
  - 💥 an error, or a terminal that exited
  - 📄 a report to read
- `<what it needs>`: a few words. Take them from the agent's `human attention needed` request when it sent one this turn; otherwise read the end of its screen (`hc read <terminal>`): the question it asks, the permission it waits on, the error it hit, `Report ready` for an errand that finished its task, `Exited` for a finished terminal.

The user works down the list from the top, one agent after another, so the order is the plan for their attention. Weigh two pulls and use judgment:

- **Urgency**: an agent stalled until the user answers, a blocked prompt, work other issues wait on, and how long it has waited pull an agent up. A report that is only there to read can usually wait.
- **Context switching**: agents about the same area, issue or kind of decision sit next to each other, so the user stays in one topic.

Update the list when an agent joins it: a waiting agent whose `foreman.listed` label is not its current `turn`. A `human attention needed` request or the watcher's `waiting` message is the usual sign. Rank the newcomer among the agents already listed and relabel those whose position changed. Show the newcomer ([`SKILL.md`](SKILL.md#agents)) unless it has finished, then show the list. A finished agent has no session to show: its tab, if it had one, closed with it.

Done when every waiting agent carries `foreman.listed` for its current turn, every live newcomer has a tab, and a changed list is shown.

## Show the list

Show the list in this session when it changes and when the user asks what needs them, as a table in its order. During a pass, the report's Needs you section ([`SKILL.md`](SKILL.md), step 6) is that showing:

```
| Agent | Needs |
|---|---|
| **<name>** | <emoji> <what it needs> |
```

`<name>` is its `foreman.title` label, which its tab carries. With no agent waiting, say so in one line.

## Dismiss an agent

When the user is done with an agent ("done with #941"), label it `foreman.dismissed=<turn>` and park it ([`SKILL.md`](SKILL.md#agents)). It rejoins the list when it waits again on a later turn. A request to clean up an errand follows [`ERRAND.md`](ERRAND.md) instead.
