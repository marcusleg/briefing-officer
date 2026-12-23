import { ARTICLE_RETENTION_DAYS } from "@/lib/constants";
import { readFeed } from "@/lib/readFeed";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let server: Server;
let link: string;
let body: string;

// The test server listens on loopback, which the default denies.
const deniedNetworks = process.env.FETCH_DENIED_NETWORKS;

beforeAll(async () => {
  process.env.FETCH_DENIED_NETWORKS = "none";
  server = createServer((_request, response) => response.end(body));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  link = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (deniedNetworks === undefined) {
    delete process.env.FETCH_DENIED_NETWORKS;
  } else {
    process.env.FETCH_DENIED_NETWORKS = deniedNetworks;
  }
});

const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  // Feed dates carry no milliseconds.
  date.setMilliseconds(0);
  return date;
};
const published = daysAgo(1);

/** An RSS item that is complete apart from what a test adds. */
const rssItem = (number: number, extra = "") => `
  <item>
    <title>Article ${number}</title>
    <link>https://example.com/${number}</link>
    <pubDate>${published.toUTCString()}</pubDate>
    ${extra}
  </item>`;

const rss = (...children: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Example News</title>
    <link>https://example.com</link>
    <description>News by example</description>
    ${children.join("\n")}
  </channel>
</rss>`;

const atomEntry = (extra = "") => `
  <entry>
    <title>Article 1</title>
    <link href="https://example.com/1"/>
    <id>https://example.com/1</id>
    <updated>${published.toISOString()}</updated>
    ${extra}
  </entry>`;

const atom = (...children: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example Blog</title>
  <link href="https://example.com"/>
  ${children.join("\n")}
</feed>`;

const read = (source: string) => {
  body = source;
  return readFeed(link);
};

const readItems = async (source: string) => {
  const feed = await read(source);
  expect(feed).not.toBeNull();
  return feed!.items;
};

describe("readFeed", () => {
  it("reads the title and items of an RSS feed", async () => {
    const feed = await read(
      rss(
        rssItem(
          1,
          `<description>What happened</description>
           <comments>https://example.com/1#comments</comments>
           <dc:creator>Jane Doe</dc:creator>`,
        ),
        rssItem(2),
      ),
    );

    expect(feed).toEqual({
      title: "Example News",
      items: [
        {
          title: "Article 1",
          link: "https://example.com/1",
          description: "What happened",
          publicationDate: published,
          commentsLink: "https://example.com/1#comments",
          author: "Jane Doe",
          formerLink: null,
        },
        {
          title: "Article 2",
          link: "https://example.com/2",
          description: null,
          publicationDate: published,
          commentsLink: null,
          author: null,
          formerLink: null,
        },
      ],
    });
  });

  it("reads the title and items of an Atom feed", async () => {
    const feed = await read(
      atom(atomEntry("<summary>What happened</summary>")),
    );

    expect(feed).toEqual({
      title: "Example Blog",
      items: [
        {
          title: "Article 1",
          link: "https://example.com/1",
          description: "What happened",
          publicationDate: published,
          commentsLink: null,
          author: null,
          formerLink: null,
        },
      ],
    });
  });

  it("reads a feed without a title or items", async () => {
    expect(await read(`<rss version="2.0"><channel/></rss>`)).toEqual({
      title: null,
      items: [],
    });
  });

  it("resolves to null when the response isn't a feed", async () => {
    expect(
      await read("<!doctype html><html><body>Hello</body></html>"),
    ).toBeNull();
  });

  it("leaves out items without a title, link or readable date", async () => {
    const date = `<pubDate>${published.toUTCString()}</pubDate>`;

    const items = await readItems(
      rss(
        `<item><link>https://example.com/untitled</link>${date}</item>`,
        `<item><title>Unlinked</title>${date}</item>`,
        `<item><title>Undated</title><link>https://example.com/undated</link></item>`,
        `<item><title>Misdated</title><link>https://example.com/misdated</link><pubDate>soon</pubDate></item>`,
        rssItem(1),
      ),
    );

    expect(items.map((item) => item.title)).toEqual(["Article 1"]);
  });

  it("leaves out items older than articles are kept", async () => {
    const dated = (title: string, date: Date) =>
      `<item><title>${title}</title><link>https://example.com/${title}</link>
       <pubDate>${date.toUTCString()}</pubDate></item>`;

    const items = await readItems(
      rss(
        dated("expired", daysAgo(ARTICLE_RETENTION_DAYS + 1)),
        dated("kept", daysAgo(ARTICLE_RETENTION_DAYS - 1)),
      ),
    );

    expect(items.map((item) => item.title)).toEqual(["kept"]);
  });

  it("gives each item its own comments link, past an item left out", async () => {
    const items = await readItems(
      rss(
        `<item>
          <title>Undated</title>
          <link>https://example.com/undated</link>
          <comments>https://example.com/undated#comments</comments>
        </item>`,
        rssItem(1),
        rssItem(2, "<comments>https://example.com/2#comments</comments>"),
      ),
    );

    expect(items.map((item) => item.commentsLink)).toEqual([
      null,
      "https://example.com/2#comments",
    ]);
  });

  it("reads the punctuation behind numeric references 128 to 159", async () => {
    const feed = await read(
      rss(
        `<item>
          <title>It&#146;s 5&#150;6 &#x93;degrees&#x94;</title>
          <link>https://example.com/1</link>
          <description>Caf&#233;s open &#150; briefly</description>
          <pubDate>${published.toUTCString()}</pubDate>
          <author>Jane Doe &#150; editor</author>
        </item>`,
      ),
    );

    const [item] = feed!.items;
    expect(item.title).toBe("It’s 5–6 “degrees”");
    expect(item.description).toBe("Cafés open – briefly");
    expect(item.author).toBe("Jane Doe – editor");
  });

  it("takes the alternate link of an Atom entry that lists another first", async () => {
    const [item] = await readItems(
      atom(
        atomEntry("<author><name>Jane Doe</name></author>").replace(
          '<link href="https://example.com/1"/>',
          '<link href="https://example.com/1/replies" rel="replies"/>\n    <link href="https://example.com/1"/>',
        ),
      ),
    );

    expect(item.link).toBe("https://example.com/1");
    expect(item.author).toBe("Jane Doe");
  });

  it("matches an Atom link carrying stray whitespace to its author", async () => {
    const [item] = await readItems(
      atom(
        atomEntry("<author><name>Jane Doe</name></author>").replace(
          'href="https://example.com/1"',
          'href=" https://example.com/1 "',
        ),
      ),
    );

    expect(item.author).toBe("Jane Doe");
  });
});

describe("readFeed authors", () => {
  it.each([
    [
      "reads <dc:creator>",
      "<dc:creator><![CDATA[Jane Doe]]></dc:creator>",
      "Jane Doe",
    ],
    [
      "prefers <dc:creator> over the email in <author>",
      "<author>jane@example.com</author><dc:creator>Jane Doe</dc:creator>",
      "Jane Doe",
    ],
    [
      "takes the name out of an <author> email address",
      "<author>jane@example.com (Jane Doe)</author>",
      "Jane Doe",
    ],
    [
      "joins several <dc:creator> elements",
      "<dc:creator>Jane Doe</dc:creator><dc:creator>John Roe</dc:creator>",
      "Jane Doe, John Roe",
    ],
    [
      "decodes entities",
      "<dc:creator>Jane &amp; John O&#39;Doe</dc:creator>",
      "Jane & John O'Doe",
    ],
    [
      "unwraps markup around the name",
      `<dc:creator><![CDATA[<a href="https://example.com/jane">Jane Doe</a>]]></dc:creator>`,
      "Jane Doe",
    ],
    [
      "ignores an <author> embedded in the article content",
      "<content:encoded><![CDATA[<p>Live.</p><author>Not An Author</author>]]></content:encoded>",
      null,
    ],
    [
      "ignores a <dc:creator> nested below the item",
      "<source><dc:creator>Syndication Partner</dc:creator></source>",
      null,
    ],
  ])("%s", async (_, elements, author) => {
    const [item] = await readItems(rss(rssItem(1, elements)));

    expect(item.author).toBe(author);
  });

  it("leaves no tag behind when the markup is nested", async () => {
    const [item] = await readItems(
      rss(rssItem(1, "<dc:creator><![CDATA[<<b>b>Jane Doe]]></dc:creator>")),
    );

    expect(item.author).not.toContain("<");
  });

  it("reads the author of an Atom entry over the feed's", async () => {
    const [item] = await readItems(
      atom(
        "<author><name>Feed Owner</name></author>",
        atomEntry(
          "<author><name>Jane Doe</name><email>jane@example.com</email></author>",
        ),
      ),
    );

    expect(item.author).toBe("Jane Doe");
  });

  it("falls back to the feed's author for an Atom entry without one", async () => {
    const [item] = await readItems(
      atom("<author><name>Jane Doe</name></author>", atomEntry()),
    );

    expect(item.author).toBe("Jane Doe");
  });

  it("takes neither the managing editor nor another item's author", async () => {
    const [item] = await readItems(
      rss(
        "<managingEditor>editor@example.com</managingEditor>",
        rssItem(1),
        rssItem(2, "<dc:creator>Jane Doe</dc:creator>"),
      ),
    );

    expect(item.author).toBeNull();
  });
});
