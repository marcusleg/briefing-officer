import { BROWSER_USER_AGENT } from "@/lib/constants";
import logger from "@/lib/logger";
import {
  FetchRefusedError,
  guardedHttpAgent,
  guardedHttpsAgent,
} from "@/lib/network/fetchGuard";
import prisma from "@/lib/prismaClient";
import { Readability } from "@mozilla/readability";
import axios from "axios";
import { JSDOM } from "jsdom";
import type { Readable } from "node:stream";
import { extractText, getDocumentProxy, getMeta } from "unpdf";

// HTML parsing is synchronous and blocks the event loop for as long as it
// runs, so only pages that can be articles are parsed at all. The size limit
// bounds the cost of those: the largest real articles are around 2 MB and parse
// in about a second.
export const MAX_HTML_BYTES = 5 * 1024 * 1024;
// pdf.js slices its work into short tasks, so a PDF costs memory rather than
// event-loop time: a 100-page paper blocked for at most about 100 ms but
// peaked at about 200 MiB. Papers with figures often run past 5 MB.
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

const http = axios.create({
  timeout: 10000,
  responseType: "stream",
  httpAgent: guardedHttpAgent,
  httpsAgent: guardedHttpsAgent,
  // Through a proxy from HTTP_PROXY or HTTPS_PROXY, the guard would check the
  // proxy's address rather than the article's.
  proxy: false,
  headers: {
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate, br, zstd",
    DNT: "1",
    "Upgrade-Insecure-Requests": "1",
    Connection: "keep-alive",
  },
});

type ParsedArticle = {
  textContent: string | null | undefined;
  byline: string | null | undefined;
} | null;

// JSDOM does not run scripts or load subresources unless told to, and only
// Readability's plain text is kept, so the page needs no sanitizing first.
// Decoded as UTF-8 regardless of the declared charset, as before PDF support.
const parseHtml = (body: Uint8Array): ParsedArticle => {
  const document = new JSDOM(new TextDecoder().decode(body));
  return new Readability(document.window.document).parse();
};

// pdf.js otherwise logs recoverable problems in a document straight to the
// console, outside the app's logger.
const VERBOSITY_ERRORS = 0;

// A scanned PDF has no text layer and yields only the line breaks between its
// pages, which the trim turns into the empty content that fails the scrape.
const parsePdf = async (body: Uint8Array): Promise<ParsedArticle> => {
  const pdf = await getDocumentProxy(body, {
    verbosity: VERBOSITY_ERRORS,
  });
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    const { info } = await getMeta(pdf);
    const author = typeof info.Author === "string" ? info.Author.trim() : "";
    return { textContent: text.trim(), byline: author || null };
  } finally {
    await pdf.loadingTask.destroy();
  }
};

// Read as markup, a PDF or other binary builds an enormous, deeply nested DOM;
// one 4 MB PDF took over a minute and stalled the whole server. So each
// response goes to the parser for its media type, and any other type is
// refused before its body is read.
const parsers = new Map<
  string,
  {
    maxBytes: number;
    parse: (body: Uint8Array) => Promise<ParsedArticle> | ParsedArticle;
  }
>([
  ["text/html", { maxBytes: MAX_HTML_BYTES, parse: parseHtml }],
  ["application/xhtml+xml", { maxBytes: MAX_HTML_BYTES, parse: parseHtml }],
  ["application/pdf", { maxBytes: MAX_PDF_BYTES, parse: parsePdf }],
]);

// The limit is checked as the body streams in, so an oversized response is
// dropped once it passes the limit instead of being downloaded in full. The
// body is copied into memory of its own rather than joined with Buffer.concat,
// whose result can share Node's buffer pool: pdf.js may take ownership of the
// bytes it is given.
const readBody = async (stream: Readable, maxBytes: number) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error(`Response is larger than ${maxBytes} bytes`);
    }
    chunks.push(chunk);
  }

  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
};

// With a streamed response, axios rejects an error status without reading its
// body, which would hold the connection open until the request times out. It
// also wraps the guard's refusal, which is thrown as itself so that callers can
// tell it apart.
const get = async (url: string) => {
  try {
    return await http.get<Readable>(url);
  } catch (error) {
    if (axios.isAxiosError<Readable>(error)) {
      error.response?.data?.destroy();
      if (error.cause instanceof FetchRefusedError) {
        throw error.cause;
      }
    }
    throw error;
  }
};

const fetchAndParseArticle = async (articleLink: string) => {
  const response = await get(articleLink);
  const mediaType = String(response.headers["content-type"] ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  const parser = parsers.get(mediaType);
  if (!parser) {
    response.data.destroy();
    throw new Error(`Unsupported content type: ${mediaType || "none"}`);
  }

  return parser.parse(await readBody(response.data, parser.maxBytes));
};

/**
 * Fetches the article's Source, extracts its Article Text and byline, and
 * stores them. Scraping an article again replaces its text, and its byline when
 * the Source still has one. Throws, and stores nothing, when the Source can't be
 * fetched or yields no text: a FetchRefusedError when it leads into a denied
 * network.
 */
export const scrapeArticle = async (articleId: number, articleLink: string) => {
  const parsedArticle = await fetchAndParseArticle(articleLink);

  if (!parsedArticle) {
    throw new Error("Failed to parse article. Article is null.");
  }

  if (!parsedArticle.textContent) {
    throw new Error(`Failed to parse article content. Content is empty."`);
  }

  const articleData = {
    textContent: parsedArticle.textContent,
    author: parsedArticle.byline ?? "",
  };

  const scrape = prisma.articleScrape.upsert({
    where: { articleId: articleId },
    create: {
      article: {
        connect: { id: articleId },
      },
      ...articleData,
    },
    update: {
      ...articleData,
      // Overrides the "" above: a re-scrape that finds no byline should leave
      // whatever was stored, not blank it.
      author: parsedArticle.byline ?? undefined,
    },
  });

  logger.info(
    {
      article: { id: articleId, link: articleLink },
    },
    "Scraped article.",
  );

  return scrape;
};
