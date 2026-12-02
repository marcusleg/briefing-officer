import logger from "@/lib/logger";
import { isIPv4, isIPv6 } from "node:net";

/**
 * The networks a Reader-supplied URL may not reach, set by the Operator through
 * `FETCH_DENIED_NETWORKS`. See docs/adr/0001 for why this is a denylist of
 * networks rather than hostnames or an allowlist.
 *
 * The default is every address that isn't public unicast. The Helm chart
 * renders the same list into its NetworkPolicy (`_helpers.tpl`), so a change
 * here belongs there too.
 */
export const DEFAULT_DENIED_NETWORKS = [
  // IPv4
  "0.0.0.0/8", // "this network"
  "10.0.0.0/8", // private
  "100.64.0.0/10", // carrier-grade NAT
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local, including cloud metadata endpoints
  "172.16.0.0/12", // private
  "192.0.0.0/24", // IETF protocol assignments
  "192.0.2.0/24", // documentation
  "192.88.99.0/24", // 6to4 relay anycast
  "192.168.0.0/16", // private
  "198.18.0.0/15", // benchmarking
  "198.51.100.0/24", // documentation
  "203.0.113.0/24", // documentation
  "224.0.0.0/4", // multicast
  "240.0.0.0/4", // reserved, including broadcast
  // IPv6
  "::/128", // unspecified
  "::1/128", // loopback
  "64:ff9b:1::/48", // local-use IPv4/IPv6 translation
  "100::/64", // discard-only
  "2001::/32", // Teredo, which embeds an IPv4 address
  "2001:db8::/32", // documentation
  "2002::/16", // 6to4, which embeds an IPv4 address
  "fc00::/7", // unique local
  "fe80::/10", // link-local
  "fec0::/10", // site-local
  "ff00::/8", // multicast
] as const;

type Family = 4 | 6;

const BITS: Record<Family, number> = { 4: 32, 6: 128 };

export type Network = {
  /** As the Operator wrote it, for log messages. */
  cidr: string;
  family: Family;
  /** The network's address with its host bits shifted out. */
  prefixBits: bigint;
  prefixLength: number;
};

export class InvalidDeniedNetworkError extends Error {
  constructor(entry: string, reason: string) {
    super(
      `FETCH_DENIED_NETWORKS: "${entry}" is not a valid network: ${reason}.`,
    );
    this.name = "InvalidDeniedNetworkError";
  }
}

const ipv4ToBigInt = (address: string) =>
  address
    .split(".")
    .reduce((value, octet) => (value << 8n) | BigInt(Number(octet)), 0n);

// Expects an address net.isIPv6 accepts, without a zone.
const ipv6ToBigInt = (address: string) => {
  let text = address;
  // An embedded IPv4 tail ("::ffff:1.2.3.4") stands for the last two groups.
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const ipv4 = ipv4ToBigInt(tail[1]);
    text =
      text.slice(0, -tail[1].length) +
      `${(ipv4 >> 16n).toString(16)}:${(ipv4 & 0xffffn).toString(16)}`;
  }

  const [head, rest] = text.split("::");
  const headGroups = head ? head.split(":") : [];
  const restGroups = rest ? rest.split(":") : [];
  const groups =
    rest === undefined
      ? headGroups
      : [
          ...headGroups,
          ...Array<string>(8 - headGroups.length - restGroups.length).fill("0"),
          ...restGroups,
        ];

  return groups.reduce(
    (value, group) => (value << 16n) | BigInt(parseInt(group, 16)),
    0n,
  );
};

const IPV4_MAPPED_PREFIX = 0xffffn << 32n;

/**
 * Parses an IP address, reading an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`)
 * as the IPv4 address it stands for: a connection to it reaches that IPv4
 * host. Returns null for anything that isn't an IP address.
 */
