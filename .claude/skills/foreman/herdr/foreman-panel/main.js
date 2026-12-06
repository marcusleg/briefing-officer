// The foreman's panel: the agents it dispatched, the issues queued for it and
// the issues awaiting triage, beside the foreman's own terminal.
//
// props(): { foreman: "<terminal address>", repo: "<owner>/<name>", ready: "<ready label>" }
//
// Clicking an issue awaiting triage starts a triage errand for it.
//
// Agents come live from herdr's terminals() and their foreman.* labels. The
// foreman writes its attention list onto the waiting agents as labels:
// foreman.listed=<turn>, foreman.rank=<position>, foreman.need="<emoji> <words>".
// Issues and finished agents are polled once a minute while the window shows.

import { h_flex, v_flex } from "gpui-base";
import { View, div, svg } from "gpui-kit";
import {
  checking,
  exec,
  focused,
  hc,
  panes,
  props,
  run,
  spaces,
  terminals,
  theme,
  window,
} from "herdr";

const SLOTS = 4;
const POLL_MS = 60000;
// Starts a triage errand, relative to the main checkout: the foreman's folder.
const TRIAGE = ".claude/skills/foreman/herdr/triage.sh";
// The triage labels besides needs-triage and the ready label, which props()
// names.
const OTHER_TRIAGE_LABELS = ["needs-info", "ready-for-human", "wontfix"];
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;

// The value after a flag in an agent's command line: `--model opus`.
function flag(argv, name) {
  const i = (argv ?? []).indexOf(name);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
}

