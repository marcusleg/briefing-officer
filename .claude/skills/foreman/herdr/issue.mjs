#!/usr/bin/env node
// The GitHub issue an agent works on, in a terminal beside the agent: its
// title, state, labels, description and comments, as `gh issue view` renders
// them. It runs in a terminal, so every herdr screen connected to this
// machine shows it.
//
// Usage: issue.mjs <repo> <issue> [agent-pane]
//
// Given the agent's pane, it narrows itself to two fifths of the room the two
// share, the first time this machine's herdr window shows them.
//
// Reloads once a minute, keeping the scroll position, so labels and comments
// the agent adds show up. Scroll with the wheel, ↑ ↓ j k, page up and down,
// home and end; r reloads.

import { color, narrow, paint, run, screen } from "./tui.mjs";

const [repo, issue, splitFrom] = process.argv.slice(2);
if (!repo || !issue) {
  console.error("usage: issue.mjs <repo> <issue> [agent-pane]");
  process.exit(2);
}

const RELOAD_MS = 60000;

let lines = [`Loading #${issue}…`];
let failed = false;
let scroll = 0;
let renderedFor = 0;
let ui = null;
let narrowed = false;

async function load() {
  const { cols } = ui.size();
  const r = await run(
    "gh",
    ["issue", "view", String(issue), "--repo", repo, "--comments"],
    {
      env: {
        ...process.env,
        GH_FORCE_TTY: String(Math.max(20, cols - 1)),
        GH_PAGER: "cat",
        GH_PROMPT_DISABLED: "1",
      },
    },
  );
  if (r.code === 0) {
    lines = r.stdout.replace(/\s+$/, "").split("\n");
    failed = false;
    renderedFor = cols;
  } else if (failed || lines.length <= 1) {
    // A failed reload keeps the issue it already shows.
    lines = (r.stderr || "gh failed").trim().split("\n");
    failed = true;
  }
  render();
  if (!narrowed) narrowed = await narrow(splitFrom, 2 / 5);
}

function render() {
  const { cols, rows } = ui.size();
  const room = Math.max(1, rows - 1);
  scroll = Math.max(0, Math.min(scroll, lines.length - room));
  const shown = lines
    .slice(scroll, scroll + room)
    .map((l) => (failed ? paint(l, color.red) : l));
  const end = Math.min(lines.length, scroll + room);
  const where =
    lines.length > room ? ` · ${Math.round((end / lines.length) * 100)}%` : "";
  const footer = paint(
    ` #${issue} · reloads every minute · r reloads${where}`.slice(0, cols),
    color.dim,
  );
  ui.draw([...shown, ...Array(room - shown.length).fill(""), footer]);
}

function by(step) {
  scroll += step;
  render();
}

ui = screen({
  onResize() {
    render();
    if (ui.size().cols !== renderedFor) load();
  },
  onKey(key) {
    const page = Math.max(1, ui.size().rows - 2);
    if (key === "up" || key === "k") by(-1);
    else if (key === "down" || key === "j") by(1);
    else if (key === "pageup") by(-page);
    else if (key === "pagedown" || key === "space") by(page);
    else if (key === "home" || key === "g") by(-Infinity);
    else if (key === "end" || key === "G") by(Infinity);
    else if (key === "r") load();
  },
  onMouse({ kind }) {
    if (kind === "wheelup") by(-3);
    else if (kind === "wheeldown") by(3);
  },
});

render();
load();
setInterval(load, RELOAD_MS);
