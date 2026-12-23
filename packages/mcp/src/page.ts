import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { InputError } from './common.ts';

/**
 * Requests a page for `read_page_policy`. An assistant can be led, by a text it reads, to ask for an address on a
 * private network: only public addresses are requested, and this machine's own when that is what was asked for.
 */

/** A page's response, as `read_page_policy` reads it. */
export interface Page {
  /** The address that answered, after redirects. */
  url: string;
  status: number;
  headers: [string, string][];
  /** The HTML, or nothing when the response is something else. */
  html: string;
}

export type PageReader = (url: string) => Promise<Page>;

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

/** Addresses that aren't on the public internet (IANA's special-purpose registries), or that reach many machines. */
const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  // Link-local, where clouds answer with a machine's credentials (169.254.169.254).
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) PRIVATE.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['3fff::', 20],
  ['5f00::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) PRIVATE.addSubnet(net, prefix, 'ipv6');

/** An IPv6 address as its eight groups. */
function groupsOf(ip: string): number[] {
  // The URL parser writes every form of an address the same way, an IPv4 ending included.
  const [head = '', tail] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split('::');
  const groups = (part: string) => (part === '' ? [] : part.split(':').map((g) => parseInt(g, 16)));
  if (tail === undefined) return groups(head);
  const [a, b] = [groups(head), groups(tail)];
  return [...a, ...Array<number>(8 - a.length - b.length).fill(0), ...b];
}

/** The IPv4 address an IPv6 one stands for: mapped (`::ffff:10.0.0.1`), translated (NAT64) or tunnelled (6to4). */
function embeddedIPv4(ip: string): string | undefined {
  const g = groupsOf(ip);
  const ipv4 = (high: number, low: number) => [high >> 8, high & 255, low >> 8, low & 255].join('.');
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return ipv4(g[6]!, g[7]!);
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return ipv4(g[6]!, g[7]!);
  if (g[0] === 0x2002) return ipv4(g[1]!, g[2]!);
  return undefined;
}

export type Reach = 'public' | 'loopback' | 'private';

/** Where an IP address leads. */
export function reachOf(address: string): Reach {
  const ip = address.replace(/%.*$/, '');
  const inner = isIP(ip) === 6 ? embeddedIPv4(ip) : undefined;
  if (inner) return reachOf(inner);
  const family = isIP(ip) === 6 ? 'ipv6' : 'ipv4';
  if (isIP(ip) === 0) return 'private';
  return LOOPBACK.check(ip, family) ? 'loopback' : PRIVATE.check(ip, family) ? 'private' : 'public';
}

const bare = (hostname: string) => hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();

/** This machine, by the names and addresses that always mean it. A public name that leads here isn't one. */
export function isLocalHost(hostname: string): boolean {
  const host = bare(hostname);
  return host === 'localhost' || host.endsWith('.localhost') || (isIP(host) !== 0 && reachOf(host) === 'loopback');
}

const refused = (host: string) =>
  new InputError(
    `${host} is on a private network, and this server only reads public pages and localhost. If the user wants it, they can start the server with --allow-private, or copy the page's headers (curl -sI) for check_policy.`,
  );

type Resolve = (host: string) => Promise<LookupAddress[]>;
const resolveAll: Resolve = (host) => new Promise((done, fail) => dnsLookup(host, { all: true }, (e, addresses) => (e ? fail(e) : done(addresses))));

/**
 * The addresses to connect to, all checked. Given to the request itself, so that what was checked is what is used: a
 * name that answers differently the second time changes nothing.
 */
export async function addressesFor(hostname: string, allowPrivate: boolean, resolve: Resolve = resolveAll): Promise<LookupAddress[]> {
  const host = bare(hostname);
  const local = isLocalHost(host);
  const found = isIP(host) !== 0 ? [{ address: host, family: isIP(host) }] : await resolve(local ? 'localhost' : host);
  if (!allowPrivate && found.some(({ address }) => reachOf(address) !== (local ? 'loopback' : 'public'))) throw refused(host);
  return found;
}

const TIMEOUT = 15_000;
const MAX_REDIRECTS = 5;
/** Enough for any page's <head>: a policy further down has no effect anyway. */
const MAX_HTML = 5 * 1024 * 1024;

function send(url: URL, addresses: LookupAddress[], agent: string, signal: AbortSignal): Promise<IncomingMessage> {
  const lookup: LookupFunction = (_host, options, callback) => {
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  };
  return new Promise((done, fail) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
      url,
      { agent: false, lookup, signal, headers: { 'user-agent': agent, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'accept-encoding': 'identity' } },
      done,
    );
    request.on('error', fail);
    request.end();
  });
}

