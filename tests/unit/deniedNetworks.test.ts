import {
  DEFAULT_DENIED_NETWORKS,
  findDeniedNetwork,
  getDeniedNetworks,
  InvalidDeniedNetworkError,
  parseDeniedNetworks,
} from "@/lib/network/deniedNetworks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const denied = (address: string, value?: string) =>
  findDeniedNetwork(address, parseDeniedNetworks(value))?.cidr;

describe("parseDeniedNetworks", () => {
  it("uses the default when unset, empty or blank", () => {
    const defaults = DEFAULT_DENIED_NETWORKS.map(String);
    for (const value of [undefined, "", "  "]) {
      expect(parseDeniedNetworks(value).map((n) => n.cidr)).toEqual(defaults);
    }
  });

  it("denies nothing for none", () => {
    expect(parseDeniedNetworks("none")).toEqual([]);
    expect(parseDeniedNetworks(" NONE ")).toEqual([]);
  });

  it("replaces the default instead of adding to it", () => {
    expect(denied("10.1.2.3", "10.0.0.0/8")).toBe("10.0.0.0/8");
    expect(denied("192.168.1.5", "10.0.0.0/8")).toBeUndefined();
    expect(denied("127.0.0.1", "10.0.0.0/8")).toBeUndefined();
  });

  it("ignores whitespace around entries", () => {
    expect(denied("10.1.2.3", " 192.168.0.0/16 ,  10.0.0.0/8 ")).toBe(
      "10.0.0.0/8",
    );
  });

  it("reads a bare address as a single host", () => {
    expect(denied("10.0.0.7", "10.0.0.7")).toBe("10.0.0.7");
    expect(denied("10.0.0.8", "10.0.0.7")).toBeUndefined();
    expect(denied("2001:db8::1", "2001:db8::1")).toBe("2001:db8::1");
    expect(denied("2001:db8::2", "2001:db8::1")).toBeUndefined();
  });

  it("matches a network written with host bits set", () => {
    expect(denied("10.200.0.1", "10.1.2.3/8")).toBe("10.1.2.3/8");
  });

  it.each([
    "10.0.0.0/33",
    "::/129",
    "10.0.0.0/",
    "10.0.0.0/8/8",
    "10.0.0.0/abc",
    "example.com",
    "10.0.0.256",
    "fe80::1%eth0",
    "",
  ])("rejects %j, naming it", (entry) => {
    const parse = () => parseDeniedNetworks(`192.168.0.0/16,${entry}`);
    expect(parse).toThrow(InvalidDeniedNetworkError);
    expect(parse).toThrow(`"${entry}"`);
  });
});

describe("findDeniedNetwork with the default", () => {
  it.each([
    ["127.0.0.1", "127.0.0.0/8"],
    ["10.20.30.40", "10.0.0.0/8"],
    ["172.31.255.255", "172.16.0.0/12"],
    ["192.168.1.5", "192.168.0.0/16"],
    ["169.254.169.254", "169.254.0.0/16"],
    ["100.64.0.1", "100.64.0.0/10"],
    ["0.0.0.0", "0.0.0.0/8"],
    ["224.0.0.1", "224.0.0.0/4"],
    ["255.255.255.255", "240.0.0.0/4"],
    ["::1", "::1/128"],
    ["::", "::/128"],
    ["fd12:3456::1", "fc00::/7"],
    ["fe80::1", "fe80::/10"],
    ["fe80::1%eth0", "fe80::/10"],
    ["ff02::1", "ff00::/8"],
  ])("denies %s in %s", (address, network) => {
    expect(denied(address)).toBe(network);
  });

  it.each([
    ["::ffff:127.0.0.1", "127.0.0.0/8"],
    ["::ffff:7f00:1", "127.0.0.0/8"],
    ["::ffff:a9fe:a9fe", "169.254.0.0/16"],
    ["0:0:0:0:0:ffff:10.0.0.1", "10.0.0.0/8"],
  ])("checks the IPv4-mapped address %s as IPv4", (address, network) => {
    expect(denied(address)).toBe(network);
  });

  it.each([
    "93.184.215.14",
    "1.1.1.1",
    "172.32.0.1",
    "2606:4700:4700::1111",
    "::ffff:1.1.1.1",
    "64:ff9b::1.1.1.1",
  ])("allows the public address %s", (address) => {
    expect(denied(address)).toBeUndefined();
  });

  it("doesn't match an IPv4 rule against an unmapped IPv6 address", () => {
    expect(denied("::7f00:1", "127.0.0.0/8")).toBeUndefined();
  });

  it("allows everything under none", () => {
    expect(denied("127.0.0.1", "none")).toBeUndefined();
    expect(denied("::1", "none")).toBeUndefined();
  });
});

describe("getDeniedNetworks", () => {
  const original = process.env.FETCH_DENIED_NETWORKS;
  afterEach(() => {
    if (original === undefined) {
      delete process.env.FETCH_DENIED_NETWORKS;
    } else {
      process.env.FETCH_DENIED_NETWORKS = original;
    }
  });

  it("follows FETCH_DENIED_NETWORKS", () => {
    delete process.env.FETCH_DENIED_NETWORKS;
    expect(getDeniedNetworks()).toHaveLength(DEFAULT_DENIED_NETWORKS.length);

    process.env.FETCH_DENIED_NETWORKS = "10.0.0.0/8";
    expect(getDeniedNetworks().map((n) => n.cidr)).toEqual(["10.0.0.0/8"]);
  });

  it("throws for an invalid entry", () => {
    process.env.FETCH_DENIED_NETWORKS = "10.0.0.0/33";
    expect(() => getDeniedNetworks()).toThrow(
      'FETCH_DENIED_NETWORKS: "10.0.0.0/33" is not a valid network',
    );
  });
});

describe("DEFAULT_DENIED_NETWORKS", () => {
  const root = join(__dirname, "../..");

  // The chart renders its NetworkPolicy from its own copy of the default.
  it("matches the Helm chart's default", () => {
    const helpers = readFileSync(
      join(root, "helm-chart/templates/_helpers.tpl"),
      "utf8",
    );
    const list = helpers.match(/toJson \(list([^)]*)\)/)?.[1] ?? "";
    expect([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([
      ...DEFAULT_DENIED_NETWORKS,
    ]);
  });

  it("is listed in the README for Operators to copy", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    expect(readme).toContain(DEFAULT_DENIED_NETWORKS.join(","));
  });
});
