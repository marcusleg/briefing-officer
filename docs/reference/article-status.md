# Article status

What the database holds for an article, and which action moves it where.

## The columns

| Column            | Meaning                                                                             |
| ----------------- | ----------------------------------------------------------------------------------- |
| `status`          | `UNREAD` (default) · `READ_LATER` · `DISMISSED` · `FILTERED`                        |
| `statusChangedAt` | When `status` last changed. For a `DISMISSED` article this _is_ the dismissal time. |
| `filterReason`    | Why it was filtered. Only written alongside `FILTERED`, never cleared.              |
| `archived`        | Independent of `status`. Archiving never touches `status` or `statusChangedAt`.     |

`UNREAD` and `READ_LATER` are the **inbox** (`isInInbox()` in
`src/lib/article.ts`). `DISMISSED` and `FILTERED` are what an article leaves the
inbox for.

## State machine

```mermaid
stateDiagram-v2
    [*] --> UNREAD: ingest

    UNREAD --> READ_LATER: read later
    READ_LATER --> UNREAD: read later (toggle off)

    UNREAD --> DISMISSED: dismiss
    READ_LATER --> DISMISSED: dismiss

    UNREAD --> FILTERED: not interested / AI filter
    READ_LATER --> FILTERED: not interested
    DISMISSED --> FILTERED: not interested

    DISMISSED --> UNREAD: restore
    FILTERED --> UNREAD: restore

    DISMISSED --> READ_LATER: read later
    FILTERED --> READ_LATER: read later

    note right of FILTERED
        Sets filterReason.
        AI filter only ever fires
        from UNREAD.
    end note
```

Every arrow also writes `statusChangedAt = now()`.

## The actions

| Action             | Trigger                                                            | Writes                                                                            |
| ------------------ | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Dismiss**        | `DismissButton` while in inbox, `m` hotkey                         | `status = DISMISSED`                                                              |
| **Restore**        | Same button while _not_ in inbox, `m` hotkey                       | `status = UNREAD`                                                                 |
| **Read later**     | `ToggleReadLaterButton` (bookmark) or `l`, from any status         | `status = READ_LATER`; the button toggling off writes `UNREAD`, `l` never removes |
| **Not interested** | `NotInterestedButton` (thumbs down) or `x`, hidden when `FILTERED` | `status = FILTERED`, `filterReason = READER_FILTER_REASON`                        |
| **AI filter**      | Lead generation at ingest, only if the article is `UNREAD`         | `status = FILTERED`, `filterReason` = model's reason                              |
| **Undo**           | Toast / popover after any of the above                             | `status` = whatever it was before, via `undoArticleStatusChange`                  |

Dismiss and Restore are one button: it renders as _Dismiss_ for an inbox article
and as _Restore_ otherwise.

Undo does not apply an inverse. Each action returns the status the article held
before, as the server found it, and undo hands that back, so undoing a dismiss
on a `READ_LATER` article returns it to `READ_LATER`, and undoing Read Later on
a `DISMISSED` article returns it to `DISMISSED`. Undoing a restore of a
`FILTERED` article puts it back with the reason it still holds.

Every action except Not interested revalidates `/feed` as a layout, which
covers every list a status change can affect: the feeds, the inbox, Read
Later, Filtered, History and the navigation counts.

## Bulk and background writes

- **Dismiss older than N days** (per feed or per category) — `UNREAD` →
  `DISMISSED` only. Never touches `READ_LATER`.
- **Delete older than N days** — removes any article that is not `READ_LATER`
  and not `archived`, regardless of status.

## The rule the code depends on

Status is written only through the triage module, `src/lib/triage.ts`: the
buttons, hotkeys and undo through the server actions in
`src/lib/repository/articleRepository.ts`, the chat, the bulk dismissal and the
AI filter decision. The server actions only resolve the signed-in reader,
forward to it and revalidate. It always writes `status` and `statusChangedAt` together;
writing one without the other breaks History, which reads `statusChangedAt` as
the dismissal time. It leaves articles already in the target status untouched,
so a second dismiss, from a button, a hotkey or the chat, keeps the first
dismissal time.

## Gotchas

- `filterReason` survives a restore. It is only ever written, never reset, and
  the UI simply stops showing it once the status is no longer `FILTERED`.
- The AI filter is guarded on `status === "UNREAD"` in the same statement that
  writes it. The reader may act while the model is still writing, and a retried
  job can reach an article long triaged; without that guard a late verdict
  could pull a `READ_LATER` article out of the queue or clobber a dismissal
  time. The verdict is written just before the lead, in a separate statement.
- `markArticleAsNotInteresting` deliberately does **not** revalidate. Its caller
  keeps a popover open over the article it just filtered and revalidates once
  that popover closes.
