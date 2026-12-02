import {
  completeSentences,
  MAX_SENTENCE_LENGTH,
  spokenSentences,
} from "@/lib/chat-speech-text";
import { describe, expect, it } from "vitest";

describe("spokenSentences", () => {
  it("splits a paragraph into sentences", () => {
    expect(
      spokenSentences("Alphabet rose 4%. Analysts expected less."),
    ).toEqual(["Alphabet rose 4%.", "Analysts expected less."]);
  });

  it("keeps headings and list items without periods as their own sentences", () => {
    expect(
      spokenSentences("## Results\n\n- Revenue grew\n- Costs fell"),
    ).toEqual(["Results", "Revenue grew", "Costs fell"]);
  });

  it("reads links as their text, never their URL", () => {
    expect(
      spokenSentences(
        "[Alphabet beats estimates](/feed/1/article/2/text-summary) reported growth.",
      ),
    ).toEqual(["Alphabet beats estimates reported growth."]);
  });

  it("reads emphasis and inline code as plain text", () => {
    expect(spokenSentences("It is **very** _fast_ and uses `gpt`.")).toEqual([
      "It is very fast and uses gpt.",
    ]);
  });

  it("skips code blocks, images, HTML and math", () => {
    expect(
      spokenSentences(
        [
          "Before.",
          "```js\nconst x = 1;\n```",
          "See ![chart](https://evil.example/x.png) this.",
          "<div>hidden</div>",
          "The ratio $$x^2$$ grew.",
          "$$\nx = 1\n$$",
          "After.",
        ].join("\n\n"),
      ),
    ).toEqual(["Before.", "See this.", "The ratio grew.", "After."]);
  });

  it("reads dollar amounts", () => {
    expect(
      spokenSentences("Revenue rose from $5 billion to $7 billion last year."),
    ).toEqual(["Revenue rose from $5 billion to $7 billion last year."]);
  });

  it("reads blockquote paragraphs", () => {
    expect(spokenSentences("> Growth was strong.\n>\n> Costs fell.")).toEqual([
      "Growth was strong.",
      "Costs fell.",
    ]);
  });

  it("reads nested list items as their own sentences", () => {
    expect(spokenSentences("- Revenue\n  - Cloud grew\n  - Ads fell")).toEqual([
      "Revenue",
      "Cloud grew",
      "Ads fell",
    ]);
  });

  it("skips footnote references and definitions", () => {
    expect(
      spokenSentences("Growth was strong.[^1]\n\n[^1]: Source article."),
    ).toEqual(["Growth was strong."]);
  });

  it("skips list items that are only links", () => {
    expect(
      spokenSentences(
        [
          "Growth was strong.",
          "Sources:",
          "- [Alphabet beats estimates](/feed/1/article/2/text-summary)\n- [Cloud grows](/feed/1/article/3/text-summary).",
        ].join("\n\n"),
      ),
    ).toEqual(["Growth was strong.", "Sources:"]);
  });

  it("keeps list items that say more than a link", () => {
    expect(
      spokenSentences("- [Alphabet](/feed/1/article/2/text-summary) grew"),
    ).toEqual(["Alphabet grew"]);
  });

  it("reads table cells one by one", () => {
    expect(
      spokenSentences(
        "| Company | Change |\n| --- | --- |\n| Alphabet | +4% |",
      ),
    ).toEqual(["Company", "Change", "Alphabet", "+4%"]);
  });

  it("collapses whitespace inside a block", () => {
    expect(spokenSentences("One\nline   continues.")).toEqual([
      "One line continues.",
    ]);
  });

  it("splits a sentence over the limit at whitespace", () => {
    const sentence = "word ".repeat(1000).trim();

    const pieces = spokenSentences(sentence);

    expect(pieces.length).toBeGreaterThan(1);
    for (const piece of pieces) {
      expect(piece.length).toBeLessThanOrEqual(MAX_SENTENCE_LENGTH);
    }
    expect(pieces.join(" ")).toBe(sentence);
  });

  it("splits a sentence over the limit without whitespace at the limit", () => {
    expect(spokenSentences("a".repeat(5000))).toEqual([
      "a".repeat(MAX_SENTENCE_LENGTH),
      "a".repeat(5000 - MAX_SENTENCE_LENGTH),
    ]);
  });

  it("returns nothing when there is nothing to read", () => {
    expect(spokenSentences("")).toEqual([]);
    expect(spokenSentences("```\ncode\n```")).toEqual([]);
  });
});

/** Every prefix of the answer, the way it arrives a character at a time. */
const prefixes = (answer: string) =>
  Array.from({ length: answer.length + 1 }, (_, end) => answer.slice(0, end));

