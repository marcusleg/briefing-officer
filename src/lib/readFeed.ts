import { ARTICLE_RETENTION_DAYS } from "@/lib/constants";
import logger from "@/lib/logger";
import { guardedFetch } from "@/lib/network/fetchGuard";
import { restoreWindows1252 } from "@/lib/xmlText";
import type { AnyNode } from "domhandler";
import { DomUtils, parseDocument, parseFeed } from "htmlparser2";

/** An article as its feed lists it. */
export type FeedItem = {
  title: string;
  link: string;
  description: string | null;
  publicationDate: Date;
  commentsLink: string | null;
  author: string | null;
  /**
   * Where this article was stored before htmlparser2 12, which reads an Atom
   * entry's link as its alternate link where earlier versions took the entry's
   * first <link> at any depth, whatever its rel. Null unless the two differ.
   *
   * An entry points another relation at an unrelated article often enough —
   * rel="related" and rel="via" are for exactly that — so this alone does not
   * identify the article: Ingest moves one only when its title matches too.
   */
  formerLink: string | null;
};

export type ReadFeed = {
  /** Null when the feed declares none. */
  title: string | null;
  items: FeedItem[];
};

// htmlparser2's feed parser exposes neither <comments> nor per-item authors,
// so the source is parsed a second time and read element by element.

// Item links are used as lookup keys against the parsed feed, which trims
// element text but reads link attributes raw. Both sides go through this so a
// link carrying stray whitespace still finds its match.
const collapseWhitespace = (value: string) => value.replace(/\s+/g, " ").trim();

// Metadata read from the second parse, and the lookup keys both sides are
// matched on, go through this: the parser leaves the punctuation publishers
// write as numeric references 128 to 159 as invisible control characters. The
// title and description are mapped where they are reported, while `link` and
// `formerLink` are reported as the feed writes them.
const feedText = (value: string) =>
  collapseWhitespace(restoreWindows1252(value));

// Reduces an element to the plain text it stands for. textContent() decodes
// entities but returns CDATA verbatim, and publishers use CDATA to embed
// markup — typically a link wrapped around the author's name — so a value that
// still looks like markup is parsed once more.
const elementText = (element: AnyNode): string => {
  const text = feedText(DomUtils.textContent(element));
  if (!text.includes("<")) return text;

  return feedText(DomUtils.textContent(parseDocument(text, { xmlMode: true })));
};

// Direct children only, which is how htmlparser2 reads the same elements. An
// <author> belonging to something nested inside the item is not its byline.
const childElements = (children: AnyNode[], tagName: string) =>
  DomUtils.getElementsByTagName(tagName, children, false);

const firstChildText = (children: AnyNode[], tagName: string) => {
  const [element] = childElements(children, tagName);
  return element ? elementText(element) || null : null;
};

// RFC 4287 also writes the alternate relation as this IANA URI.
const ATOM_ALTERNATE = "http://www.iana.org/assignments/relation/alternate";

// The rule htmlparser2 read an Atom entry by before 12: the first <link> at
// any depth, which reaches one nested in a <source>, and its href as written.
const formerAtomLink = (children: AnyNode[]) =>
  DomUtils.getElementsByTagName("link", children, true, 1)[0]?.attribs.href;

// The article an Atom entry points to: the first <link> whose rel is absent,
// "alternate" or the IANA URI spelling it, else the first <link>. An entry
// commonly lists another relation, such as its replies, ahead of the article.
const atomLink = (children: AnyNode[]) => {
  const links = childElements(children, "link");
  const alternate = links.find(
    ({ attribs: { rel } }) =>
      !rel || rel === "alternate" || rel === ATOM_ALTERNATE,
  );
  return (alternate ?? links[0])?.attribs.href;
};

