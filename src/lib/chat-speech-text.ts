import { DEFAULT_LANGUAGE } from "@/lib/language";
import type { Heading, ListItem, Nodes, Paragraph, TableCell } from "mdast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** The longest text /api/speech synthesizes in one request. */
export const MAX_SENTENCE_LENGTH = 4096;

// The syntax Streamdown renders answers with, so the spoken text follows what
// the reader sees. Streamdown treats a single dollar sign as text, so dollar
// amounts are read and only double dollars are math.
const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath, { singleDollarTextMath: false });

const segmenters = new Map<string, Intl.Segmenter>();

/** Splits text into sentences by the rules of `language`. */
const segmenterFor = (language: string) => {
  let segmenter = segmenters.get(language);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(language, { granularity: "sentence" });
    segmenters.set(language, segmenter);
  }
  return segmenter;
};

/** Nodes that are not prose: read aloud they would be noise. */
const SKIPPED = new Set([
  "code",
  "definition",
  "footnoteDefinition",
  "footnoteReference",
  "html",
  "image",
  "imageReference",
  "inlineMath",
  "math",
]);

type Block = Heading | Paragraph | TableCell;

/** Nodes whose text is read as one block, split into sentences afterwards. */
const BLOCKS = new Set(["heading", "paragraph", "tableCell"]);

const PUNCTUATION_ONLY = /^[\s\p{P}]*$/u;

/**
 * Characters that can start markup which, once complete, reads differently
 * than its characters do now, such as a link, emphasis or an entity.
 */
