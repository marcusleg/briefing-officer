# Briefing Officer — Product Requirements

Status: draft, documents the product as built in version 0.15.0 plus OPML import
and export and the Manage Feeds page. Last updated: 2026-12-10. Terms follow
`GLOSSARY.md`.

This is a lean, as-built PRD. It records what the application already does so
that later work has a shared baseline. The section layout follows the "Problem
Alignment / Solution Alignment" split of Kevin Yien's PRD template (the full
template recommended by Lenny's Newsletter), so it can grow into a full PRD by
adding sections rather than rewriting. See "Extending this document" at the end.

## 1. Overview

Briefing Officer is a self-hosted, multi-user news reader for RSS and Atom
feeds. At its center is AI writing at two depths: a lead of at most 80 words on
every article, dense enough to stand on its own, and a text summary of key facts
on request for quick digestion. The lead is not a teaser. It is written
so that a reader can decide they know enough and move on without opening
anything. Alongside this, AI keeps articles the reader would not care about out
of their inbox.

It runs as a single container with a SQLite database, is deployable with the
included Helm chart, and works with OpenAI, Azure OpenAI, Anthropic, or any
OpenAI-compatible API.

## 2. Problem and readers

People who follow many feeds spend most of their reading time triaging: opening
articles only to find they are irrelevant, duplicated, or sponsored. Existing
feed readers show headlines and excerpts, which is not enough to triage well, and
they offer no way to say "less of this" that actually learns.

**Primary reader:** an individual who self-hosts their own tools, follows tens of
feeds, and reads on both desktop and phone. Additional household or team members
may share the same instance with separate accounts.

Job stories:

- When new articles arrive, I want a one-paragraph lead for each that tells me
  the substance, so I can decide I know enough and move on, or dig deeper.
- When I have five minutes, I want the key facts of an article, so I can get the
  substance without reading the whole piece.
- When my hands or eyes are busy, I want an article read aloud to me, so I can
  keep up with news while doing something else.
- When a feed keeps producing articles I do not care about, I want to tell
  Briefing Officer once, so it stops showing me similar articles.
- When I find something worth keeping, I want to set it aside or star
  it, so I can find it again later.

## 3. Goals and non-goals

Goals:

- Let the reader finish with most articles from the lead alone. The lead
  informs; it does not tease.
- Keep the inbox to articles the reader actually wants to see.
- Work equally well on a phone and on a desktop, in light and dark mode.
- Stay simple to self-host: one container, one database file, no external
  trigger.
- Let the operator choose their AI provider.

Non-goals (as of this version):

- Being a full-text reading app. Reading the article happens on the source site;
  Briefing Officer only briefs the reader on it.
- Social features: sharing, commenting, or public profiles.
- Offline reading.

## 4. Key features (as built)

Ordered by importance to the core job of triaging news.

1. **Feed reading.** Subscribe to RSS and Atom feeds by URL, group them into
   categories, pause and resume automatic refresh per feed, and refresh a feed,
   a category, or everything on demand. The sidebar shows unread counts per
   feed. The Manage Feeds page, linked in the sidebar above the feed list, lists
   all feeds by category. It is where feeds and categories are added, edited and
   deleted. It also exports the feed list as OPML and imports an OPML file
   written by another feed reader, with its folders carried over as categories.
   Refreshes run in the background; open pages update themselves as leads arrive
   and offer a "Show N new articles" button when new articles land.
2. **AI lead.** Every ingested article gets a lead of at most 80 words that
   reports the news itself: what happened, the key facts, and any consequences
   the article states. It is written to inform, not to spark interest: for many
   articles the lead is all the reader needs. It is shown on the article card
   together with author, relative date, and a reading-time estimate.
3. **AI text summary.** On request, a streamed bullet list of 5 to 12 key facts
   or takeaways for one article, for readers who want the substance without
   reading the whole piece. It is the first answer of a chat opened on the
   article, where the reader can go on to ask about it.
4. **Read aloud.** Any chat answer, a text summary included, can be read aloud
   by a configured speech service or the browser's own voices.
5. **Article language.** Leads and text summaries are written in the language
   of the article.
6. **AI inbox filtering.** Each feed has "interested in" and "not interested in"
   keyword lists. At ingest, the AI filters out articles that do not match and records
   a one-sentence reason. Filtered articles stay reviewable in a Filtered view
   and can be restored.
7. **Not interested.** One click files an article as filtered and suggests three
   keywords at different breadths to add to the feed filter, so the filter
   learns from the rejection. Every action can be undone from a toast.
