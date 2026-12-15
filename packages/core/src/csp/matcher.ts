import { EFFECTIVE_DIRECTIVE, type ResourceType } from './directives.ts';
import { requiresTrustedTypes, resolve } from './fallback.ts';
import type { Directive, HostParts, Policy, SourceExpression } from './model.ts';

/** Implements the matching algorithms of CSP Level 3 §6.7 for a single URL. */

const DEFAULT_PORTS: Record<string, string> = { http: '80', https: '443', ws: '80', wss: '443', ftp: '21' };
const NETWORK_SCHEMES = new Set(['http', 'https', 'ws', 'wss', 'ftp']);

interface ParsedUrl {
  scheme: string;
  host: string;
  port: string;
  path: string;
}

function parseUrl(url: string): ParsedUrl | undefined {
  try {
    const u = new URL(url);
    const scheme = u.protocol.slice(0, -1);
    return { scheme, host: u.hostname.toLowerCase(), port: u.port || DEFAULT_PORTS[scheme] || '', path: u.pathname };
  } catch {
    return undefined;
  }
}

/**
 * Scheme matching as Chromium and Firefox do it: http upgrades to https, ws to wss. CSP3's "scheme-part match" also
 * lets ws match http and https, and wss match https, as WebKit does; Chromium and Firefox block those (checked on
 * 2026-12-15), so a socket source never allows a page or a file here: what most visitors' browsers do, and the line
 * we write for it works in all three.
 */
function schemeMatches(expr: string, url: string): boolean {
  if (expr === url) return true;
  if (expr === 'http' && url === 'https') return true;
  if (expr === 'ws' && url === 'wss') return true;
  return false;
}

function hostMatches(pattern: string, host: string): boolean {
  if (pattern === '*') return true;
  if (pattern.startsWith('*.')) return host.endsWith(pattern.slice(1));
  return pattern === host;
}

function portMatches(exprPort: string | undefined, exprScheme: string | undefined, url: ParsedUrl): boolean {
  if (exprPort === '*') return true;
  const urlPort = url.port;
  if (exprPort === undefined) return urlPort === (DEFAULT_PORTS[url.scheme] ?? '');
  if (exprPort === urlPort) return true;
  // http://host:80 also allows the upgraded https://host:443.
  return exprPort === '80' && urlPort === '443' && (exprScheme === undefined || exprScheme === 'http') && url.scheme === 'https';
}

function pathMatches(exprPath: string | undefined, urlPath: string): boolean {
  if (!exprPath || exprPath === '/') return true;
  const decode = (p: string) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  };
  const e = decode(exprPath);
  const u = decode(urlPath);
  return e.endsWith('/') ? u.startsWith(e) : u === e;
}

function hostSourceMatches(h: HostParts, url: ParsedUrl, self: ParsedUrl): boolean {
  if (h.scheme) {
    if (!schemeMatches(h.scheme, url.scheme)) return false;
  } else if (h.host === '*') {
    // A lone `*` matches network schemes and the page's own scheme, never data:, blob:, …
    if (!NETWORK_SCHEMES.has(url.scheme) && url.scheme !== self.scheme) return false;
  } else if (!schemeMatches(self.scheme, url.scheme)) {
    return false;
  }
  return hostMatches(h.host, url.host) && portMatches(h.port, h.scheme, url) && pathMatches(h.path, url.path);
}

/**
 * CSP3 'self': the page's origin, or the same host on a secure scheme (or http/ws from an http page), with the same
 * port or the default port on both sides. https://site:443 doesn't match a page served from http://site:8080.
 */
function selfMatches(url: ParsedUrl, self: ParsedUrl): boolean {
  if (url.host !== self.host) return false;
  if (url.scheme === self.scheme && url.port === self.port) return true;
  const isDefault = (u: ParsedUrl) => u.port === DEFAULT_PORTS[u.scheme];
  const ports = url.port === self.port || (isDefault(url) && isDefault(self));
  const scheme = url.scheme === 'https' || url.scheme === 'wss' || (self.scheme === 'http' && (url.scheme === 'http' || url.scheme === 'ws'));
  return ports && scheme;
}