const MARKUP = /[[\]*_~`$<&\\|]/;

const LETTER = /\p{L}/u;

const inlineText = (node: Nodes): string => {
  if (SKIPPED.has(node.type)) return "";
  if (node.type === "break") return " ";
  if ("value" in node) return node.value;
  if ("children" in node) {
    return (node.children as Nodes[]).map(inlineText).join("");
  }
  return "";
};

/**
 * Answers end with a list of the articles they draw on, whose items are only
 * a link to an article. Read aloud, such a list is a string of headlines.
 * `mayBecomeCitation` applies the same rule to an item still being written.
 */
const isCitation = (item: ListItem) => {
  const [only, ...rest] = item.children;
  if (rest.length > 0 || only?.type !== "paragraph") return false;

  return (
    only.children.some((child) => child.type === "link") &&
    only.children.every(
      (child) =>
        child.type === "link" ||
        (child.type === "text" && PUNCTUATION_ONLY.test(child.value)),
    )
  );
};

/** What reading passes through, in the order of the answer. */
type Part =
  | { kind: "block"; block: Block; item: ListItem | undefined }
  | { kind: "citation"; item: ListItem };

/** `item` is the list item the node is in, if any. */
const collectParts = (node: Nodes, parts: Part[], item?: ListItem) => {
  if (SKIPPED.has(node.type)) return;
  if (node.type === "listItem") {
    if (isCitation(node)) {
      parts.push({ kind: "citation", item: node });
      return;
    }
    item = node;
  }
  if (BLOCKS.has(node.type)) {
    parts.push({ kind: "block", block: node as Block, item });
    return;
  }
  if ("children" in node) {
    for (const child of node.children as Nodes[]) {
      collectParts(child, parts, item);
    }
  }
};

const partsOf = (markdown: string) => {
  const parts: Part[] = [];
  collectParts(parser.parse(markdown), parts);
  return parts;
};

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

/** Breaks text longer than the route accepts at the last space that fits. */
const capLength = (sentence: string): string[] => {
  const pieces: string[] = [];
  let rest = sentence;

  while (rest.length > MAX_SENTENCE_LENGTH) {
    const space = rest.lastIndexOf(" ", MAX_SENTENCE_LENGTH);
    const cut = space > 0 ? space : MAX_SENTENCE_LENGTH;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }

  if (rest) pieces.push(rest);
  return pieces;
};

const sentencesIn = (text: string, language: string) =>
  Array.from(segmenterFor(language).segment(normalize(text)), ({ segment }) =>
    segment.trim(),
  ).filter((sentence) => sentence !== "");

/**
 * The sentences to read aloud from a chat answer's Markdown.
 *
 * Each paragraph, heading, list item and table cell is split on its own, so a
 * heading or list item without a final period is still its own sentence.
 * Sentences end where they do in `language`, the answer's language.
 */
export const spokenSentences = (
  markdown: string,
  language = DEFAULT_LANGUAGE,
): string[] =>
  partsOf(markdown)
    .flatMap((part) =>
      part.kind === "block"
        ? sentencesIn(inlineText(part.block), language)
        : [],
    )
    .flatMap(capLength);

/**
 * Whether more text can no longer change the node: the line after its last
 * one is complete. Until then that line may still turn out to continue it,
 * such as `#5` after a paragraph, which reads as an empty heading while only
 * `#` has arrived.
 */
const isSettled = (markdown: string, node: Nodes) =>
  /^[^\n]*\n[^\n]*\n/.test(markdown.slice(node.position!.end.offset));

/**
 * Whether a definition further on could still turn bracketed text in the
 * node into a link or footnote reference, as `[^1]` turns into one once its
 * footnote is defined.
 */
const hasBrackets = (node: Nodes): boolean =>
  node.type === "text"
    ? node.value.includes("[")
    : "children" in node && (node.children as Nodes[]).some(hasBrackets);

/** An inline child of a block and the text of it that more text cannot change. */
interface StableChild {
  node: Nodes;
  text: string;
}

/**
 * The start of a block's inline content that more text cannot change. It ends
 * before the first markup character in its text, and before a last child
 * other than text, such as `_a_`, which is emphasis until a letter follows.
 * A link written as a bare URL or email address reads as its characters, so
 * it counts as text: it becomes a link while its letters are written.
 */
const stableChildren = (markdown: string, block: Block) => {
  const children: StableChild[] = [];

  // Some bare links are found after parsing and carry no position.
  const isBareLink = (node: Nodes) =>
    node.type === "link" &&
    (node.position === undefined ||
      markdown[node.position.start.offset!] !== "[");

  const stableText = (node: Nodes): { text: string; cut: boolean } => {
    if (node.type === "text") {
      const markup = node.value.search(MARKUP);
      return markup === -1
        ? { text: node.value, cut: false }
        : { text: node.value.slice(0, markup), cut: true };
    }
    if (node.type === "break") return { text: "\n", cut: false };
    if (SKIPPED.has(node.type) || !("children" in node)) {
      return { text: inlineText(node), cut: false };
    }
    let text = "";
    for (const child of node.children as Nodes[]) {
      const part = stableText(child);
      text += part.text;
      if (part.cut) return { text, cut: true };
    }
    return { text, cut: false };
  };

  const inline = block.children as Nodes[];
  for (const [index, child] of inline.entries()) {
    if (
      index === inline.length - 1 &&
      child.type !== "text" &&
      !isBareLink(child)
    ) {
      break;
    }
    const { text, cut } = stableText(child);
    children.push({ node: child, text });
    if (cut) break;
  }

  return { children, text: children.map((child) => child.text).join("") };
};

/**
 * Whether a list item whose only paragraph is still being written could yet
 * turn out to be a citation, because what has settled so far is only links
 * and punctuation. The settled counterpart of `isCitation`.
 */
const mayBecomeCitation = (
  item: ListItem | undefined,
  block: Block,
  children: StableChild[],
) =>
  item?.children.length === 1 &&
  item.children[0] === block &&
  children.every(
    ({ node, text }) => node.type === "link" || PUNCTUATION_ONLY.test(text),
  );

/**
 * Where the line starts that a table may yet take from the end of a paragraph
 * as its header: the last line, or the one before it while the last could
 * still become the delimiter row below a header, such as `-`. A header needs
 * no pipe, so any line can be one.
 */
const headerCandidateStart = (text: string) => {
  const last = text.lastIndexOf("\n");
  if (last === -1 || !/^[\s:-]*$/.test(text.slice(last + 1))) return last;
  return text.lastIndexOf("\n", last - 1);
};

/**
 * The sentences of a block whose end is still being written that are
 * complete: a letter follows them, so the next sentence has started. Only a
 * letter settles whether a sentence ends there: `etc. 5` is two sentences,
 * but `etc. 5 apples` is one.
 *
 * A sentence that runs into a line a table may yet take as its header is not:
 * the paragraph would end before that line.
 */
const startedSentences = (text: string, language: string) => {
  const normalized = normalize(text);
  const headerStart = headerCandidateStart(text);
  const beforeHeader =
    headerStart === -1 ? 0 : normalize(text.slice(0, headerStart)).length;

  const sentences: string[] = [];
  for (const { index, segment } of segmenterFor(language).segment(normalized)) {
    const end = index + segment.length;
    if (!LETTER.test(normalized.slice(end))) break;
    if (index < beforeHeader && end > beforeHeader + 1) break;
    if (segment.trim() !== "") sentences.push(segment.trim());
  }
  return sentences;
};

/**
 * The sentences of a chat answer that is still being written that are
 * complete, in the order `spokenSentences` gives them for the finished answer.
 * More text only ever adds to them.
 *
 * A sentence is complete when the next one has started, or when its block has
 * ended and no definition can change it. A list item that may yet be a
 * citation is held until it is settled, since citations are never read.
 */
export const completeSentences = (
  markdown: string,
  language = DEFAULT_LANGUAGE,
): string[] => {
  const sentences: string[] = [];

  for (const part of partsOf(markdown)) {
    if (part.kind === "citation") {
      if (isSettled(markdown, part.item)) continue;
      break;
    }

    const { block, item } = part;
    if (isSettled(markdown, block) && !hasBrackets(block)) {
      sentences.push(...sentencesIn(inlineText(block), language));
      continue;
    }

    const { children, text } = stableChildren(markdown, block);
    if (!mayBecomeCitation(item, block, children)) {
      sentences.push(...startedSentences(text, language));
    }
    break;
  }

  return sentences.flatMap(capLength);
};
