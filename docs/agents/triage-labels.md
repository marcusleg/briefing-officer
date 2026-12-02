# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

## Model labels

A `ready-for-agent` issue may carry one model label, which the
`dispatch-issues` skill uses for its implementer. Without one, it runs Opus.

| Label          | Model  | For                                                                                                       |
| -------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| `model:sonnet` | Sonnet | Small, fully specified changes: copy, config, a one-file fix with a clear repro                           |
| `model:fable`  | Fable  | Cross-cutting or design-heavy work, or an issue that went three review rounds on Opus without an approval |

Haiku has no label: an implementer works unattended through to merge, which
needs more judgment than Haiku brings.
