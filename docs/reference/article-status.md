# Article status

What the database holds for an article, and which action moves it where.

## The columns

| Column            | Meaning                                                                             |
| ----------------- | ----------------------------------------------------------------------------------- |
| `status`          | `UNREAD` (default) · `READ_LATER` · `DISMISSED` · `FILTERED`                        |
| `statusChangedAt` | When `status` last changed. For a `DISMISSED` article this _is_ the dismissal time. |
| `filterReason`    | Why it was filtered. Only written alongside `FILTERED`, never cleared.              |
| `starred`         | Independent of `status`. Starring never touches `status` or `statusChangedAt`.      |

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

| Action             | Trigger                                                                  | Writes                                                                            |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Dismiss**        | `DismissButton`, `m` or a swipe left, while in inbox                     | `status = DISMISSED`                                                              |
| **Restore**        | The same button, `m` or a swipe left, while _not_ in inbox               | `status = UNREAD`                                                                 |
| **Read later**     | `ToggleReadLaterButton` (bookmark) or `l`, from any status               | `status = READ_LATER`; the button toggling off writes `UNREAD`, `l` never removes |
| **Not interested** | `NotInterestedButton` (thumbs down) or `x`, hidden when `FILTERED`       | `status = FILTERED`, `filterReason = READER_FILTER_REASON`                        |
| **AI filter**      | Lead generation at ingest, only if the article is `UNREAD`               | `status = FILTERED`, `filterReason` = model's reason                              |
| **Undo**           | Toast / popover after any of the above                                   | `status` = whatever it was before, via `undoArticleStatusChange`                  |
| **Star**           | `ToggleStarredButton` (star), from any status                            | `starred`, toggled, and toggled back by its toast's Undo; `status` stays as it is |
| **Read now**       | `VisitButton` (Read), `v` or a swipe right                               | Nothing: it opens the source in a new tab, without a referrer or an opener        |

Dismiss and Restore are one button: it renders as _Dismiss_ for an inbox article
and as _Restore_ otherwise.

On the client, the buttons, the hotkeys and the swipes only say what the reader
chose. The client triage module, `src/components/article/triage.tsx`, does the
rest for Dismiss, Restore, Read later, Star and Read now. It picks the action
that fits the article: Dismiss or Restore, and saving for later or removing, by
its `status`; starring or unstarring by `starred`. For those that write, it
calls the server action, shows the toast with its Undo, and shows an error
toast when the server refuses. Read now only opens the source. So an action
behaves the same whichever input chose it.

Not interested goes through the same module. A card's button and `x` share one
`useNotInterested`; the button on the text summary page, which has no `x`, has
its own. It marks the article and opens the keyword suggestions, in a popover or
on phones in a bottom sheet, with the Undo in them instead of in a toast.
Choosing it again while they are open closes them. Until then the button stays,
even once the page shows the article as `FILTERED`.

Undo does not apply an inverse. Each action returns the status the article held
before, as the server found it, and undo hands that back, so undoing a dismiss
on a `READ_LATER` article returns it to `READ_LATER`, and undoing Read Later on
a `DISMISSED` article returns it to `DISMISSED`. Undoing a restore of a
`FILTERED` article puts it back with the reason it still holds.

Undo of Not interested never hands back `FILTERED`. The server reports that when
the article was already filtered and the page does not show it yet; undo then
returns the article to the status it held before the reader's first marking or,
without one, to the status the page shows. It does the latter too when pressed
before the server has answered.

Every action of the reader's that writes, except Not interested, revalidates
`/feed` as a layout, which covers every list a status change or a star can
affect: the feeds, the inbox, Read Later, Starred, Filtered, History, Search
and the navigation counts. For Not interested, `useNotInterested` says when the
lists refresh.

## Bulk and background writes

- **Dismiss older than N days** (per feed or per category) — `UNREAD` →
  `DISMISSED` only. Never touches `READ_LATER`.
- **Delete older than N days** — removes any article that is not `READ_LATER`
  and not `starred`, regardless of status.

## The rule the code depends on

Status is written only through the triage module, `src/lib/triage.ts`: the
buttons, hotkeys, swipes and undo through the server actions in
`src/app/feed/article-actions.ts`, the chat, the bulk dismissal and the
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