/** Does `url` match one source expression, for a page served from `selfOrigin`? */
export function expressionMatchesUrl(expr: SourceExpression, url: string, selfOrigin: string): boolean {
  const u = parseUrl(url);
  const s = parseUrl(selfOrigin);
  if (!u || !s) return false;
  switch (expr.kind) {
    case 'scheme':
      return schemeMatches(expr.value.slice(0, -1), u.scheme);
    case 'host':
      return expr.host ? hostSourceMatches(expr.host, u, s) : false;
    case 'keyword':
      return expr.value === "'self'" && selfMatches(u, s);
    default:
      return false;
  }
}

export type Verdict =
  /** The load or behaviour is allowed. */
  | 'allowed'
  /** Blocked by the policy. */
  | 'blocked'
  /**
   * Host allowlisting does not help: the policy relies on nonces/hashes
   * ('strict-dynamic', or inline code with a nonce present). The site must pass its nonce on.
   */
  | 'needs-nonce';

export interface MatchResult {
  verdict: Verdict;
  /** The directive that took the decision (undefined when nothing restricts the resource). */
  directive?: Directive;
  /** The effective directive the browser looked for first. */
  requested: string;
  /** Source expression that allowed it. */
  matchedBy?: SourceExpression;
  /** Sources present but ignored by the browser (e.g. hosts with 'strict-dynamic'). */
  ignored: SourceExpression[];
}

const has = (d: Directive, keyword: string) => d.values.some((v) => v.kind === 'keyword' && v.value === keyword);
const hasNonceOrHash = (d: Directive) => d.values.some((v) => v.kind === 'nonce' || v.kind === 'hash');

const SCRIPT_DIRECTIVES = new Set(['script-src', 'script-src-elem', 'script-src-attr', 'default-src']);
const STYLE_DIRECTIVES = new Set(['style-src', 'style-src-elem', 'style-src-attr', 'default-src']);

/** What in the governing directive changes how the browser reads the rest of it, for this type. */
function modifiers(governing: Directive, type: ResourceType) {
  const scriptLike = SCRIPT_DIRECTIVES.has(governing.name) && (type === 'script' || type === 'inline-script' || type === 'inline-handler' || type === 'eval' || type === 'worker');
  const styleLike = STYLE_DIRECTIVES.has(governing.name) && (type === 'style' || type === 'inline-style' || type === 'style-attr');
  return {
    strictDynamic: scriptLike && has(governing, "'strict-dynamic'"),
    nonceOrHash: (scriptLike || styleLike) && hasNonceOrHash(governing),
  };
}

/**
 * Sources the browser skips in the directive governing `type`: with 'strict-dynamic', hosts, schemes, 'self' and
 * 'unsafe-inline' (only nonced/hashed scripts and the scripts they load are allowed); with a nonce or a hash,
 * 'unsafe-inline'.
 */
export function ignoredSources(governing: Directive, type: ResourceType): SourceExpression[] {
  const { strictDynamic, nonceOrHash } = modifiers(governing, type);
  const isKeyword = (v: SourceExpression, k: string) => v.kind === 'keyword' && v.value === k;
  return governing.values.filter(
    (v) =>
      (strictDynamic && (v.kind === 'host' || v.kind === 'scheme' || isKeyword(v, "'self'"))) ||
      ((strictDynamic || nonceOrHash) && isKeyword(v, "'unsafe-inline'")),
  );
}

/**
 * Would a single policy let the page load `url` as `type`?
 * For inline/eval types the URL is ignored. `hash` names one inline block by its hash (`'sha256-…'`): it is allowed
 * when the directive lists that hash, and adding it is the fix otherwise. `wasm`: the code to compile is WebAssembly
 * only, which 'wasm-unsafe-eval' allows as well as 'unsafe-eval'.
 */