export const parseAddress = (
  address: string,
): { family: Family; value: bigint } | null => {
  if (isIPv4(address)) {
    return { family: 4, value: ipv4ToBigInt(address) };
  }

  const withoutZone = address.split("%")[0];
  if (!isIPv6(withoutZone)) {
    return null;
  }
  const value = ipv6ToBigInt(withoutZone);
  if (value >> 32n === IPV4_MAPPED_PREFIX >> 32n) {
    return { family: 4, value: value & 0xffffffffn };
  }
  return { family: 6, value };
};

const parseNetwork = (entry: string): Network => {
  const [address, prefix, ...extra] = entry.split("/");
  if (extra.length > 0) {
    throw new InvalidDeniedNetworkError(entry, "more than one '/'");
  }

  const family: Family | null = isIPv4(address)
    ? 4
    : isIPv6(address) && !address.includes("%")
      ? 6
      : null;
  if (family === null) {
    throw new InvalidDeniedNetworkError(entry, "not an IP address");
  }

  const bits = BITS[family];
  if (prefix !== undefined && !/^\d{1,3}$/.test(prefix)) {
    throw new InvalidDeniedNetworkError(
      entry,
      "the prefix length isn't a number",
    );
  }
  const prefixLength = prefix === undefined ? bits : Number(prefix);
  if (prefixLength > bits) {
    throw new InvalidDeniedNetworkError(
      entry,
      `the prefix length is larger than ${bits}`,
    );
  }

  const value = family === 4 ? ipv4ToBigInt(address) : ipv6ToBigInt(address);
  return {
    cidr: entry,
    family,
    prefixBits: value >> BigInt(bits - prefixLength),
    prefixLength,
  };
};

/**
 * Parses `FETCH_DENIED_NETWORKS`: comma-separated CIDRs or bare addresses,
 * replacing the default as a whole. Unset or empty means the default, so a
 * stray `FETCH_DENIED_NETWORKS=` keeps the guard on; `none` denies nothing.
 * Throws InvalidDeniedNetworkError naming the first entry that doesn't parse.
 */
export const parseDeniedNetworks = (value: string | undefined): Network[] => {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") {
    return DEFAULT_DENIED_NETWORKS.map(parseNetwork);
  }
  if (trimmed.toLowerCase() === "none") {
    return [];
  }
  return trimmed.split(",").map((entry) => parseNetwork(entry.trim()));
};

let cached: { value: string | undefined; networks: Network[] } | null = null;

/**
 * The networks from `FETCH_DENIED_NETWORKS`, parsed once per value of the
 * variable. Throws InvalidDeniedNetworkError like parseDeniedNetworks; the
 * server start checks the value first, so that doesn't happen mid-fetch.
 */
export const getDeniedNetworks = (): Network[] => {
  const value = process.env.FETCH_DENIED_NETWORKS;
  if (!cached || cached.value !== value) {
    cached = { value, networks: parseDeniedNetworks(value) };
  }
  return cached.networks;
};

/**
 * Stops the process when `FETCH_DENIED_NETWORKS` doesn't parse. Next.js only
 * logs an error thrown while the server starts and keeps serving, and every
 * page would then fail.
 */
export const exitOnInvalidDeniedNetworks = () => {
  try {
    getDeniedNetworks();
  } catch (error) {
    if (!(error instanceof InvalidDeniedNetworkError)) {
      throw error;
    }
    logger.fatal(error.message);
    process.exit(1);
  }
};

/**
 * The denied network an IP address falls in, or undefined when it may be
 * reached. Anything that isn't an IP address is not denied here; hostnames are
 * checked by the addresses they resolve to.
 */
export const findDeniedNetwork = (
  address: string,
  networks: Network[] = getDeniedNetworks(),
): Network | undefined => {
  const parsed = parseAddress(address);
  if (!parsed) {
    return undefined;
  }
  return networks.find(
    (network) =>
      network.family === parsed.family &&
      parsed.value >> BigInt(BITS[network.family] - network.prefixLength) ===
        network.prefixBits,
  );
};
