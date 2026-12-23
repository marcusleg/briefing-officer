import {
  checkUrl,
  FetchRefusedError,
  guardedFetch,
} from "@/lib/network/fetchGuard";
import { readFeed } from "@/lib/readFeed";
import { scrapeArticle } from "@/lib/scraper";
import dns, { type LookupAddress } from "node:dns";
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
  vi,
} from "vitest";

const articleHtml = `<!doctype html><html><head><title>Story</title></head>
<body><article><p>${"A sentence worth reading. ".repeat(40)}</p></article></body></html>`;
const feedXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title></channel></rss>`;

let server: Server;
let port: number;
const requested: string[] = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    requested.push(request.url ?? "");
    const redirect = request.url?.match(/^\/redirect\?to=(.*)$/);
    if (redirect) {
      response
        .writeHead(302, { Location: decodeURIComponent(redirect[1]) })
        .end();
      return;
    }
    if (request.url === "/feed.xml") {
      response.writeHead(200, { "Content-Type": "application/rss+xml" });
      response.end(feedXml);
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(articleHtml);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const original = process.env.FETCH_DENIED_NETWORKS;

beforeEach(() => {
  requested.length = 0;
  // The test server listens on 127.0.0.1, which the default denies, so the
  // tests deny 127.0.0.2 instead. Nothing listens there; a refusal is told
  // apart from a failed connection by its error.
  process.env.FETCH_DENIED_NETWORKS = "127.0.0.2/32, ::1";
});

afterEach(() => {
  vi.restoreAllMocks();
  if (original === undefined) {
    delete process.env.FETCH_DENIED_NETWORKS;
  } else {
    process.env.FETCH_DENIED_NETWORKS = original;
  }
});

const allowed = (path: string) => `http://127.0.0.1:${port}${path}`;
const redirectTo = (target: string) =>
  allowed(`/redirect?to=${encodeURIComponent(target)}`);

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  addresses: LookupAddress[],
) => void;

/** Answers lookups from a table, one answer per call to the same name. */
const fakeDns = (answers: Record<string, string[]>) => {
  const calls = new Map<string, number>();
  return vi.spyOn(dns, "lookup").mockImplementation(((
    hostname: string,
    _options: unknown,
    callback: LookupCallback,
  ) => {
    const call = calls.get(hostname) ?? 0;
    calls.set(hostname, call + 1);
    const list = answers[hostname];
    const address = list?.[Math.min(call, list.length - 1)];
    if (!address) {
      callback(
        Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), {
          code: "ENOTFOUND",
        }),
        [],
      );
      return;
    }
    callback(null, [
      { address, family: address.includes(":") ? 6 : 4 } as LookupAddress,
    ]);
  }) as unknown as typeof dns.lookup);
};