async function readHtml(response: IncomingMessage, signal: AbortSignal): Promise<string> {
  if (!/html/i.test(response.headers['content-type'] ?? '')) return '';
  // Asked for as is, but some servers compress anyway.
  const decoders: Record<string, () => NodeJS.ReadWriteStream> = { gzip: createGunzip, 'x-gzip': createGunzip, deflate: createInflate, br: createBrotliDecompress };
  const decoder = decoders[(response.headers['content-encoding'] ?? '').trim().toLowerCase()]?.();
  let body: Readable = response;
  if (decoder) {
    response.on('error', (e) => decoder.emit('error', e));
    body = response.pipe(decoder) as unknown as Readable;
  }
  const text = new TextDecoder();
  let html = '';
  let size = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    signal.throwIfAborted();
    html += text.decode(chunk, { stream: true });
    size += chunk.byteLength;
    if (size >= MAX_HTML) break;
  }
  return html;
}

const REASONS: Record<string, string> = {
  ENOTFOUND: 'there is no such address (no DNS record)',
  EAI_AGAIN: 'its name could not be looked up: is this machine online?',
  ECONNREFUSED: 'the server refused the connection',
  ECONNRESET: 'the server closed the connection',
};

function failure(e: unknown): string {
  const { name, code, message } = e as { name?: string; code?: string; message?: string };
  if (name === 'TimeoutError' || name === 'AbortError') return 'no answer within 15 seconds';
  if (code && REASONS[code]) return REASONS[code];
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code ?? '')) return "its HTTPS certificate isn't valid";
  return message || code || String(e);
}

function pageUrl(typed: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(typed, base);
  } catch {
    throw new InputError(`"${typed}" isn't a page's address. Write it in full, like https://shop.example.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new InputError(`"${typed}" isn't a web page: only http and https addresses are read.`);
  if (url.username || url.password) throw new InputError('This address holds a user name or a password: give it without them.');
  return url;
}

export interface PageOptions {
  version: string;
  /** `--allow-private`: whoever starts the server lets it reach private networks too. The assistant can't. */
  allowPrivate?: boolean;
  resolve?: Resolve;
}

export function pageReader({ version, allowPrivate = false, resolve }: PageOptions): PageReader {
  // Who asks, for the sites' logs. Nothing about the user.
  const agent = `csp-explained-mcp/${version} (+https://csp-explained.com/mcp)`;
  return async (typed) => {
    let url = pageUrl(typed);
    // Only a page of this machine may lead to another one: a public page never does.
    let local = isLocalHost(url.hostname);
    const signal = AbortSignal.timeout(TIMEOUT);
    try {
      for (let hop = 0; ; hop++) {
        const response = await send(url, await addressesFor(url.hostname, allowPrivate, resolve), agent, signal);
        const status = response.statusCode ?? 0;
        const next = response.headers.location;
        if ([301, 302, 303, 307, 308].includes(status) && next) {
          response.destroy();
          if (hop === MAX_REDIRECTS) throw new InputError(`${typed} redirects more than ${MAX_REDIRECTS} times.`);
          url = pageUrl(next, url);
          const toLocal = isLocalHost(url.hostname);
          if (toLocal && !local && !allowPrivate) throw refused(bare(url.hostname));
          local &&= toLocal;
          continue;
        }
        const headers: [string, string][] = [];
        for (let i = 0; i < response.rawHeaders.length; i += 2) headers.push([response.rawHeaders[i]!, response.rawHeaders[i + 1]!]);
        const html = await readHtml(response, signal);
        response.destroy();
        return { url: url.href, status, headers, html };
      }
    } catch (e) {
      if (e instanceof InputError) throw e;
      throw new InputError(`Couldn't read ${url.href}: ${failure(e)}.`);
    }
  };
}
