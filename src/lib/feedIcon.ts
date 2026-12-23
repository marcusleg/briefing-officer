import { BROWSER_USER_AGENT } from "@/lib/constants";
import { guardedFetch } from "@/lib/network/fetchGuard";
import { isTag, type AnyNode, type Element } from "domhandler";
import { DomUtils, parseDocument } from "htmlparser2";

/**
 * Multi-resolution .ico files run past 100 KB (one real one is 142 KB), while
 * the sidebar draws icons at 16 px, so anything larger is not worth keeping.
 */
const MAX_ICON_BYTES = 256 * 1024;
// Only the start of the feed and of the site's page is read: a feed's channel
// link precedes its items, and icon links sit in the page's <head>.
const MAX_DOCUMENT_BYTES = 512 * 1024;
const TIMEOUT_MS = 10_000;

/** Image types an icon lookup accepts. */
const ICON_TYPES = new Set([
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/svg+xml",
  "image/vnd.microsoft.icon",
  "image/webp",
  "image/x-icon",
]);

type FoundIcon = { data: Uint8Array<ArrayBuffer>; type: string };

const fetchWithTimeout = (url: string) =>
  guardedFetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "User-Agent": BROWSER_USER_AGENT },
  });

const mediaType = (response: Response) =>
  (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();

/**
 * Reads the body until it ends or passes `maxBytes`, and returns at most
 * `maxBytes` of it along with whether that is the whole body.
 */
const readUpTo = async (response: Response, maxBytes: number) => {
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let complete = true;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        chunks.push(value);
        size += value.length;
        if (size > maxBytes) {
          complete = false;
          break;
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  const body = new Uint8Array(Math.min(size, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, body.length - offset);
    body.set(part, offset);
    offset += part.length;
  }
  return { body, complete };
};

/** The page's start as text, or null when it can't be fetched. */
const readPage = async (url: string) => {
  try {
    const response = await fetchWithTimeout(url);
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const { body } = await readUpTo(response, MAX_DOCUMENT_BYTES);
    return {
      url: response.url || url,
      type: mediaType(response),
      text: new TextDecoder().decode(body),
    };
  } catch {
    return null;
  }
};

const httpUrl = (href: string, base: string) => {
  try {
    const url = new URL(href, base);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
};

const isElementNamed = (node: AnyNode | null, name: string): node is Element =>
  node !== null && isTag(node) && node.name === name;

/**
 * The link to the website in an RSS channel's <link>, or in an Atom feed's
 * <link> whose rel is "alternate" or absent. An Atom feed's other links, such
 * as its rel="self", point elsewhere.
 */
const channelLink = (xml: string) => {
  const nodes = parseDocument(xml, { xmlMode: true }).children;
  const rss = DomUtils.findOne(
    (node) => node.name === "link" && isElementNamed(node.parent, "channel"),
    nodes,
  );
  if (rss) {
    return DomUtils.textContent(rss).trim() || null;
  }
  const atom = DomUtils.findOne(
    (node) =>
      node.name === "link" &&
      isElementNamed(node.parent, "feed") &&
      (node.attribs.rel ?? "alternate") === "alternate" &&
      Boolean(node.attribs.href),
    nodes,
  );
  return atom?.attribs.href ?? null;
};

/** The website a feed belongs to, or null when the feed names none. */
const siteOf = async (feedUrl: string) => {
  const feed = await readPage(feedUrl);
  const link = feed && channelLink(feed.text);
  const site = link && httpUrl(link, feed.url);
  return site && site !== feed.url && site !== feedUrl ? site : null;
};

/** Icons the page declares: `icon` links first, then `apple-touch-icon`. */
const declaredIcons = async (pageUrl: string) => {
  const page = await readPage(pageUrl);
  if (!page || !page.type.includes("html")) {
    return [];
  }

  const nodes = parseDocument(page.text).children;
  const baseHref = DomUtils.findOne(
    (node) => node.name === "base" && Boolean(node.attribs.href),
    nodes,
  )?.attribs.href;
  const base = (baseHref && httpUrl(baseHref, page.url)) || page.url;

  const relsOf = (element: Element) =>
    (element.attribs.rel ?? "").toLowerCase().split(/\s+/);
  const links = DomUtils.getElementsByTagName("link", nodes).filter(
    (link) => link.attribs.href,
  );
  const hrefs = [
    ...links.filter((link) => relsOf(link).includes("icon")),
    ...links.filter((link) => relsOf(link).includes("apple-touch-icon")),
  ].map((link) => httpUrl(link.attribs.href, base));

  return hrefs.filter((href): href is string => href !== null);
};

/** The image at the URL, or null when it isn't an acceptable icon. */
const fetchIcon = async (url: string): Promise<FoundIcon | null> => {
  try {
    const response = await fetchWithTimeout(url);
    const type = mediaType(response);
    if (!response.ok || !ICON_TYPES.has(type)) {
      await response.body?.cancel();
      return null;
    }
    const { body, complete } = await readUpTo(response, MAX_ICON_BYTES);
    return complete && body.length > 0 ? { data: body, type } : null;
  } catch {
    return null;
  }
};

/**
 * Finds the icon of the website a feed belongs to. The website is the feed's
 * channel link, or the feed URL's origin when the feed names none. The icons
 * that page declares are tried in order, then `/favicon.ico` at the site's and
 * then the feed's origin. Every request goes through the fetch guard. Resolves
 * to null when none of them is an image of an accepted type and size.
 */
export const findFeedIcon = async (feedUrl: string) => {
  const feedOrigin = new URL(feedUrl).origin;
  const site = (await siteOf(feedUrl)) ?? `${feedOrigin}/`;

  const candidates = [
    ...(await declaredIcons(site)),
    new URL("/favicon.ico", site).href,
    new URL("/favicon.ico", feedOrigin).href,
  ];

  for (const candidate of new Set(candidates)) {
    const icon = await fetchIcon(candidate);
    if (icon) {
      return icon;
    }
  }
  return null;
};
