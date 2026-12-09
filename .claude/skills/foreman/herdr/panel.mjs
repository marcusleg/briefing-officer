#!/usr/bin/env node
// The foreman's panel: the agents it dispatched, the issues queued for it and
// the issues awaiting triage. It runs in a terminal beside the foreman, so
// every herdr screen connected to this machine shows it, and it ends when the
// foreman's terminal ends.
//
// Usage: panel.mjs <foreman-terminal> <repo> <ready-label> [foreman-pane]
//
// Given the foreman's pane, the panel narrows itself to a third of the room
// the two share, the first time this machine's herdr window shows them.
//
// Agents come from herdr-core and their foreman.* labels, every few seconds.
// The foreman writes its attention list onto the waiting agents as labels:
// foreman.listed=<turn>, foreman.rank=<position>, foreman.need="<emoji> <words>".
// Issues come from GitHub once a minute.
//
// Click a group to fold it, an agent to show it in this machine's herdr
// window, an issue awaiting triage to start its triage errand. Ctrl-click an
// agent's address to peek at it from any screen. The row under the pointer
// offers Dismiss, or Clean up for an errand. Keys: ↑ ↓ or j k select, enter
// acts, d dismisses or cleans up, r reloads the issues.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  color,
  fit,
  narrow,
  pad,
  paint,
  parse,
  run,
  screen,
  width,
} from "./tui.mjs";

const [foreman, repo, ready = "ready-for-agent", splitFrom] =
  process.argv.slice(2);
if (!foreman || !repo) {
  console.error(
    "usage: panel.mjs <foreman-terminal> <repo> <ready-label> [foreman-pane]",
  );
  process.exit(2);
}

const SLOTS = 4;
const AGENTS_MS = 3000;
const ISSUES_MS = 60000;
const MESSAGE_MS = 15000;
const HERE = dirname(fileURLToPath(import.meta.url));
// Starts a triage errand. It finds the main checkout from its own folder.
const TRIAGE = join(HERE, "triage.sh");
// The triage labels besides needs-triage and the ready label.
const OTHER_TRIAGE_LABELS = ["needs-info", "ready-for-human", "wontfix"];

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

async function hcJson(args) {
  const r = await run("hc", [...args, "--json"]);
  return { ok: r.code === 0, value: parse(r.stdout) };
}

let ui = null;
const state = {
  terms: [],
  used: 0,
  watcher: false,
  issues: null,
  issuesError: null,
  starting: new Set(),
  failed: {},
  folded: new Set(["triage"]),
  selected: null,
  scroll: 0,
  message: null,
  narrowed: false,
};

function say(text) {
  state.message = { text: text.trim().split("\n").pop(), at: Date.now() };
  render();
}

// The foreman's agents: live ones, and finished ones whose worktree still
// exists. Ends the panel once the foreman's terminal is gone.
let polling = false;
async function pollAgents() {
  if (polling) return;
  polling = true;
  try {
    await readAgents();
  } finally {
    polling = false;
  }
}

async function readAgents() {
  const me = await hcJson(["get", foreman]);
  if (
    me.value?.error?.kind === "not_found" ||
    (me.ok && me.value?.state !== "live")
  )
    ui.quit(0);

  const terms = [];
  for (const role of ["implementer", "errand"]) {
    const list = await hcJson([
      "ls",
      "--all",
      "--label",
      `foreman.address=${foreman}`,
      "--label",
      `foreman.role=${role}`,
    ]);
    if (!list.ok) return;
    for (const t of list.value?.terminals ?? []) {
      const full = await hcJson(["get", t.address]);
      const info = full.ok && full.value;
      if (!info) continue;
      if (info.state !== "live" && !(info.cwd && existsSync(info.cwd)))
        continue;
      // `hc get` reports the status as an object; `hc ls` only its state.
      terms.push({ ...info, status: info.status?.state ?? info.status });
    }
  }
  const implementers = await hcJson([
    "ls",
    "--label",
    "foreman.role=implementer",
  ]);
  const watchers = await hcJson([
    "ls",
    "--label",
    "foreman.role=watcher",
    "--label",
    `foreman.address=${foreman}`,
  ]);
  state.terms = terms;
  if (implementers.ok) state.used = implementers.value?.terminals?.length ?? 0;
  if (watchers.ok) state.watcher = (watchers.value?.terminals?.length ?? 0) > 0;
  render();
  if (!state.narrowed) state.narrowed = await narrow(splitFrom, 1 / 3);
}