8. **Triage actions.** Dismiss, restore, read later, star, open the original,
   open the comments link when the feed provides one, and bulk dismiss for
   all articles or those older than a chosen number of days or weeks.
9. **Views.** Home inbox across all feeds, listing unread articles and then
   those saved for later; per-feed and per-category views with an All / Unread /
   Filtered switch, Read Later, Starred, History of the last 50 dismissed
   articles, and full-text search over titles, leads and article text.
10. **Keyboard navigation.** Move between articles, open the text summary, visit
    the original, and dismiss from the keyboard.
11. **Dashboard.** Charts of unread articles by feed, daily new, dismissed, and
    filtered articles, and daily AI token usage by model, over 7 days, 30 days,
    or 3 months.
12. **Accounts and multi-user.** Email and password sign-in and sign-up,
    optional generic OAuth / OIDC single sign-on, and fully separated data per
    reader. The first reader becomes administrator. Later sign-ups wait for
    administrator approval unless self-registration is enabled. Administrators
    can disable, enable, and delete accounts.
13. **Responsive UI.** Light, dark, and system theme; collapsible sidebar;
    phone-friendly card layout.

## 5. Key flows

- **Daily triage.** Sign in, land on the home inbox, skim leads, dismiss or read
  later as you go, open a text summary for the few articles that warrant it,
  open the original for the ones that warrant more. Articles saved
  for later stay in the inbox, below the unread ones, until they are dismissed.
- **Adding a feed.** Open Manage Feeds, choose "Add Feed", paste a URL,
  optionally set a title and category, adjust the prefilled "not interested in"
  defaults, save. The feed is fetched and its articles get leads and filter
  decisions.
- **Moving in from another feed reader.** Export an OPML file there, open Manage
  Feeds, choose "Import OPML" from the "…" menu, pick the file.
  Folders become categories, feeds already subscribed are skipped, and the new
  feeds are fetched in the background. A report says what was added and what
  could not be used.
- **Teaching the filter.** Click "not interested" on an article, pick one of the
  suggested keywords or type your own, and the feed filter updates. Review the
  Filtered view occasionally and restore anything caught wrongly.
- **Operator setup.** Run the container with a database path, one AI provider's
  credentials, an auth secret, and a base URL. Feeds refresh on their own every
  15 minutes by default.

Screenshots of the main screens live in `docs/screenshots/`.

## 6. Key logic and constraints

- Article state is a single status (unread, read later, dismissed, filtered)
  plus an independent starred mark. The state machine is documented in
  `docs/reference/article-status.md`.
- Articles older than 365 days are purged hourly by the background worker,
  except starred and read-later articles.
- The lead and the filter decision come from one AI call per article at ingest.
  Text summaries are generated on demand and streamed.
- The AI provider is chosen by environment variables; the first configured
  provider wins, in the order Anthropic, Azure OpenAI, OpenAI-compatible.
- All data is scoped by account. There is no sharing between accounts.
- The sign-up page is always reachable. With self-registration disabled, new
  accounts start disabled and an administrator enables them to approve. Sign-in
  to a disabled account tells the reader that approval is pending.
- Storage is SQLite. A background worker in the application process refreshes
  feeds, scrapes articles, and generates leads from a job table in the same
  database, with bounded concurrency and retries. Open pages are told about
  finished work over Server-Sent Events. Liveness and readiness endpoints exist
  for Kubernetes probes.

## 7. Open questions and known gaps

- Feed categories have an icon field in the schema that no UI uses.
- Failed background jobs are visible only in the database and the logs; there is
  no administrator view of them yet.
- The theme toggle is desktop-only; on mobile the system theme applies.
- Success metrics are not defined yet. Candidates: share of articles filtered
  versus restored, share of inbox articles dismissed without a text summary, token
  cost per article.

## Extending this document

Each section above maps onto a section of the full template:

| This document                | Full PRD section                                 |
| ---------------------------- | ------------------------------------------------ |
| 1 Overview                   | Header (name, one-liner, team, resources)        |
| 2 Problem and readers        | Problem Alignment → Narrative                    |
| 3 Goals and non-goals        | Problem Alignment → Goals / Non-goals            |
| 4 Key features               | Solution Alignment → Key Features                |
| 5 Key flows                  | Solution Alignment → Key Flows                   |
| 6 Key logic and constraints  | Solution Alignment → Key Logic                   |
| 7 Open questions, known gaps | Appendix → Open Questions; Future considerations |

To be added when needed: success metrics, high-level approach and evidence,
future considerations per feature, launch plan and operational checklist,
changelog, FAQ, and reviewer sign-off.