export function checkResource(
  policy: Policy,
  type: ResourceType,
  url: string | undefined,
  selfOrigin: string,
  hash?: string,
  wasm = false,
): MatchResult {
  const requested = EFFECTIVE_DIRECTIVE[type];
  const { governing } = resolve(policy, requested);
  if (!governing) return { verdict: 'allowed', requested, ignored: [] };

  const { strictDynamic, nonceOrHash } = modifiers(governing, type);

  const base = { requested, directive: governing };

  if (type === 'eval') {
    // 'trusted-types-eval' allows it too, but only where Trusted Types are enforced (CSP3 §4.4.1): the code then has
    // to come through a Trusted Types policy.
    const kw =
      governing.values.find((v) => v.kind === 'keyword' && (v.value === "'unsafe-eval'" || (wasm && v.value === "'wasm-unsafe-eval'"))) ??
      (requiresTrustedTypes(policy) ? governing.values.find((v) => v.kind === 'keyword' && v.value === "'trusted-types-eval'") : undefined);
    return kw ? { ...base, verdict: 'allowed', matchedBy: kw, ignored: [] } : { ...base, verdict: 'blocked', ignored: [] };
  }

  if (hash && (type === 'inline-script' || type === 'inline-style' || type === 'inline-handler' || type === 'style-attr')) {
    // Asked for by its hash: only the listed hash counts, even where 'unsafe-inline' would allow the code today.
    // An attribute's hash only counts next to 'unsafe-hashes' (CSP3 §6.7.3.3).
    const listed = governing.values.find((v) => v.kind === 'hash' && v.raw === hash);
    const attribute = type === 'inline-handler' || type === 'style-attr';
    const counts = listed && (!attribute || has(governing, "'unsafe-hashes'"));
    return counts ? { ...base, verdict: 'allowed', matchedBy: listed, ignored: [] } : { ...base, verdict: 'blocked', ignored: [] };
  }

  if (type === 'inline-script' || type === 'inline-handler' || type === 'inline-style' || type === 'style-attr') {
    const unsafeInline = governing.values.find((v) => v.kind === 'keyword' && v.value === "'unsafe-inline'");
    if (unsafeInline && !nonceOrHash && !strictDynamic) {
      return { ...base, verdict: 'allowed', matchedBy: unsafeInline, ignored: [] };
    }
    // 'unsafe-inline' is ignored when a nonce, a hash or 'strict-dynamic' is present.
    const ignored = unsafeInline ? [unsafeInline] : [];
    // Inline <script>/<style> blocks can carry the nonce; event handlers and style attributes cannot.
    if ((type === 'inline-script' || type === 'inline-style') && (nonceOrHash || strictDynamic)) {
      return { ...base, verdict: 'needs-nonce', ignored };
    }
    return { ...base, verdict: 'blocked', ignored };
  }

  if (!url) return { ...base, verdict: 'blocked', ignored: [] };

  if (strictDynamic) {
    const ignored = ignoredSources(governing, type);
    // 'strict-dynamic' allows every script-like request that the HTML parser didn't insert (CSP3 §6.7.1.1).
    // Workers are always created by a script (new Worker()), so they need no nonce of their own.
    if (type === 'worker') {
      const kw = governing.values.find((v) => v.kind === 'keyword' && v.value === "'strict-dynamic'");
      return { ...base, verdict: 'allowed', matchedBy: kw, ignored };
    }
    return { ...base, verdict: 'needs-nonce', ignored };
  }

  const matchedBy = governing.values.find((v) => expressionMatchesUrl(v, url, selfOrigin));
  if (matchedBy) return { ...base, verdict: 'allowed', matchedBy, ignored: [] };
  return { ...base, verdict: 'blocked', ignored: [] };
}

/**
 * Can this value let the page load `type` from an address? Nonces and hashes only reach script and style elements
 * (a worker carries neither); inline and eval keywords are shown only beside the scripts and styles they're written
 * for, and 'strict-dynamic' only for what scripts load.
 */
export function sourceApplies(v: SourceExpression, type: ResourceType): boolean {
  const element = type === 'script' || type === 'style';
  if (v.kind === 'nonce' || v.kind === 'hash') return element;
  if (v.kind !== 'keyword' || v.value === "'self'" || v.value === "'none'") return true;
  if (v.value === "'strict-dynamic'") return type === 'script' || type === 'worker';
  return element;
}
