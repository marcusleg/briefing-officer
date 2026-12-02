import { fetchFeedIconJob } from "@/lib/jobs/handlers/fetchFeedIconJob";
import prisma from "@/lib/prismaClient";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { createFeed, createUser } from "../helpers/factories";

type Route = {
  status?: number;
  type?: string;
  body: string | Buffer;
  browsersOnly?: boolean;
  /** Sends the headers and part of the body, then drops the connection. */
  breaksOff?: boolean;
  /** Runs before the response is sent. */
  before?: () => Promise<unknown>;
};

const PNG = Buffer.from("\x89PNG\r\n\x1a\nfake-png", "binary");
const ICO = Buffer.from("\x00\x00\x01\x00fake-ico", "binary");

let routes: Record<string, Route>;
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const route = routes[request.url ?? ""];
    await route?.before?.();
    if (
      !route ||
      (route.browsersOnly && !request.headers["user-agent"]?.includes("Gecko"))
    ) {
      response.writeHead(route ? 403 : 404).end();
      return;
    }
    // The guard checks addresses when a connection opens, so a connection
    // kept alive from an earlier test would slip past a new denylist.
    response.setHeader("Connection", "close");
    response.writeHead(
      route.status ?? 200,
      route.type ? { "Content-Type": route.type } : {},
    );
    if (route.breaksOff) {
      response.write(route.body, () => response.destroy());
      return;
    }
    response.end(route.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const deniedNetworks = process.env.FETCH_DENIED_NETWORKS;
beforeEach(() => {
  process.env.FETCH_DENIED_NETWORKS = "none";
});
afterEach(() => {
  if (deniedNetworks === undefined) {
    delete process.env.FETCH_DENIED_NETWORKS;
  } else {
    process.env.FETCH_DENIED_NETWORKS = deniedNetworks;
  }
});

const rss = (siteLink: string) => `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Site</title><link>${siteLink}</link>
<description>d</description></channel></rss>`;

const page = (head: string) =>
  `<!doctype html><html><head><title>Site</title>${head}</head><body></body></html>`;

const storedIcon = async (feedId: number) => {
  const feed = await prisma.feed.findUniqueOrThrow({
    where: { id: feedId },
    select: { iconCheckedAt: true, icon: true },
  });
  return {
    iconCheckedAt: feed.iconCheckedAt,
    icon: feed.icon && Buffer.from(feed.icon.data),
    iconType: feed.icon?.type ?? null,
  };
};

let userId: string;

beforeEach(async () => {
  userId = (await createUser()).id;
});

describe("fetchFeedIconJob", () => {
  it("stores the icon the feed's website declares", async () => {
    routes = {
      "/feed.xml": {
        type: "application/rss+xml",
        body: rss(`${baseUrl}/blog/`),
      },
      "/blog/": {
        type: "text/html",
        body: page('<link rel="icon" href="/static/icon.png">'),
      },
      "/static/icon.png": { type: "image/png", body: PNG },
      "/favicon.ico": { type: "image/x-icon", body: ICO },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    const owner = await fetchFeedIconJob(feed.id);

    expect(owner).toBe(userId);
    const stored = await storedIcon(feed.id);
    expect(stored.icon).toEqual(PNG);
    expect(stored.iconType).toBe("image/png");
    expect(stored.iconCheckedAt).not.toBeNull();
  });

  it("falls back to /favicon.ico when the page declares no icon", async () => {
    routes = {
      "/feed.xml": { type: "application/rss+xml", body: rss(`${baseUrl}/`) },
      "/": { type: "text/html", body: page("") },
      "/favicon.ico": { type: "image/vnd.microsoft.icon", body: ICO },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    await fetchFeedIconJob(feed.id);

    const stored = await storedIcon(feed.id);
    expect(stored.icon).toEqual(ICO);
    expect(stored.iconType).toBe("image/vnd.microsoft.icon");
  });

  it("reads the site from an Atom feed's alternate link, not its self link", async () => {
    routes = {
      "/feed.atom": {
        type: "application/atom+xml",
        body: `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<title>Site</title><link href="${baseUrl}/feed.atom" rel="self"/>
<link href="${baseUrl}/blog/" rel="alternate"/></feed>`,
      },
      "/blog/": {
        type: "text/html",
        body: page('<link rel="icon" href="icon.png">'),
      },
      "/blog/icon.png": { type: "image/png", body: PNG },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.atom` });

    await fetchFeedIconJob(feed.id);

    expect((await storedIcon(feed.id)).icon).toEqual(PNG);
  });

  it("reads the icons the origin's page declares when the feed names only itself", async () => {
    routes = {
      "/feed.atom": {
        type: "application/atom+xml",
        body: `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<title>Site</title><link href="${baseUrl}/feed.atom" rel="self"/></feed>`,
      },
      "/": {
        type: "text/html",
        body: page('<link rel="icon" href="/static/icon.png">'),
      },
      "/static/icon.png": { type: "image/png", body: PNG },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.atom` });

    await fetchFeedIconJob(feed.id);

    expect((await storedIcon(feed.id)).icon).toEqual(PNG);
  });

  it("resolves declared icons against the page's base URL", async () => {
    routes = {
      "/feed.xml": { type: "application/rss+xml", body: rss(`${baseUrl}/`) },
      "/": {
        type: "text/html",
        body: page('<base href="/assets/"><link rel="icon" href="icon.png">'),
      },
      "/assets/icon.png": { type: "image/png", body: PNG },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    await fetchFeedIconJob(feed.id);

    expect((await storedIcon(feed.id)).icon).toEqual(PNG);
  });

  it("moves on to the next candidate when a download breaks off", async () => {
    routes = {
      "/feed.xml": { type: "application/rss+xml", body: rss(`${baseUrl}/`) },
      "/": {
        type: "text/html",
        body: page('<link rel="icon" href="/broken.png">'),
      },
      "/broken.png": {
        type: "image/png",
        body: Buffer.alloc(64 * 1024),
        breaksOff: true,
      },
      "/favicon.ico": { type: "image/x-icon", body: ICO },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    await fetchFeedIconJob(feed.id);

    expect((await storedIcon(feed.id)).icon).toEqual(ICO);
  });

  it("skips declared icons that are not images or are too large", async () => {
    routes = {
      "/feed.xml": { type: "application/rss+xml", body: rss(`${baseUrl}/`) },
      "/": {
        type: "text/html",
        body: page(
          '<link rel="icon" href="/page.html">' +
            '<link rel="shortcut icon" href="/huge.png">' +
            '<link rel="apple-touch-icon" href="/touch.png">',
        ),
      },
      "/page.html": { type: "text/html", body: "<p>not an image</p>" },
      "/huge.png": { type: "image/png", body: Buffer.alloc(300 * 1024) },
      "/touch.png": { type: "image/png", body: PNG },
      "/favicon.ico": { type: "image/x-icon", body: ICO },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    await fetchFeedIconJob(feed.id);

    expect((await storedIcon(feed.id)).icon).toEqual(PNG);
  });

  it("introduces itself as a browser to sites that refuse other clients", async () => {
    routes = {
      "/feed.xml": {
        type: "application/rss+xml",
        body: rss(`${baseUrl}/`),
        browsersOnly: true,
      },
      "/": { type: "text/html", body: page(""), browsersOnly: true },
      "/favicon.ico": { type: "image/x-icon", body: ICO, browsersOnly: true },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    await fetchFeedIconJob(feed.id);

    expect((await storedIcon(feed.id)).icon).toEqual(ICO);
  });

  it("stamps the check time, notifying no one, when the site has no icon", async () => {
    routes = {
      "/feed.xml": { type: "application/rss+xml", body: rss(`${baseUrl}/`) },
      "/": { type: "text/html", body: page("") },
    };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    const owner = await fetchFeedIconJob(feed.id);

    expect(owner).toBeNull();
    const stored = await storedIcon(feed.id);
    expect(stored.icon).toBeNull();
    expect(stored.iconCheckedAt).not.toBeNull();
  });

  it("keeps the earlier icon when the site cannot be reached", async () => {
    routes = {};
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });
    await prisma.feed.update({
      where: { id: feed.id },
      data: {
        iconCheckedAt: new Date(0),
        icon: { create: { data: PNG, type: "image/png" } },
      },
    });

    await fetchFeedIconJob(feed.id);

    const stored = await storedIcon(feed.id);
    expect(stored.icon).toEqual(PNG);
    expect(stored.iconCheckedAt!.getTime()).toBeGreaterThan(0);
  });

  it("leaves a feed whose link changed during the lookup for the next pass", async () => {
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });
    routes = {
      "/feed.xml": { type: "application/rss+xml", body: rss(`${baseUrl}/`) },
      "/": { type: "text/html", body: page("") },
      "/favicon.ico": {
        type: "image/x-icon",
        body: ICO,
        // The reader points the feed at another website meanwhile.
        before: () =>
          prisma.feed.update({
            where: { id: feed.id },
            data: { link: "https://example.org/other.xml" },
          }),
      },
    };

    const owner = await fetchFeedIconJob(feed.id);

    expect(owner).toBeNull();
    const stored = await storedIcon(feed.id);
    expect(stored.icon).toBeNull();
    expect(stored.iconCheckedAt).toBeNull();
  });

  it("refuses icons on denied networks", async () => {
    process.env.FETCH_DENIED_NETWORKS = "127.0.0.0/8";
    routes = { "/favicon.ico": { type: "image/x-icon", body: ICO } };
    const feed = await createFeed({ userId, link: `${baseUrl}/feed.xml` });

    await fetchFeedIconJob(feed.id);

    expect((await storedIcon(feed.id)).icon).toBeNull();
  });

  it("resolves to null when the feed no longer exists", async () => {
    expect(await fetchFeedIconJob(999_999)).toBeNull();
  });
});