describe("guardedFetch", () => {
  it("fetches an allowed address", async () => {
    const response = await guardedFetch(allowed("/feed.xml"));
    expect(await response.text()).toBe(feedXml);
  });

  it("refuses a denied address without connecting", async () => {
    await expect(
      guardedFetch(`http://127.0.0.2:${port}/feed.xml`),
    ).rejects.toThrow(FetchRefusedError);
    expect(requested).toEqual([]);
  });

  it("refuses an IPv6 literal in a denied network", async () => {
    await expect(guardedFetch(`http://[::1]:${port}/`)).rejects.toThrow(
      "Refused to fetch from ::1: it is in the denied network ::1.",
    );
  });

  it("refuses with the default list of networks", async () => {
    delete process.env.FETCH_DENIED_NETWORKS;
    await expect(guardedFetch(allowed("/feed.xml"))).rejects.toThrow(
      "127.0.0.0/8",
    );
    expect(requested).toEqual([]);
  });

  it("fetches anything when FETCH_DENIED_NETWORKS is none", async () => {
    process.env.FETCH_DENIED_NETWORKS = "none";
    const response = await guardedFetch(allowed("/feed.xml"));
    expect(response.ok).toBe(true);
  });

  it("refuses a redirect hop to a denied address", async () => {
    await expect(
      guardedFetch(redirectTo(`http://127.0.0.2:${port}/feed.xml`)),
    ).rejects.toThrow(FetchRefusedError);
    expect(requested).toEqual([expect.stringMatching(/^\/redirect/)]);
  });

  it("refuses a redirect hop to a name that resolves to a denied address", async () => {
    fakeDns({ "internal.test": ["127.0.0.2"] });
    await expect(
      guardedFetch(redirectTo(`http://internal.test:${port}/feed.xml`)),
    ).rejects.toThrow(
      "Refused to fetch from internal.test: it resolves to 127.0.0.2, in the denied network 127.0.0.2/32.",
    );
    expect(requested).toHaveLength(1);
  });

  it("refuses a name when any of its addresses is denied", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(((
      _hostname: string,
      _options: unknown,
      callback: LookupCallback,
    ) =>
      callback(null, [
        { address: "127.0.0.1", family: 4 },
        { address: "::1", family: 6 },
      ])) as unknown as typeof dns.lookup);

    await expect(
      guardedFetch(`http://dual.test:${port}/feed.xml`),
    ).rejects.toThrow(FetchRefusedError);
    expect(requested).toEqual([]);
  });

  it("connects to the address it checked instead of resolving again", async () => {
    // A rebinding server answers with an allowed address first and a denied
    // one after. Only the first answer may be used, and it is.
    const lookup = fakeDns({ "rebind.test": ["127.0.0.1", "127.0.0.2"] });

    const response = await guardedFetch(`http://rebind.test:${port}/feed.xml`);

    expect(await response.text()).toBe(feedXml);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});

describe("Reading a feed", () => {
  it("fails with the reason for a denied feed link", async () => {
    await expect(readFeed(`http://127.0.0.2:${port}/feed.xml`)).rejects.toThrow(
      "denied network 127.0.0.2/32",
    );
  });

  it("fails at a redirect hop to a denied address", async () => {
    await expect(
      readFeed(redirectTo(`http://127.0.0.2:${port}/feed.xml`)),
    ).rejects.toThrow(FetchRefusedError);
  });
});

describe("Scraping", () => {
  it("fails with the reason for a denied article link", async () => {
    await expect(
      scrapeArticle(1, `http://127.0.0.2:${port}/article`),
    ).rejects.toThrow("denied network 127.0.0.2/32");
    expect(requested).toEqual([]);
  });

  it("fails at a redirect hop to a denied address", async () => {
    await expect(
      scrapeArticle(1, redirectTo(`http://127.0.0.2:${port}/article`)),
    ).rejects.toThrow(FetchRefusedError);
    expect(requested).toEqual([expect.stringMatching(/^\/redirect/)]);
  });

  it("fails at a redirect hop to a name that resolves to a denied address", async () => {
    fakeDns({ "internal.test": ["127.0.0.2"] });
    const error = await scrapeArticle(
      1,
      redirectTo(`http://internal.test:${port}/article`),
    ).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(FetchRefusedError);
    expect(error).toHaveProperty(
      "message",
      expect.stringContaining("it resolves to 127.0.0.2"),
    );
    expect(requested).toHaveLength(1);
  });

  it("ignores a proxy from the environment, whose address would be checked instead", async () => {
    // The test server would answer as the proxy.
    vi.stubEnv("HTTP_PROXY", allowed(""));
    vi.stubEnv("http_proxy", allowed(""));
    vi.stubEnv("NO_PROXY", "");
    vi.stubEnv("no_proxy", "");
    try {
      await expect(
        scrapeArticle(1, `http://127.0.0.2:${port}/article`),
      ).rejects.toThrow("denied network 127.0.0.2/32");
      expect(requested).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("connects to the address it checked instead of resolving again", async () => {
    const lookup = fakeDns({ "rebind.test": ["127.0.0.1", "127.0.0.2"] });
    await expect(
      scrapeArticle(1, `http://rebind.test:${port}/article`),
      // Past the fetch: the scrape fails only at saving, for want of an
      // article row.
    ).rejects.not.toThrow(FetchRefusedError);
    expect(requested).toEqual(["/article"]);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});

describe("checkUrl", () => {
  it("refuses a denied IP literal", async () => {
    expect(await checkUrl("http://127.0.0.2/feed")).toBeInstanceOf(
      FetchRefusedError,
    );
    expect(await checkUrl("http://[::ffff:127.0.0.2]/feed")).toBeInstanceOf(
      FetchRefusedError,
    );
  });

  it("refuses a name that resolves to a denied address", async () => {
    vi.spyOn(dns.promises, "lookup").mockResolvedValue([
      { address: "127.0.0.2", family: 4 },
    ] as never);
    expect(await checkUrl("https://internal.test/feed")).toBeInstanceOf(
      FetchRefusedError,
    );
  });

  it("lets a URL through when its name can't be resolved", async () => {
    vi.spyOn(dns.promises, "lookup").mockRejectedValue(
      new Error("getaddrinfo ENOTFOUND"),
    );
    expect(await checkUrl("https://gone.test/feed")).toBeNull();
  });

  it("allows a public address", async () => {
    expect(await checkUrl("https://1.1.1.1/feed")).toBeNull();
  });
});