async function pollIssues() {
  const r = await run("gh", [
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
  ]);
  const issues = r.code === 0 && parse(r.stdout);
  if (issues) {
    state.issues = issues;
    state.issuesError = null;
  } else {
    state.issuesError = (r.stderr || "gh failed").trim().split("\n").pop();
  }
  render();
}

function agents() {
  return state.terms.map((term) => {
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
      name: labels.where?.split(" / ")[0] ?? term.address,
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

function issueRows(all) {
  const queued = [];
  const triage = [];
  const slugs = new Set(all.map((a) => a.slug).filter(Boolean));
  for (const i of state.issues ?? []) {
    const labels = i.labels.map((l) => l.name);
    if (labels.includes(ready) && i.assignees.length === 0) {
      const blockers = (i.blockedBy?.nodes ?? [])
        .filter((b) => b.state === "OPEN")
        .map((b) => `#${b.number}`);
      queued.push({
        ...i,
        model: modelOf(labels),
        note: blockers.length ? `blocked by ${blockers.join(", ")}` : "queued",
      });
    }
    const flagged = labels.includes("needs-triage");
    const triaged = labels.some(
      (l) => l === ready || OTHER_TRIAGE_LABELS.includes(l),
    );
    if ((flagged || !triaged) && !slugs.has(`triage-${i.number}`)) {
      triage.push({ ...i, note: flagged ? "needs-triage" : "no triage label" });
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
async function triage(n) {
  if (state.starting.has(n)) return;
  state.starting.add(n);
  delete state.failed[n];
  render();
  const r = await run(TRIAGE, [foreman, repo, String(n)], {
    cwd: HERE,
    timeout: 120000,
  });
  state.starting.delete(n);
  if (r.code !== 0) {
    state.failed[n] = (r.stderr || r.stdout || "triage failed")
      .trim()
      .split("\n")
      .pop()
      .replace(/^triage\.sh: /, "");
  }
  await pollAgents();
}

async function focus(address) {
  const r = await run("herdr-app", [
    "do",
    "agent.focus",
    JSON.stringify({ terminal: address }),
  ]);
  const error = parse(r.stdout)?.error;
  if (r.code !== 0 || error) say(`Can't show ${address}: ${error ?? r.stderr}`);
}

async function dismiss(a) {
  const r =
    a.role === "errand"
      ? await run("hc", ["send", foreman, `clean up ${a.slug}`])
      : await run("hc", ["label", a.address, `foreman.dismissed=${a.turn}`]);
  if (r.code !== 0) say(r.stderr || "failed");
  await pollAgents();
}

function toggle(id) {
  state.folded.has(id) ? state.folded.delete(id) : state.folded.add(id);
  render();
}

// One row: selection marker, mark, name and note on the left; address,
// model, effort and time on the right. The selected row shows its action in
// place of the time. Returns the line and where its action sits.
function row(cols, r, selected) {
  const actionLabel = selected && r.action ? r.action.label : null;
  const tail = 9;
  const wide = cols >= 64;
  const right = [
    r.address !== undefined && cols >= 40
      ? paint(pad(r.address ?? "", 6), color.dim)
      : null,
    wide ? paint(pad(r.model ?? "", 6), color.dim) : null,
    wide ? paint(pad(r.effort ?? "", 6), color.dim) : null,
    actionLabel
      ? paint(pad(actionLabel, tail, true), color.bold)
      : paint(pad(r.time ?? "", tail, true), color.dim),
  ].filter((x) => x !== null);
  const rightWidth =
    (r.address !== undefined && cols >= 40 ? 7 : 0) + (wide ? 14 : 0) + tail;
  const left = cols - rightWidth - 1 - 2 - 3;
  const mark = r.mark ?? "";
  const markCell = mark + " ".repeat(Math.max(0, 2 - width(r.markText ?? "")));
  // The name gets the room the note does not need, and the note at most 24.
  const noteNeed = r.note ? Math.min(width(r.note), 24) + 2 : 0;
  const name = fit(r.name, Math.max(0, left - noteNeed));
  const noteRoom = left - width(name) - 2;
  const note = r.note && noteRoom > 3 ? fit(r.note, noteRoom) : "";
  const leftText =
    paint(name, r.dim ? color.dim : null, selected ? color.bold : null) +
    (note ? "  " + paint(note, r.noteColor ?? color.dim) : "");
  const fill = " ".repeat(
    Math.max(0, left - width(name) - (note ? 2 + width(note) : 0)),
  );
  const line =
    (selected ? paint("›", color.bold) : " ") +
    " " +
    markCell +
    " " +
    leftText +
    fill +
    " " +
    right.join(" ");
  return { line, action: actionLabel ? [cols - tail, cols] : null };
}

function groupLine(id, label, count, labelColor) {
  const open = !state.folded.has(id);
  return {
    id: `g-${id}`,
    primary: () => toggle(id),
    render: (cols, selected) => ({
      line:
        (selected ? paint("›", color.bold) : " ") +
        " " +
        paint(open ? "▾" : "▸", color.dim) +
        " " +
        paint(label, labelColor ?? color.dim, color.bold) +
        " " +
        paint(count, color.dim),
    }),
  };
}

function textLine(text, codes = [color.dim]) {
  return {
    render: (cols) => ({ line: "    " + paint(fit(text, cols - 4), ...codes) }),
  };
}

// The panel's lines: a fixed header, scrolling groups and a fixed footer.
function model() {
  const now = Date.now();
  const all = agents();
  const needs = all
    .filter((a) => a.needs)
    .sort((a, b) => a.rank - b.rank || a.since - b.since);
  const working = all
    .filter((a) => !a.needs)
    .sort((a, b) => a.started - b.started);
  const { queued, triage: waiting } = issueRows(all);

  const item = (id, r, primary, action) => ({
    id,
    primary,
    action,
    render: (cols, selected) => row(cols, { ...r, action }, selected),
  });
  const group = (id, label, count, labelColor, rows, empty) => [
    groupLine(id, label, count, labelColor),
    ...(state.folded.has(id) ? [] : rows.length ? rows : [textLine(empty)]),
    { render: () => ({ line: "" }) },
  ];

  const needRows = needs.map((a) =>
    item(
      `n-${a.address}`,
      {
        mark: a.kind,
        markText: a.kind,
        name: a.name,
        note: a.need,
        noteColor: color.red,
        address: a.address,
        model: a.model,
        effort: a.effort,
        time: duration(now - a.since),
      },
      a.live ? () => focus(a.address) : null,
      {
        label: a.role === "errand" ? "Clean up" : "Dismiss",
        run: () => dismiss(a),
      },
    ),
  );
  const workingRows = [
    ...working.map((a) =>
      item(
        `w-${a.address}`,
        {
          // A dismissed agent waits too, only not on the user.
          mark: a.working ? paint("●", color.yellow) : paint("○", color.dim),
          markText: "●",
          name: a.name,
          note: a.dismissed ? "dismissed" : null,
          address: a.address,
          model: a.model,
          effort: a.effort,
          time: duration(now - a.started),
        },
        a.live ? () => focus(a.address) : null,
      ),
    ),
    ...queued.map((i) =>
      item(`q-${i.number}`, {
        mark: paint("○", color.dim),
        markText: "○",
        name: `#${i.number} ${i.title}`,
        note: i.note,
        address: "",
        model: i.model,
        effort: "high",
        dim: true,
      }),
    ),
  ];
  const triageRows = waiting.map((i) => {
    const starting = state.starting.has(i.number);
    const failed = state.failed[i.number];
    return item(
      `t-${i.number}`,
      {
        mark: starting ? paint("◌", color.dim) : "",
        markText: starting ? "◌" : "",
        name: `#${i.number} ${i.title}`,
        note: starting ? "starting…" : (failed ?? i.note),
        noteColor: failed && !starting ? color.red : null,
        dim: true,
      },
      starting ? null : () => triage(i.number),
    );
  });

  const body = [
    ...group(
      "needs",
      "Needs you",
      String(needs.length),
      needs.length ? color.red : null,
      needRows,
      "Nothing needs you.",
    ),
    ...group(
      "working",
      "Working & queued",
      `${working.length} + ${queued.length}`,
      null,
      workingRows,
      "Nothing is working or queued.",
    ),
    ...group(
      "triage",
      "Awaiting triage",
      state.issues ? String(waiting.length) : "…",
      null,
      triageRows,
      state.issues
        ? "Nothing awaits triage."
        : (state.issuesError ?? "Loading issues…"),
    ),
  ];
  return { needs: needs.length, body };
}

let current = { body: [], top: 0, rows: 0 };

function render() {
  if (!ui) return;
  const { cols, rows } = ui.size();
  const { needs, body } = model();

  const slots = [...Array(SLOTS).keys()]
    .map((i) => paint("■", i < state.used ? color.magenta : color.dim))
    .join("");
  const header = [
    " " +
      paint("Foreman", color.bold) +
      "  " +
      paint(fit(repo.split("/")[1] ?? repo, cols - 11), color.dim),
    " " +
      slots +
      " " +
      paint(`${state.used} of ${SLOTS} slots`, color.dim) +
      (needs
        ? paint(" · ", color.dim) +
          paint(`${needs} need${needs === 1 ? "s" : ""} you`, color.red)
        : ""),
    paint("─".repeat(cols), color.dim),
  ];

  if (state.message && Date.now() - state.message.at > MESSAGE_MS)
    state.message = null;
  const footer = [
    paint("─".repeat(cols), color.dim),
    state.message
      ? " " + paint(fit(state.message.text, cols - 2), color.red)
      : " " +
        paint("●", state.watcher ? color.green : color.red) +
        " " +
        paint(
          fit(
            (state.watcher ? "Watcher live" : "Watcher stopped") +
              " · ctrl-click an address to peek",
            cols - 4,
          ),
          state.watcher ? color.dim : color.red,
        ),
  ];

  const room = Math.max(0, rows - header.length - footer.length);
  const selectable = body.filter((l) => l.primary || l.action);
  if (state.selected && !selectable.some((l) => l.id === state.selected))
    state.selected = null;
  const at = body.findIndex((l) => l.id && l.id === state.selected);
  if (at >= 0 && at < state.scroll) state.scroll = at;
  if (at >= 0 && at >= state.scroll + room) state.scroll = at - room + 1;
  state.scroll = Math.max(0, Math.min(state.scroll, body.length - room));

  const shown = body.slice(state.scroll, state.scroll + room);
  const drawn = shown.map((l) => l.render(cols, l.id === state.selected));
  current = { body, shown, drawn, top: header.length, room };
  const lines = [
    ...header,
    ...drawn.map((d) => d.line),
    ...Array(room - drawn.length).fill(""),
    ...footer,
  ].slice(0, rows);
  ui.draw(lines);
}

function lineAt(y) {
  const i = y - current.top;
  if (i < 0 || i >= (current.shown?.length ?? 0)) return null;
  return { line: current.shown[i], drawn: current.drawn[i] };
}

function move(step) {
  const ids = current.body
    .filter((l) => l.primary || l.action)
    .map((l) => l.id);
  if (!ids.length) return;
  const i = ids.indexOf(state.selected);
  const from = i >= 0 ? i : step > 0 ? -1 : ids.length;
  state.selected = ids[Math.max(0, Math.min(ids.length - 1, from + step))];
  render();
}

const selectedLine = () => current.body.find((l) => l.id === state.selected);

ui = screen({
  onResize: render,
  onKey(key) {
    if (key === "up" || key === "k") move(-1);
    else if (key === "down" || key === "j") move(1);
    else if (key === "pageup") move(-Math.max(1, current.room - 1));
    else if (key === "pagedown") move(Math.max(1, current.room - 1));
    else if (key === "home") move(-Infinity);
    else if (key === "end") move(Infinity);
    else if (key === "enter" || key === "space") selectedLine()?.primary?.();
    else if (key === "d") selectedLine()?.action?.run();
    else if (key === "r") pollIssues();
    else if (key === "escape") {
      state.selected = null;
      render();
    }
  },
  onMouse({ kind, x, y }) {
    if (kind === "wheelup" || kind === "wheeldown") {
      // The selection keeps itself on screen: let go of it to scroll.
      state.selected = null;
      state.scroll += kind === "wheelup" ? -3 : 3;
      render();
      return;
    }
    const hit = lineAt(y);
    const target =
      hit && (hit.line.primary || hit.line.action) ? hit.line : null;
    if (kind === "move") {
      if ((target?.id ?? null) !== state.selected) {
        state.selected = target?.id ?? null;
        render();
      }
      return;
    }
    if (!target) return;
    const [from, to] = hit.drawn.action ?? [];
    if (target.action && state.selected === target.id && x >= from && x < to)
      target.action.run();
    else target.primary?.();
  },
});

render();
pollAgents();
pollIssues();
setInterval(pollAgents, AGENTS_MS);
setInterval(pollIssues, ISSUES_MS);