const STREAMED_ANSWERS = {
  "sentences, headings and lists":
    "Alphabet rose 4%. Analysts expected less. Dr. Smith said so, e.g. in the call.\n\n## Results\n\n- Revenue grew\n- Costs fell. Margins rose\n  - Nested. Deep\n\nIt was etc. 5 apples. Then U.S. Economy grew.",
  "markup and skipped parts":
    "Growth was **very strong**. It used `gpt` and _fast_ things. See ![chart](https://x.example/y.png) here. Then $$x^2$$ grew.\n\n```js\nconst a = 1. B = 2;\n```\n\nAfter the code. Done.",
  "a closing citation list":
    "Here is what I found. Several things happened.\n\nSources:\n\n- [Alphabet beats. Estimates](/feed/1/article/2/text-summary)\n- [U.S. Economy Grows](/feed/1/article/3/text-summary) · [Other](/feed/1/article/4/text-summary)\n- [Cloud grows](/feed/1/article/5/text-summary).",
  "a table after a paragraph":
    "Intro. Then more\n| Company | Note. Something |\n| --- | --- |\n| Alphabet | Up. A lot |\n| Meta | Down |\n\nAfter the table. Fine.",
  "lines that change the block before them":
    "Hello. World\n#5 is a number. Yes.\n\n# Heading. Two\nText follows. More\n---\n\nText &amp; more. AT&T rose. snake_case is fine. Ok.",
  "list items that start with a link":
    "1986. A year. Then\n\n- [Alphabet](/feed/1/article/2/text-summary) grew. Words\n- Item *one*. Two\n\n> Quote. Here\n> more.",
  "a table header after a paragraph line":
    "Here are the figures:\nU.S. Revenue | Growth\n|---|---|\n| 5 | 6 |\n\nThat is all. Done.",
  "a table header without pipes":
    "Intro. They grew:\nRevenue in U.S. Dollars\n---|\nUp. A lot\n\nIt ended etc. 5\nDollars more\n:-|\n| x |\n\nAnd a paragraph\nover lines. It ends\nhere. Done.",
  "bare links and email addresses":
    "Did it rise? https://example.com says so. Write to press@example.com today. See www.example.com. Shop at AT&amp;www.example.com today. Ok.",
  "a footnote defined later":
    "Revenue rose from $5 billion to $7 billion. Costs fell.[^1] Good.\n\n[^1]: Source article.\n\nLast line without newline",
};

describe("completeSentences", () => {
  it.each(Object.entries(STREAMED_ANSWERS))(
    "gives the finished answer's sentences in order while %s stream in",
    (_name, answer) => {
      const finished = spokenSentences(answer);
      let earlier: string[] = [];

      for (const prefix of prefixes(answer)) {
        const complete = completeSentences(prefix);
        expect(complete, JSON.stringify(prefix)).toEqual(
          finished.slice(0, complete.length),
        );
        expect(complete.slice(0, earlier.length)).toEqual(earlier);
        earlier = complete;
      }
    },
  );

  it("completes the last sentence of a paragraph that has ended", () => {
    expect(completeSentences("Let me look.\n\n")).toEqual(["Let me look."]);
  });

  it("completes a sentence once the next one has started", () => {
    expect(completeSentences("Alphabet rose. Analysts")).toEqual([
      "Alphabet rose.",
    ]);
    expect(completeSentences("Alphabet rose. ")).toEqual([]);
  });

  it("waits for a letter to settle where a sentence ends", () => {
    expect(completeSentences("It costs 3 etc. 5")).toEqual([]);
    expect(completeSentences("It costs 3 etc. 5 apples")).toEqual([]);
    expect(completeSentences("It ended. 5 Apples")).toEqual(["It ended."]);
  });

  it("completes a block once the line after it is complete", () => {
    expect(completeSentences("## Results\n")).toEqual([]);
    expect(completeSentences("## Results\n\n- Revenue grew\n- Costs")).toEqual([
      "Results",
    ]);
    expect(
      completeSentences("## Results\n\n- Revenue grew\n- Costs fell\n\n"),
    ).toEqual(["Results", "Revenue grew", "Costs fell"]);
  });

  it("reads past complete markup but not into markup still being written", () => {
    expect(completeSentences("It was **very** big. It [rose")).toEqual([
      "It was very big.",
    ]);
    expect(completeSentences("It was **very big. It rose")).toEqual([]);
  });

  it("never reads a citation, even before it is complete", () => {
    const answer =
      "Growth was strong.\n\n- [Alphabet. Beats estimates](/feed/1/article/2/text-summary)\n- [U.S. Economy Grows](/feed/1/article/3/text-summary)";

    for (const prefix of prefixes(answer)) {
      expect(["Growth was strong."]).toEqual(
        expect.arrayContaining(completeSentences(prefix)),
      );
    }
    expect(completeSentences(answer)).toEqual(["Growth was strong."]);
  });

  it("returns nothing for an answer that has not started", () => {
    expect(completeSentences("")).toEqual([]);
  });
});