const extractAuthor = (children: AnyNode[]) => {
  // dc:creator carries a display name, whereas RSS 2.0 specifies <author> as an
  // email address, so a creator is the better label whenever both are present.
  const creators = childElements(children, "dc:creator")
    .map(elementText)
    .filter((name) => name !== "");
  if (creators.length > 0) return creators.join(", ");

  const authors = childElements(children, "author")
    .map((element) => {
      // Atom wraps the display name in <name>. RSS publishers that follow the
      // email convention usually append the name: "jane@example.com (Jane Doe)".
      const name = firstChildText(element.children, "name");
      if (name) return name;

      const text = elementText(element);
      return text.match(/\(([^)]*)\)/)?.[1].trim() ?? text;
    })
    .filter((name) => name !== "");

  return authors.length > 0 ? authors.join(", ") : null;
};

const extractItemMetadata = (feedSource: string) => {
  const document = parseDocument(feedSource, { xmlMode: true });

  const items = DomUtils.getElementsByTagName(
    (name) => name === "item" || name === "entry",
    document,
    true,
  );

  // An Atom entry inherits the feed-level author when it declares none of its
  // own (RFC 4287 §4.2.1), which is how single-author blogs usually publish.
  // Read from the channel's own children, so an item's author is not mistaken
  // for the feed's.
  const [feedRoot] = DomUtils.getElementsByTagName(
    (name) => name === "channel" || name === "feed",
    document,
    true,
    1,
  );
  const feedAuthor = feedRoot ? extractAuthor(feedRoot.children) : null;

  const metadataByItemLink = new Map<
    string,
    Pick<FeedItem, "commentsLink" | "author" | "formerLink">
  >();
  for (const item of items) {
    // RSS puts the target in the <link>'s text, Atom in the href attribute of
    // a self-closing <link>. Pick the same href htmlparser2 does, or the key
    // never matches the item it belongs to.
    const text = firstChildText(item.children, "link");
    const link = text ?? atomLink(item.children);
    if (!link) continue;

    const former = text ?? formerAtomLink(item.children);
    const key = feedText(link);

    metadataByItemLink.set(key, {
      commentsLink: firstChildText(item.children, "comments"),
      author: extractAuthor(item.children) ?? feedAuthor,
      // Reported as the feed writes it, which is how it was stored, and
      // compared in the form the keys are matched on.
      formerLink: former && feedText(former) !== key ? former : null,
    });
  }

  return metadataByItemLink;
};

/**
 * Fetches the RSS or Atom feed at the link and parses it into its title and
 * items. Items without a title, link or date are left out, as are those older
 * than articles are kept. Resolves to null when the response isn't a feed;
 * throws FetchRefusedError when the link leads into a denied network.
 */
export const readFeed = async (link: string): Promise<ReadFeed | null> => {
  const feedSource = await guardedFetch(link).then((res) => res.text());
  const parsedFeed = parseFeed(feedSource);
  if (!parsedFeed) {
    return null;
  }

  const metadataByItemLink = extractItemMetadata(feedSource);

  const oldestKept = new Date();
  oldestKept.setDate(oldestKept.getDate() - ARTICLE_RETENTION_DAYS);

  const items: FeedItem[] = [];
  for (const item of parsedFeed.items) {
    if (!item.title || !item.link || !item.pubDate) {
      logger.error({ item }, "Invalid feed item.");
      continue;
    }
    // Written so that an unreadable date, which compares false, is left out.
    if (!(item.pubDate >= oldestKept)) {
      continue;
    }

    const metadata = metadataByItemLink.get(feedText(item.link));
    items.push({
      title: restoreWindows1252(item.title),
      link: item.link,
      description: item.description
        ? restoreWindows1252(item.description)
        : null,
      publicationDate: item.pubDate,
      commentsLink: metadata?.commentsLink ?? null,
      author: metadata?.author ?? null,
      formerLink: metadata?.formerLink ?? null,
    });
  }

  return {
    title: parsedFeed.title ? restoreWindows1252(parsedFeed.title) : null,
    items,
  };
};
