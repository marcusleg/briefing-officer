import { findDeniedNetwork, parseAddress } from "@/lib/network/deniedNetworks";
import dns, { type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import type { Duplex } from "node:stream";
import { Agent, buildConnector, fetch as undiciFetch } from "undici";

/**
 * Keeps fetches of Reader-supplied URLs (feed links, OPML entries, article
 * links) out of the networks `FETCH_DENIED_NETWORKS` denies.
 *
 * The check sits where a connection is opened, so every redirect hop goes
 * through it as well. A hostname is resolved once by guardedLookup, refused
 * when any of its addresses is denied, and the connection goes to the address
 * that was checked; there is no second resolution that DNS rebinding could
 * answer differently. Node skips the lookup for an IP literal, so those are
 * checked by refusalForHost before connecting.
 *
 * URLs the Operator configures (AI, speech, sign-in) don't go through here.
 */

/** What a Reader sees when a link they entered is refused. */
export const FETCH_REFUSED_MESSAGE =
  "This server doesn't allow fetching from that address.";

export class FetchRefusedError extends Error {
  constructor(host: string, address: string, network: string) {
    super(
      host === address
        ? `Refused to fetch from ${address}: it is in the denied network ${network}.`
        : `Refused to fetch from ${host}: it resolves to ${address}, in the denied network ${network}.`,
    );
    this.name = "FetchRefusedError";
  }
}

const refusalForAddresses = (host: string, addresses: string[]) => {
  for (const address of addresses) {
    const network = findDeniedNetwork(address);
    if (network) {
      return new FetchRefusedError(host, address, network.cidr);
    }
  }
  return null;
};

/** The address a host is when it is an IP literal, or null for a hostname. */
const ipLiteral = (host: string) => {
  const unbracketed = host.replace(/^\[(.*)\]$/, "$1");
  return parseAddress(unbracketed) ? unbracketed : null;
};

/** The refusal for a denied IP literal; null for any other host. */
const refusalForHost = (host: string) => {
  const address = ipLiteral(host);
  return address ? refusalForAddresses(address, [address]) : null;
};

/**
 * A drop-in for dns.lookup as net.connect calls it. Every address is checked,
 * not only the one connected to first, since Node falls back to the others.
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, "", 0);
      return;
    }
    const refusal = refusalForAddresses(
      hostname,
      addresses.map(({ address }) => address),
    );
    if (refusal) {
      callback(refusal, "", 0);
      return;
    }
    if (options.all) {
      (callback as (error: null, addresses: LookupAddress[]) => void)(
        null,
        addresses,
      );
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  });
};

/**
 * Checks a URL without fetching it: its host, or every address the host
 * resolves to. Resolves to the refusal, or null when the URL may be fetched or
 * its host can't be resolved right now; a later fetch is checked again anyway.
 * Redirects aren't followed, so a fetch can still be refused at a later hop.
 */
export const checkUrl = async (url: string) => {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return null;
  }

  const address = ipLiteral(hostname);
  if (address) {
    return refusalForAddresses(address, [address]);
  }

  try {
    const addresses = await dns.promises.lookup(hostname, { all: true });
    return refusalForAddresses(
      hostname,
      addresses.map(({ address }) => address),
    );
  } catch {
    return null;
  }
};

type ConnectionCallback = (error: Error | null, stream: Duplex) => void;

// What both agents' createConnection do. An error passed to the callback is
// emitted by the request as its own.
const guardedConnection = <Options extends { host?: string | null }>(
  options: Options,
  callback: ConnectionCallback | undefined,
  createConnection: (
    options: Options & { lookup: LookupFunction },
    callback?: ConnectionCallback,
  ) => Duplex | null | undefined,
) => {
  const refusal = refusalForHost(options.host ?? "");
  if (refusal) {
    callback?.(refusal, undefined as unknown as Duplex);
    return undefined;
  }
  return createConnection({ ...options, lookup: guardedLookup }, callback);
};

class GuardedHttpAgent extends http.Agent {
  createConnection(
    options: http.ClientRequestArgs,
    callback?: ConnectionCallback,
  ) {
    return guardedConnection(options, callback, (options, callback) =>
      super.createConnection(options, callback),
    );
  }
}

class GuardedHttpsAgent extends https.Agent {
  createConnection(
    options: https.RequestOptions,
    callback?: ConnectionCallback,
  ) {
    return guardedConnection(options, callback, (options, callback) =>
      super.createConnection(options, callback),
    );
  }
}

/** Node agents for axios's `httpAgent` and `httpsAgent`. */
export const guardedHttpAgent = new GuardedHttpAgent({ keepAlive: true });
export const guardedHttpsAgent = new GuardedHttpsAgent({ keepAlive: true });

const connect = buildConnector({ lookup: guardedLookup });

const guardedDispatcher = new Agent({
  connect: (options, callback) => {
    const refusal = refusalForHost(options.hostname);
    if (refusal) {
      callback(refusal, null);
      return;
    }
    connect(options, callback);
  },
});

/**
 * fetch() for Reader-supplied URLs. A refusal is thrown as the
 * FetchRefusedError itself rather than fetch's generic "fetch failed", so
 * callers can tell it apart.
 */
export const guardedFetch = async (
  url: string,
  init: { signal?: AbortSignal; headers?: Record<string, string> } = {},
): Promise<Response> => {
  try {
    // Typed as the global Response, which undici's implements; the two
    // packages' declarations differ only in detail.
    return (await undiciFetch(url, {
      ...init,
      dispatcher: guardedDispatcher,
    })) as unknown as Response;
  } catch (error) {
    if (error instanceof Error && error.cause instanceof FetchRefusedError) {
      throw error.cause;
    }
    throw error;
  }
};