// A terminal started with the agent's command carries it in argv; one started
// as a shell carries it in its foreground program.
function argvOf(term) {
  return term.argv?.includes("--model")
    ? term.argv
    : (term.foreground?.argv ?? term.argv ?? []);
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// What a waiting agent needs, until the foreman says in its own words.
function fallbackNeed(term) {
  if (term.state === "finished") return "💥 Exited";
  if (term.status === "error") return "💥 Error";
  if (term.status === "blocked") return "🔐 Blocked";
  return "❓ Waiting for you";
}

function modelOf(labels) {
  if (labels.includes("model:fable")) return "fable";
  if (labels.includes("model:sonnet")) return "sonnet";
  return "opus";
}

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export default class ForemanPanel extends View {
  init(_props, cx) {
    this.hovered = null;
    this.issues = null;
    this.finished = [];
    this.starting = new Set();
    this.failed = {};
    this.folded = new Set(parse(localStorage.getItem("folded")) ?? ["triage"]);
    this.polledAt = 0;
    this.poll(cx);
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible) this.poll(cx);
      // Wait and run times move on.
      cx.notify();
    });
  }

  // A new split takes half the tab. The first time this pane is on screen, it
  // narrows itself to a third of the tab; herdr resizes only panes on screen.
  size() {
    const tab = terminals().find((x) => x.address === props()?.foreman)
      ?.labels?.["herdr.tab"];
    const pane = panes().find(
      (x) => x.mod === "foreman-panel" && x.tab === tab,
    )?.pane;
    if (
      !this.width ||
      !pane ||
      focused()?.tab !== tab ||
      localStorage.getItem("sized") === pane
    )
      return;
    localStorage.setItem("sized", pane);
    run("pane.resize", {
      pane,
      direction: "right",
      px: Math.round(this.width / 3),
    });
  }

  // Polls at most once a minute. A hidden window skips the timer's polls;
  // render catches up once it shows again.
  poll(cx) {
    const { repo, foreman } = props() ?? {};
    if (
      checking() ||
      !repo ||
      !foreman ||
      Date.now() - this.polledAt < POLL_MS / 2
    )
      return;
    this.polledAt = Date.now();
    cx.spawn(async (cx) => {
      const r = await exec("gh", [
        "issue",
        "list",
        "--repo",
        repo,
        "--state",
        "open",
        "--limit",
        "200",
        "--json",
        "number,title,labels,assignees,blockedBy",
      ]).catch(() => null);
      if (r?.code === 0) this.issues = parse(r.stdout) ?? this.issues;
      this.finished = await this.finishedAgents(foreman);
      cx.notify();
    });
  }

  // Agents that ended while their worktree still exists. terminals() holds
  // live terminals only, so ask the core for finished ones.
  async finishedAgents(foreman) {
    const found = [];
    for (const role of ["implementer", "errand"]) {
      const r = await hc([
        "ls",
        "--all",
        "--json",
        "--label",
        `foreman.address=${foreman}`,
        "--label",
        `foreman.role=${role}`,
      ]);
      for (const term of (r.code === 0 && parse(r.stdout)?.terminals) || []) {
        if (term.state !== "finished") continue;
        const full = await hc(["get", term.address, "--json"]);
        const info = full.code === 0 && parse(full.stdout);
        if (!info?.cwd) continue;
        const there = await exec("test", ["-d", info.cwd]).catch(() => null);
        if (there?.code === 0) found.push(info);
      }
    }
    return found;
  }

  agents() {
    const foreman = props()?.foreman;
    const live = terminals().filter(
      (term) =>
        term.labels?.["foreman.address"] === foreman &&
        ["implementer", "errand"].includes(term.labels?.["foreman.role"]),
    );
    const names = new Map(spaces().map((s) => [s.id, s.name]));
    return [...live, ...this.finished].map((term) => {
      const labels = term.labels ?? {};
      const argv = argvOf(term);
      const waiting =
        term.state === "finished" ||
        ["done", "blocked", "error"].includes(term.status);
      const listed = labels["foreman.listed"] === String(term.turn);
      const [kind, ...words] = (
        (listed && labels["foreman.need"]) ||
        fallbackNeed(term)
      ).split(" ");
      return {
        address: term.address,
        role: labels["foreman.role"],
        slug: labels["foreman.errand"] ?? null,
        name:
          names.get(labels["herdr.space"]) ??
          labels.where?.split(" / ")[0] ??
          term.address,
        model: flag(argv, "--model"),
        effort: flag(argv, "--effort"),
        started: term.created_ms,
        since: term.status_ms ?? term.finished_ms ?? term.created_ms,
        live: term.state === "live",
        working: term.status === "working",
        dismissed: waiting && labels["foreman.dismissed"] === String(term.turn),
        needs: waiting && labels["foreman.dismissed"] !== String(term.turn),
        rank: listed ? Number(labels["foreman.rank"] ?? Infinity) : Infinity,
        kind,
        need: words.join(" "),
        turn: term.turn,
      };
    });
  }

  issueRows(agents) {
    const ready = props()?.ready ?? "ready-for-agent";
    const queued = [];
    const triage = [];
    const slugs = new Set(agents.map((a) => a.slug).filter(Boolean));
    for (const i of this.issues ?? []) {
      const labels = i.labels.map((l) => l.name);
      if (labels.includes(ready) && i.assignees.length === 0) {
        const blockers = (i.blockedBy?.nodes ?? [])
          .filter((b) => b.state === "OPEN")
          .map((b) => `#${b.number}`);
        queued.push({
          ...i,
          model: modelOf(labels),
          note: blockers.length
            ? `blocked by ${blockers.join(", ")}`
            : "queued",
        });
      }
      const flagged = labels.includes("needs-triage");
      const triaged = labels.some(
        (l) => l === ready || OTHER_TRIAGE_LABELS.includes(l),
      );
      if ((flagged || !triaged) && !slugs.has(`triage-${i.number}`)) {
        triage.push({
          ...i,
          note: flagged ? "needs-triage" : "no triage label",
        });
      }
    }
    const byNumber = (a, b) => a.number - b.number;
    const blocked = (i) => (i.note === "queued" ? 0 : 1);
    // Unblocked ones first: they start when a slot frees up.
    queued.sort((a, b) => blocked(a) - blocked(b) || byNumber(a, b));
    return { queued, triage: triage.sort(byNumber) };
  }

  // Starts a triage errand for issue n in its own space and worktree. On
  // success its agent appears under Working and the issue leaves the list.
  triage(n, cx) {
    const { foreman, repo } = props() ?? {};
    const cwd = terminals().find((x) => x.address === foreman)?.cwd;
    this.starting.add(n);
    delete this.failed[n];
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(TRIAGE, [foreman, repo, String(n)], {
        cwd,
        timeout: 120000,
      }).catch((e) => ({ code: 1, stderr: String(e) }));
      this.starting.delete(n);
      if (r.code !== 0) {
        this.failed[n] = (r.stderr || r.stdout || "triage failed")
          .trim()
          .split("\n")
          .pop()
          .replace(/^triage\.sh: /, "");
      }
      cx.notify();
    });
  }

  toggle(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    localStorage.setItem("folded", JSON.stringify([...this.folded]));
    cx.notify();
  }

  group(t, id, label, count, color, rows) {
    const open = !this.folded.has(id);
    return [
      h_flex()
        .id(`g-${id}`)
        .px(14)
        .pt(12)
        .pb(3)
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.toggle(id, cx))
        .child(
          div()
            .text_color(color ?? t.dim)
            .child(label),
        )
        .child(div().text_color(t.dim).child(count))
        .child(div().flex_1())
        .child(
          svg(ICON(`chevron-${open ? "down" : "right"}`))
            .size(11)
            .flex_none()
            .text_color(t.dim),
        ),
      ...(open ? rows : []),
    ];
  }

  // One dense row: mark, name, note, model, effort, time. An `action`
  // replaces the time while the pointer is on the row.
  row(
    t,
    id,
    {
      mark,
      name,
      note,
      noteColor,
      model,
      effort,
      time,
      dim,
      tint,
      onClick,
      action,
    },
  ) {
    const hovered = this.hovered === id;
    return h_flex()
      .id(id)
      .mx(6)
      .px(8)
      .h(26)
      .rounded(6)
      .gap(8)
      .items_center()
      .text_size(12)
      .when(Boolean(tint), (el) => el.bg(tint))
      .when(Boolean(onClick), (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click(onClick),
      )
      .on_hover((on, cx) => {
        if (on) this.hovered = id;
        else if (this.hovered === id) this.hovered = null;
        cx.notify();
      })
      .child(h_flex().w(16).flex_none().justify_center().child(mark))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(8)
          .items_center()
          .child(
            div()
              .flex_none()
              .max_w(260)
              .truncate()
              .text_color(dim ? t.dim : t.foreground)
              .child(name),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_color(noteColor ?? t.dim)
              .child(note ?? ""),
          ),
      )
      .child(
        div()
          .w(46)
          .flex_none()
          .text_size(11)
          .text_color(t.dim)
          .child(model ?? ""),
      )
      .child(
        div()
          .w(46)
          .flex_none()
          .text_size(11)
          .text_color(t.dim)
          .child(effort ?? ""),
      )
      .child(
        div()
          .w(58)
          .flex_none()
          .flex()
          .justify_end()
          .text_size(11)
          .text_color(t.dim)
          .child(
            action && hovered
              ? div()
                  .id(`${id}-action`)
                  .text_color(t.muted)
                  .hover((s) => s.text_color(t.foreground))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    action.run();
                    this.hovered = null;
                    cx.notify();
                  })
                  .child(action.label)
              : div().child(time ?? ""),
          ),
      );
  }

  render(cx) {
    this.size();
    if (Date.now() - this.polledAt > POLL_MS) this.poll(cx);
    const t = theme();
    const p = props() ?? {};
    const now = Date.now();
    const all = this.agents();
    const needs = all
      .filter((a) => a.needs)
      .sort((a, b) => a.rank - b.rank || a.since - b.since);
    const working = all
      .filter((a) => !a.needs)
      .sort((a, b) => a.started - b.started);
    const { queued, triage } = this.issueRows(all);
    const used = terminals().filter(
      (x) => x.labels?.["foreman.role"] === "implementer",
    ).length;
    const watcher = terminals().some(
      (x) =>
        x.labels?.["foreman.role"] === "watcher" &&
        x.labels?.["foreman.address"] === p.foreman,
    );
    const focus = (a) =>
      a.live ? () => run("agent.focus", { terminal: a.address }) : null;

    const needRows = needs.map((a) =>
      this.row(t, `n-${a.address}`, {
        mark: div().text_size(12).child(a.kind),
        name: a.name,
        note: a.need,
        noteColor: t.blocked,
        model: a.model,
        effort: a.effort,
        time: duration(now - a.since),
        tint: t.blocked + "14",
        onClick: focus(a),
        action:
          a.role === "errand"
            ? {
                label: "Clean up",
                run: () => hc(["send", p.foreman, `clean up ${a.slug}`]),
              }
            : {
                label: "Dismiss",
                run: () =>
                  hc(["label", a.address, `foreman.dismissed=${a.turn}`]),
              },
      }),
    );
    const ring = () => div().size(7).rounded(4).border(1.5).border_color(t.dim);
    const workingRows = [
      ...working.map((a) =>
        this.row(t, `w-${a.address}`, {
          // A dismissed agent waits too, only not on the user.
          mark: a.working
            ? svg(ICON("spinner")).size(12).text_color(t.working).spin(900)
            : ring(),
          name: a.name,
          note: a.dismissed ? "dismissed" : null,
          model: a.model,
          effort: a.effort,
          time: duration(now - a.started),
          onClick: focus(a),
        }),
      ),
      ...queued.map((i) =>
        this.row(t, `q-${i.number}`, {
          mark: ring(),
          name: `#${i.number} ${i.title}`,
          note: i.note,
          model: i.model,
          effort: "high",
          dim: true,
        }),
      ),
    ];
    const triageRows = triage.map((i) => {
      const starting = this.starting.has(i.number);
      const failed = this.failed[i.number];
      return this.row(t, `t-${i.number}`, {
        mark: starting
          ? svg(ICON("spinner")).size(12).text_color(t.dim).spin(900)
          : div(),
        name: `#${i.number} ${i.title}`,
        note: starting ? "starting…" : (failed ?? i.note),
        noteColor: failed && !starting ? t.blocked : null,
        dim: true,
        onClick: starting ? null : (_e, cx) => this.triage(i.number, cx),
      });
    });

    const header = v_flex()
      .px(14)
      .pt(12)
      .pb(10)
      .gap(7)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(div().text_size(13.5).font_semibold().child("Foreman"))
          .child(
            div()
              .text_size(11)
              .text_color(t.dim)
              .child(p.repo?.split("/")[1] ?? ""),
          ),
      )
      .child(
        h_flex()
          .items_center()
          .gap(10)
          .text_size(11.5)
          .child(
            h_flex()
              .gap(3)
              .children(
                [...Array(SLOTS).keys()].map((i) =>
                  div()
                    .w(16)
                    .h(6)
                    .rounded(3)
                    .bg(i < used ? t.accent : t.border),
                ),
              ),
          )
          .child(div().text_color(t.muted).child(`${used} of ${SLOTS} slots`))
          .when(needs.length > 0, (el) =>
            el.child(div().text_color(t.dim).child("·")).child(
              div()
                .text_color(t.blocked)
                .font_medium()
                .child(
                  `${needs.length} need${needs.length === 1 ? "s" : ""} you`,
                ),
            ),
          ),
      );

    const footer = h_flex()
      .px(14)
      .h(30)
      .flex_none()
      .gap(8)
      .items_center()
      .border_t(1)
      .border_color(t.border)
      .text_size(11)
      .child(
        div()
          .size(6)
          .rounded(3)
          .bg(watcher ? t.done : t.blocked),
      )
      .child(
        div()
          .text_color(watcher ? t.dim : t.blocked)
          .child(watcher ? "Watcher live" : "Watcher stopped"),
      );

    const empty = (text) => [
      div().px(22).py(3).text_size(12).text_color(t.dim).child(text),
    ];
    return v_flex()
      .id("root")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_color(t.foreground)
      .on_size_change((size) => {
        this.width = size.width;
        this.size();
      })
      .child(header)
      .child(
        v_flex()
          .id("fp-body")
          .flex_1()
          .min_h(0)
          .pb(10)
          .overflow_y_scrollbar()
          .children([
            ...this.group(
              t,
              "needs",
              "Needs you",
              String(needs.length),
              needs.length ? t.blocked : null,
              needRows.length ? needRows : empty("Nothing needs you."),
            ),
            ...this.group(
              t,
              "working",
              "Working & queued",
              `${working.length} + ${queued.length}`,
              null,
              workingRows.length
                ? workingRows
                : empty("Nothing is working or queued."),
            ),
            ...this.group(
              t,
              "triage",
              "Awaiting triage",
              this.issues ? String(triage.length) : "…",
              null,
              triageRows.length
                ? triageRows
                : empty(
                    this.issues ? "Nothing awaits triage." : "Loading issues…",
                  ),
            ),
          ]),
      )
      .child(footer);
  }
}
