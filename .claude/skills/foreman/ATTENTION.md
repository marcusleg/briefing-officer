# Attention list

The foreman manages the agents it dispatched, implementers and errands,
and is how they reach the user. An agent that needs the user writes its
question in its own session; the foreman points the user there with the
**attention list**, a table with a row per waiting agent. The conversation itself
happens in the agent's session: the foreman leaves the answers to the user.

## Waiting agents

List this foreman's agents, for each `<role>` of `implementer` and
`errand`:

```sh
hc ls --all --json --label foreman.address=$HC_TERMINAL_ID --label foreman.role=<role>
```

A **waiting agent** is one of them that is either:

- live with status `done` (its turn ended), `blocked` (a permission prompt or
  question) or `error`, or
- finished while its worktree, its `cwd`, still exists: it crashed or was
  closed without cleanup.

These are not waiting: an implementer whose PR has merged (step 1 of a pass
cleans it up), and an agent the user dismissed at its current turn (its
`foreman.dismissed` label, from `hc get <terminal>`, equals its `turn`).

## Write the list

A Markdown table with a row per waiting agent:

```
| Agent | Needs |
|---|---|
| **<name>** | <emoji> <what it needs> |
```

- `<name>`: how the user finds its space: `#<n> <short title>` for an
  implementer, the space's title (the part of `where` before ` / `) for an
  errand.
- `<emoji>`: the kind of need, one of:
  - ❓ a question or decision
  - 🔐 a permission prompt
  - 💥 an error, or a terminal that exited
  - 📄 a report to read
- `<what it needs>`: a few words. Take them from the agent's
  `human attention needed` request when it sent one this turn; otherwise read
  the end of its screen (`hc read <terminal>`): the question it asks, the
  permission it waits on, the error it hit, `Report ready` for an errand that
  finished its task, `Exited` for a finished terminal.

The user works down the table from the top, one agent after another, so the
order is the plan for their attention. Weigh two pulls and use judgment:

- **Urgency**: an agent stalled until the user answers, a blocked prompt,
  work other issues wait on, and how long it has waited pull an agent up.
  A report that is only there to read can usually wait.
- **Context switching**: agents about the same area, issue or kind of
  decision sit next to each other, so the user stays in one topic.

## Post the list

Post it, as the table followed by this line, when:

```
`Ctrl+Shift+K` jumps to an agent.
```

- an agent joins: a waiting agent whose `foreman.listed` label is not its
  current `turn`. A `human attention needed` request or the watcher's
  `waiting` message is the usual sign.
- a pass the user or `/loop` started with `/foreman` finds any agent
  waiting. This is the reminder.
- the user asks what needs them. With no agent waiting, say so in one line.

Then label each listed agent `hc label <terminal> foreman.listed=<turn>`.
Otherwise, with nothing new, post nothing.

## Dismiss an agent

When the user is done with an agent ("done with #941"), label it
`foreman.dismissed=<turn>`. It rejoins the list when it waits again on a
later turn. A request to clean up an errand follows [`ERRAND.md`](ERRAND.md)
instead.
