// The GitHub issue an agent works on, in a pane beside the agent: its title,
// state, labels, description and comments.
//
// props(): { repo: "<owner>/<name>", issue: <number>, terminal: "<agent's terminal address>" }
//
// The issue is fetched when the pane first shows, then once a minute while
// its tab is on screen, so labels and comments the agent adds show up.

import { TextView, h_flex, v_flex } from "gpui-base";
import { View, div } from "gpui-kit";
import {
  checking,
  exec,
  focused,
  panes,
  props,
  run,
  terminals,
  theme,
  window,
} from "herdr";

const POLL_MS = 60000;

function ago(iso) {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export default class IssuePane extends View {
  init(_props, cx) {
    this.issue = null;
    this.error = null;
    this.polledAt = 0;
    this.poll(cx);
    cx.timer.every(POLL_MS, (cx) => this.poll(cx));
  }

  // The tab this pane sits in: the agent's.
  tab() {
    const agent = props()?.terminal;
    return terminals().find((x) => x.address === agent)?.labels?.["herdr.tab"];
  }

  shown() {
    return Boolean(window()?.visible) && focused()?.tab === this.tab();
  }

  // A new split takes half the tab. The first time this pane is on screen, it
  // narrows itself to two fifths of the tab, leaving the agent the rest;
  // herdr resizes only panes on screen.
  size() {
    const tab = this.tab();
    const pane = panes().find(
      (x) => x.mod === "issue-pane" && x.tab === tab,
    )?.pane;
    if (!this.width || !pane || this.sized || focused()?.tab !== tab) return;
    this.sized = true;
    run("pane.resize", {
      pane,
      direction: "right",
      px: Math.round(this.width / 5),
    });
  }

  poll(cx) {
    const { repo, issue } = props() ?? {};
    if (checking() || !repo || !issue) return;
    if (this.issue && !this.shown()) return;
    if (Date.now() - this.polledAt < POLL_MS / 2) return;
    this.polledAt = Date.now();
    cx.spawn(async (cx) => {
      const r = await exec("gh", [
        "issue",
        "view",
        String(issue),
        "--repo",
        repo,
        "--json",
        "number,title,state,stateReason,labels,author,createdAt,body,comments,url",
      ]).catch((e) => ({ code: 1, stderr: String(e) }));
      const found = r.code === 0 && parse(r.stdout);
      if (found) {
        this.issue = found;
        this.error = null;
      } else {
        this.error = (r.stderr || r.stdout || "gh failed").trim();
      }
      cx.notify();
    });
  }

  // An author line, then the text as Markdown.
  post(t, id, author, at, body) {
    return v_flex()
      .gap(6)
      .child(
        h_flex()
          .gap(6)
          .text_size(11.5)
          .child(
            div()
              .font_medium()
              .child(author ?? "ghost"),
          )
          .child(div().text_color(t.dim).child(ago(at))),
      )
      .child(
        div()
          .text_size(13)
          .child(
            body?.trim()
              ? TextView.markdown(id, body).selectable(true)
              : div().text_color(t.dim).italic().child("No description."),
          ),
      );
  }

  render(cx) {
    this.size();
    if (this.shown() && Date.now() - this.polledAt > POLL_MS) this.poll(cx);
    const t = theme();
    const p = props() ?? {};
    const i = this.issue;

    const root = v_flex()
      .id("root")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .on_size_change((size) => {
        this.width = size.width;
        this.size();
      });

    if (!i) {
      return root.child(
        div()
          .p(16)
          .text_size(12)
          .text_color(this.error ? t.blocked : t.dim)
          .child(this.error ?? `Loading #${p.issue}…`),
      );
    }

    const open = i.state === "OPEN";
    const stateLabel = open
      ? "Open"
      : i.stateReason === "NOT_PLANNED"
        ? "Closed as not planned"
        : "Closed";
    const header = v_flex()
      .px(16)
      .pt(14)
      .pb(12)
      .gap(8)
      .border_b(1)
      .border_color(t.border)
      .child(div().text_size(15).font_semibold().child(i.title))
      .child(
        h_flex()
          .flex_wrap()
          .gap(6)
          .items_center()
          .text_size(11)
          .child(div().text_color(t.dim).child(`#${i.number}`))
          .child(
            div()
              .px(7)
              .py(1)
              .rounded(9)
              .bg(open ? t.done : t.dim)
              .text_color(t.background)
              .font_medium()
              .child(stateLabel),
          )
          .children(
            i.labels.map((l) =>
              div()
                .px(7)
                .py(1)
                .rounded(9)
                .border(1)
                .border_color(t.border)
                .text_color(t.muted)
                .child(l.name),
            ),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("open-github")
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.text_color(t.foreground))
              .on_click((_e, cx) => cx.open_url(i.url))
              .child("Open on GitHub ↗"),
          ),
      );

    const comments = i.comments.map((c, n) =>
      div()
        .pt(14)
        .border_t(1)
        .border_color(t.border)
        .child(this.post(t, `c-${n}`, c.author?.login, c.createdAt, c.body)),
    );

    return root.child(header).child(
      v_flex()
        .id("body")
        .flex_1()
        .min_h(0)
        .px(16)
        .py(14)
        .gap(14)
        .overflow_y_scrollbar()
        .child(this.post(t, "body", i.author?.login, i.createdAt, i.body))
        .children(comments),
    );
  }
}
