// Full-screen drawing and input for the foreman's terminal panes: the panel
// and the issue view. They run as programs in herdr-core terminals, so every
// herdr screen connected to the machine shows them.

import { execFile } from "node:child_process";

export const color = {
  bold: "1",
  dim: "2",
  red: "31",
  green: "32",
  yellow: "33",
  magenta: "35",
};

export function paint(text, ...codes) {
  const on = codes.filter(Boolean);
  return on.length ? `\x1b[${on.join(";")}m${text}\x1b[0m` : text;
}

const segmenter = new Intl.Segmenter();
const WIDE =
  /\p{Emoji_Presentation}|\p{Extended_Pictographic}️|[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{20000}-\u{3FFFD}]/u;
const ZERO = /^[\p{M}\p{Cc}\p{Cf}]+$/u;

function graphemeWidth(g) {
  if (WIDE.test(g)) return 2;
  return ZERO.test(g) ? 0 : 1;
}

// Columns plain text (no escape sequences) takes on screen.
export function width(text) {
  let w = 0;
  for (const { segment } of segmenter.segment(text))
    w += graphemeWidth(segment);
  return w;
}

// Plain text cut to at most `w` columns, ending in … when cut.
export function fit(text, w) {
  if (w <= 0) return "";
  if (width(text) <= w) return text;
  let out = "";
  let used = 0;
  for (const { segment } of segmenter.segment(text)) {
    const g = graphemeWidth(segment);
    if (used + g > w - 1) break;
    out += segment;
    used += g;
  }
  return out + "…";
}

// Plain text cut or padded to exactly `w` columns; `right` pads on the left.
export function pad(text, w, right = false) {
  const cut = fit(text, w);
  const fill = " ".repeat(Math.max(0, w - width(cut)));
  return right ? fill + cut : cut + fill;
}

// Runs a program and resolves with its exit code and output; never rejects.
export function run(cmd, args, { cwd, timeout = 30000, env } = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { cwd, timeout, env, maxBuffer: 32 << 20 },
      (err, stdout, stderr) => {
        resolve({
          code: err ? (typeof err.code === "number" ? err.code : 1) : 0,
          stdout: String(stdout ?? ""),
          stderr: String(stderr || (err && !stdout ? err.message : "")),
        });
      },
    );
  });
}

export function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const KEYS = {
  "\x1b[A": "up",
  "\x1bOA": "up",
  "\x1b[B": "down",
  "\x1bOB": "down",
  "\x1b[5~": "pageup",
  "\x1b[6~": "pagedown",
  "\x1b[H": "home",
  "\x1bOH": "home",
  "\x1b[1~": "home",
  "\x1b[F": "end",
  "\x1bOF": "end",
  "\x1b[4~": "end",
  "\r": "enter",
  "\n": "enter",
  " ": "space",
};
const MOUSE = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/;
const SEQUENCE = /^\x1b(\[[\d;]*[A-Za-z~]|O[A-Z])/;

// Takes over the terminal: alternate screen, no cursor, raw keys and mouse
// reports (clicks, wheel and pointer motion). Calls onKey(name) with a name
// from KEYS or the typed character, onMouse({kind, x, y}) with kind "click",
// "move", "wheelup" or "wheeldown" and zero-based cells, and onResize().
// Ctrl-C, SIGTERM and SIGHUP restore the terminal and exit.
export function screen({ onKey, onMouse, onResize }) {
  const out = process.stdout;
  const input = process.stdin;
  if (!out.isTTY || !input.isTTY) {
    console.error("needs a terminal");
    process.exit(2);
  }
  let last = "";
  const restore = () => {
    out.write("\x1b[?1003l\x1b[?1006l\x1b[?25h\x1b[?1049l");
    if (input.isTTY) input.setRawMode(false);
  };
  const quit = (code = 0) => {
    restore();
    process.exit(code);
  };
  out.write("\x1b[?1049h\x1b[?25l\x1b[?1003h\x1b[?1006h\x1b[H\x1b[2J");
  input.setRawMode(true);
  input.setEncoding("utf8");
  input.resume();
  process.on("SIGTERM", () => quit(0));
  process.on("SIGHUP", () => quit(0));
  process.on("uncaughtException", (err) => {
    restore();
    console.error(err);
    process.exit(1);
  });
  out.on("resize", () => {
    last = "";
    onResize?.();
  });

  input.on("data", (data) => {
    let rest = data;
    while (rest.length) {
      if (rest[0] === "\x03") quit(0);
      const mouse = MOUSE.exec(rest);
      if (mouse) {
        rest = rest.slice(mouse[0].length);
        const b = Number(mouse[1]);
        const x = Number(mouse[2]) - 1;
        const y = Number(mouse[3]) - 1;
        if (b & 64) onMouse?.({ kind: b & 1 ? "wheeldown" : "wheelup", x, y });
        else if (b & 32) onMouse?.({ kind: "move", x, y });
        else if ((b & 3) === 0 && mouse[4] === "M")
          onMouse?.({ kind: "click", x, y });
        continue;
      }
      const seq = SEQUENCE.exec(rest);
      const key = seq ? seq[0] : rest[0] === "\x1b" ? "\x1b" : rest[0];
      rest = rest.slice(key.length);
      onKey?.(KEYS[key] ?? (key === "\x1b" ? "escape" : key));
    }
  });

  return {
    size: () => ({ cols: out.columns || 80, rows: out.rows || 24 }),
    // Draws one line per row from the top. Lines are already fitted to the
    // width; the frame is written only when it changed.
    draw(lines) {
      // Each row is cleared before it is drawn: clearing after a full-width
      // line would erase its last character.
      const frame =
        "\x1b[H" +
        lines.map((l) => `\x1b[2K${l}\x1b[0m`).join("\r\n") +
        "\x1b[J";
      if (frame === last) return;
      last = frame;
      out.write(frame);
    },
    quit,
  };
}

// A new split takes half the pane it splits. Gives this terminal's pane
// `share` of the room the two panes have, by widening the pane it was split
// from (`from`), the first time this machine's herdr window shows them:
// herdr resizes only panes on screen. The foreman.narrowed label keeps a
// restarted program from narrowing it again. Resolves true once done or when
// there is nothing to do.
export async function narrow(from, share) {
  const me = process.env.HC_TERMINAL_ID;
  if (!me || !from) return true;
  const term = parse((await run("hc", ["get", me, "--json"])).stdout);
  if (term?.labels?.["foreman.narrowed"]) return true;
  const status = parse((await run("herdr-app", ["status"])).stdout);
  if (!status?.font_size) return false;
  const cols = () => process.stdout.columns || 80;
  const target = Math.round(2 * cols() * share);
  // A cell is about 0.6 of the font size wide; each step measures it again.
  let cell = status.font_size * 0.6;
  for (let step = 0; step < 3 && cols() - target > 1; step++) {
    const before = cols();
    const px = Math.round((before - target) * cell);
    const r = await run("herdr-app", [
      "do",
      "pane.resize",
      JSON.stringify({ pane: from, direction: "right", px }),
    ]);
    const error =
      parse(r.stdout)?.error ?? (r.code !== 0 ? r.stderr || "failed" : null);
    // A pane that is gone can't be widened: there is nothing left to do.
    if (error && /^no pane/.test(error)) break;
    if (error) return false;
    await new Promise((done) => setTimeout(done, 500));
    if (cols() < before) cell = px / (before - cols());
  }
  await run("hc", ["label", me, "foreman.narrowed=1"]);
  return true;
}
