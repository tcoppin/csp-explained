import { invalidIdnLabel } from './idn.ts';
import { directiveInfo, isNoncePlaceholder, KEYWORDS } from './directives.ts';
import { attributes, COMMENT, decodeEntities, metaTags } from './html.ts';
import type {
  Directive,
  HostParts,
  ParseIssue,
  ParseResult,
  Policy,
  PolicyOrigin,
  SourceExpression,
  Span,
} from './model.ts';

interface RawPolicy {
  origin: PolicyOrigin;
  reportOnly: boolean;
  text: string;
}

const HEADER_LINE = /^\s*(content-security-policy(?:-report-only)?)\s*:\s*(.*)$/i;
// Console messages for a blocked resource (Chrome, Firefox, Safari). They name one rule, not the policy.
const VIOLATION =
  /violates\s+the\s+following\s+(?:report-only\s+)?(?:content\s+security\s+policy\s+)?directive|directive\s+of\s+the\s+content\s+security\s+policy|content[- ]security[- ]policy:\s+the\s+page.s\s+settings\s+(?:blocked|observed)|requires\s+(?:'Trusted(?:HTML|Script|ScriptURL)'\s+assignment|a\s+Trusted(?:HTML|Script|ScriptURL)\s+value)/i;
// What the Find my CSP console snippet copies when the page has no policy.
const NO_POLICY = /^\s*No Content-Security-Policy found\b/i;
// HTTP response headers (`curl -I`, DevTools): a status line, or only `Name: value` lines.
const STATUS_LINE = /^\s*HTTP\/[\d.]+\s+\d{3}\b/i;
const HEADER = /^\s*([A-Za-z0-9!#$%&'*+.^_`|~-]+):\s/;
/** A header name alone on its line, its value on the next ones (some tools copy them so). */
const HEADER_NAME_LINE = /^\s*(content-security-policy(?:-report-only)?)\s*$/i;
/** `curl -v`: the response's lines start with "< ", the request's with "> ", curl's own with "* ". */
const CURL_VERBOSE = /^< HTTP\/[\d.]+ \d{3}\b/m;
/** A header set in nginx (`add_header`) or Apache (`Header set`, `add`…): its name, and its quoted value. */
const CONFIG_LINE = /^\s*(?:add_header|Header\s+(?:always\s+)?(?:set|add|append|merge|setifempty))\s+([A-Za-z0-9!#$%&*+.^_`|~-]+)\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/i;

/**
 * The input's lines as headers: from `curl -v`, the response's (its request and curl's own lines blank), and a header
 * set in a line of nginx or Apache configuration as `Name: value`. `config` says whether there was such a line.
 */
function headerLines(input: string): { lines: string[]; config: boolean } {
  let lines = input.split(/\r?\n/);
  if (CURL_VERBOSE.test(input)) lines = lines.map((l) => (/^<( |$)/.test(l) ? l.slice(2) : /^[>*{}]( |$)/.test(l) ? '' : l));
  let config = false;
  lines = lines.map((l) => {
    const m = CONFIG_LINE.exec(l);
    if (!m) return l;
    config = true;
    return `${m[1]}: ${m[2]!.slice(1, -1).replace(/\\(.)/g, '$1')}`;
  });
  return { lines, config };
}

const VIOLATED_DIRECTIVE = /directive:?\s*["“]([a-z-]+)|in\s+the\s+([a-z-]+)\s+directive|\(“?([a-z-]+)”?\)/i;

/**
 * Parses whatever the user pasted: a bare policy, one or more
 * `Content-Security-Policy[-Report-Only]: …` header lines (e.g. `curl -I` output),
 * or HTML containing `<meta http-equiv="Content-Security-Policy">` tags.
 */
export function parse(input: string): ParseResult {
  const issues: ParseIssue[] = [];
  const raws = extractPolicies(input);

  if (NO_POLICY.test(input)) {
    return { input, policies: [], issues: [{ code: 'empty-input', policyIndex: 0 }, { code: 'no-policy-found', policyIndex: 0 }] };
  }
  if (raws.every((r) => r.origin === 'raw') && VIOLATION.test(input)) {
    const m = VIOLATED_DIRECTIVE.exec(input);
    const directive = (m?.[1] ?? m?.[2] ?? m?.[3])?.toLowerCase();
    return { input, policies: [], issues: [{ code: 'empty-input', policyIndex: 0 }, { code: 'violation-message', policyIndex: 0, directive }] };
  }
  // Response headers without a CSP header: the page sends no policy. Their commas would otherwise cut them into
  // dozens of "policies".
  const asHeaders = headerLines(input);
  if (raws.every((r) => r.origin === 'raw') && (asHeaders.config || looksLikeHeaders(asHeaders.lines))) {
    return { input, policies: [], issues: [{ code: 'empty-input', policyIndex: 0 }, { code: 'no-policy-found', policyIndex: 0 }] };
  }
  // HTML without a CSP <meta> tag: no policy starts with "<".
  if (raws.every((r) => r.origin === 'raw') && /^\s*</.test(input)) {
    return { input, policies: [], issues: [{ code: 'empty-input', policyIndex: 0 }, { code: 'no-policy-found', policyIndex: 0 }, { code: 'html-without-policy', policyIndex: 0 }] };
  }
  const policies = raws.map((raw, i) => parsePolicy(raw, i, issues));

  if (policies.length === 0 || policies.every((p) => p.directives.length === 0)) {
    issues.unshift({ code: 'empty-input', policyIndex: 0 });
  }
  return { input, policies, issues };
}

function looksLikeHeaders(given: string[]): boolean {
  const lines = given.filter((l) => l.trim() !== '');
  if (lines.length === 0) return false;
  if (STATUS_LINE.test(lines[0]!)) return true;
  // `default-src: 'self'` is a policy with a typo, not a header.
  const names = lines.map((l) => HEADER.exec(l)?.[1]);
  return names.length >= 2 && names.every((n) => n !== undefined && !directiveInfo(n));
}

/**
 * Whether a line after a CSP header goes on with its policy, as documentation and wrapped copies write a long one:
 * not when it is blank (the end of the headers), another header, a status line, a tag or an error message.
 * `script-src: 'self'` is a directive written with a colon, not a header.
 */
function continues(line: string): boolean {
  if (line.trim() === '' || /^\s*</.test(line) || VIOLATION.test(line) || STATUS_LINE.test(line) || HEADER_LINE.test(line)) return false;
  const name = HEADER.exec(line)?.[1];
  return name === undefined || directiveInfo(name) !== undefined;
}

function extractPolicies(input: string): RawPolicy[] {
  const { lines } = headerLines(input);
  const headers: RawPolicy[] = [];
  for (let i = 0; i < lines.length; i++) {
    // Firefox console errors also start with "Content-Security-Policy:".
    const line = lines[i]!;
    const named = HEADER_NAME_LINE.exec(line);
    const m = /<meta\b/i.test(line) || VIOLATION.test(line) ? null : named ? [line, named[1]!, ''] : HEADER_LINE.exec(line);
    if (!m || (named && !(i + 1 < lines.length && continues(lines[i + 1]!)))) continue;
    const value = [m[2]!];
    while (i + 1 < lines.length && continues(lines[i + 1]!)) value.push(lines[++i]!);
    for (const text of splitHeaderValue(value.join('\n'))) {
      headers.push({ origin: 'header', reportOnly: m[1]!.toLowerCase().endsWith('report-only'), text });
    }
  }
  // Headers and <meta> tags can both be present (e.g. the find-my-csp snippet output).
  const found = [...headers, ...extractMetaPolicies(input)];
  if (found.length > 0) return found;

  return splitHeaderValue(input).map((text) => ({ origin: 'raw' as const, reportOnly: false, text }));
}

/** A header value can hold several policies separated by commas; every one is enforced. */
function splitHeaderValue(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function extractMetaPolicies(input: string): RawPolicy[] {
  const result: RawPolicy[] = [];
  // A tag in a comment isn't one.
  for (const { tag } of metaTags(input.replace(COMMENT, ' '))) {
    const attrs = attributes(tag);
    const equiv = attrs.get('http-equiv')?.trim().toLowerCase();
    if (equiv !== 'content-security-policy' && equiv !== 'content-security-policy-report-only') continue;
    const content = attrs.get('content');
    if (content === undefined) continue;
    result.push({
      origin: 'meta',
      reportOnly: equiv.endsWith('report-only'),
      text: decodeEntities(content).trim(),
    });
  }
  return result;
}

function parsePolicy(raw: RawPolicy, policyIndex: number, issues: ParseIssue[]): Policy {
  const directives: Directive[] = [];
  const seen = new Set<string>();

  if (raw.origin === 'meta' && raw.reportOnly) {
    issues.push({ code: 'report-only-in-meta', policyIndex });
  }

  let offset = 0;
  for (const chunk of raw.text.split(';')) {
    const chunkStart = offset;
    offset += chunk.length + 1;

    const leading = chunk.length - chunk.trimStart().length;
    const trimmed = chunk.trim();
    if (trimmed === '') continue;

    const start = chunkStart + leading;
    const tokens = tokenize(trimmed, start);
    const [nameToken, ...valueTokens] = tokens;
    if (!nameToken) continue;

    const name = nameToken.text.toLowerCase();
    const info = directiveInfo(name);
    const duplicate = seen.has(name);
    seen.add(name);

    const directive: Directive = {
      name,
      span: { start, end: start + trimmed.length },
      nameSpan: nameToken.span,
      values: valueTokens.map((t) => classify(t.text, t.span, info?.valueType ?? 'tokens')),
      known: info !== undefined,
      duplicate,
    };
    directives.push(directive);

    if (!info) {
      issues.push({ code: 'unknown-directive', policyIndex, directive: name, span: nameToken.span });
    } else {
      if (info.deprecated) issues.push({ code: 'deprecated-directive', policyIndex, directive: name, span: nameToken.span });
      if (info.ignoredInMeta && raw.origin === 'meta') {
        issues.push({ code: 'ignored-in-meta', policyIndex, directive: name, span: nameToken.span });
      }
    }
    if (duplicate) issues.push({ code: 'duplicate-directive', policyIndex, directive: name, span: directive.span });
    if (raw.reportOnly && raw.origin !== 'meta' && IGNORED_IN_REPORT_ONLY.has(name)) {
      issues.push({ code: 'ignored-in-report-only', policyIndex, directive: name, span: nameToken.span });
    }
    collectValueIssues(directive, policyIndex, issues, info?.valueType);
  }
  collectStrictDynamicIssues(directives, policyIndex, issues);

  return { origin: raw.origin, reportOnly: raw.reportOnly, text: raw.text, directives };
}

/** Browsers ignore these in a Report-Only policy: they change how the page behaves, which reporting can't do. */
const IGNORED_IN_REPORT_ONLY = new Set(['sandbox', 'upgrade-insecure-requests']);

/** Base64 length of each digest, without the trailing `=`. */
const HASH_LENGTH: Record<string, number> = { sha256: 43, sha384: 64, sha512: 86 };

/**
 * Whether a hash source (`'sha256-…'`, quoted) has a digest as long as its algorithm gives: a shorter or longer one
 * matches no code, so the browser blocks what it was meant to allow.
 */
export function hashFits(raw: string): boolean {
  const [algorithm, digest = ''] = raw.replace(/^'|'$/g, '').split(/-(.*)/s) as [string, string?];
  return digest.replace(/=+$/, '').length === HASH_LENGTH[algorithm.toLowerCase()];
}

/**
 * 'strict-dynamic' only trusts scripts loaded by a script that carries the nonce or a listed hash: without either in
 * the same directive, no script runs. default-src counts only where it decides for scripts (no script-src).
 */
function collectStrictDynamicIssues(directives: Directive[], policyIndex: number, issues: ParseIssue[]) {
  const first = (name: string) => directives.find((d) => d.name === name && !d.duplicate);
  const scriptDirectives = [first('script-src'), first('script-src-elem')];
  if (!first('script-src')) scriptDirectives.push(first('default-src'));
  for (const d of scriptDirectives) {
    if (!d || d.values.some((v) => v.kind === 'nonce' || v.kind === 'hash')) continue;
    const sd = d.values.find((v) => v.kind === 'keyword' && v.value === "'strict-dynamic'");
    if (sd) issues.push({ code: 'strict-dynamic-without-nonce', policyIndex, directive: d.name, value: sd.raw, span: sd.span });
  }
}

function collectValueIssues(d: Directive, policyIndex: number, issues: ParseIssue[], valueType?: string) {
  if (valueType === 'source-list' || valueType === 'ancestor-source-list') {
    if (d.values.length === 0) issues.push({ code: 'empty-directive', policyIndex, directive: d.name, span: d.span });
    if (d.values.length > 1 && d.values.some((v) => v.value === "'none'")) {
      issues.push({ code: 'none-with-other-sources', policyIndex, directive: d.name, span: d.span });
    }
  }
  for (const v of d.values) {
    if (v.kind === 'invalid') {
      issues.push({ code: 'invalid-source', policyIndex, directive: d.name, value: v.raw, span: v.span });
    } else if (v.kind === 'nonce' && isNoncePlaceholder(v.raw)) {
      issues.push({ code: 'placeholder-nonce', policyIndex, directive: d.name, value: v.raw, span: v.span });
    } else if (v.kind === 'hash') {
      if (!hashFits(v.raw)) {
        issues.push({ code: 'hash-length', policyIndex, directive: d.name, value: v.raw, span: v.span });
      }
    } else if (v.kind === 'host' && KEYWORDS.has(`'${v.value}'`)) {
      // `self` without quotes is parsed by browsers as a host named "self".
      issues.push({ code: 'missing-quotes', policyIndex, directive: d.name, value: v.raw, span: v.span });
    } else if (v.kind === 'host' && v.host && invalidIdnLabel(v.host.host)) {
      issues.push({ code: 'invalid-idn', policyIndex, directive: d.name, value: v.raw, span: v.span });
    } else if (withoutQuery(v) !== v.value) {
      issues.push({ code: 'ignored-query', policyIndex, directive: d.name, value: v.raw, span: v.span });
    }
  }
}

interface Token {
  text: string;
  span: Span;
}

function tokenize(s: string, base: number): Token[] {
  const tokens: Token[] = [];
  const re = /[^\t\n\f\r ]+/g;
  for (const m of s.matchAll(re)) {
    tokens.push({ text: m[0], span: { start: base + m.index, end: base + m.index + m[0].length } });
  }
  return tokens;
}

const NONCE = /^'nonce-[A-Za-z0-9+/\-_]+={0,2}'$/;
const HASH = /^'(sha256|sha384|sha512)-[A-Za-z0-9+/\-_]+={0,2}'$/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:$/i;
// host-part allows a trailing dot (a fully qualified name): `example.com.`.
// The grammar has no query or fragment, but after a path browsers ignore them and keep the rest of the address (tested
// in Chromium 159, Firefox 159 and WebKit 27.2). Without a path, only Firefox does: the address stays invalid.
const HOST_SOURCE =
  /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.?)(?::(\d+|\*))?(?:(\/[^?#]*)(?:[?#].*)?)?$/i;

export function classify(
  raw: string,
  span: Span,
  valueType: 'source-list' | 'ancestor-source-list' | 'tokens' | 'none' = 'source-list',
): SourceExpression {
  if (valueType === 'tokens' || valueType === 'none') {
    return { raw, kind: 'token', value: raw, span };
  }
  const lower = raw.toLowerCase();
  if (valueType === 'ancestor-source-list' && raw.startsWith("'") && lower !== "'self'" && lower !== "'none'") {
    return { raw, kind: 'invalid', value: raw, span };
  }
  if (KEYWORDS.has(lower)) return { raw, kind: 'keyword', value: lower, span };
  if (NONCE.test(raw)) return { raw, kind: 'nonce', value: raw, span };
  if (HASH.test(raw)) return { raw, kind: 'hash', value: raw, span };
  if (SCHEME.test(raw)) return { raw, kind: 'scheme', value: lower, span };

  const host = parseHostSource(raw);
  if (host) return { raw, kind: 'host', value: lower, span, host };
  return { raw, kind: 'invalid', value: raw, span };
}

/** A host address without the query or fragment browsers ignore after its path; any other value as it is. */
export function withoutQuery(v: Pick<SourceExpression, 'kind' | 'value'>): string {
  return v.kind === 'host' ? v.value.replace(/[?#].*$/, '') : v.value;
}

export function parseHostSource(raw: string): HostParts | undefined {
  const m = HOST_SOURCE.exec(raw);
  if (!m) return undefined;
  const parts: HostParts = { host: m[2]!.toLowerCase() };
  if (m[1]) parts.scheme = m[1].toLowerCase();
  if (m[3]) parts.port = m[3];
  if (m[4]) parts.path = m[4];
  return parts;
}

/**
 * The issues about one directive (or one of its values): matched by position, not by name, so a directive
 * repeated later in the policy doesn't share the warnings meant for its copies.
 */
export function issuesAt(issues: ParseIssue[], policyIndex: number, directive: Directive, value?: SourceExpression): ParseIssue[] {
  return issues.filter((i) => {
    if (i.policyIndex !== policyIndex || !i.span) return false;
    if (value) return i.span.start === value.span.start && i.span.end === value.span.end;
    return i.value === undefined && i.span.start >= directive.span.start && i.span.end <= directive.span.end;
  });
}

/**
 * One issue per kind of mistake, for the list of things to check: a directive written three times, or the
 * same invalid value in two policies, is one thing to fix and reads as the same sentence.
 */
/**
 * How much an issue matters, as "Things to check" labels it: `note` for what is outdated but still right to keep
 * (report-uri: some browsers only report through it), `check` for everything else.
 */
export function issueLevel(i: Pick<ParseIssue, 'code' | 'directive'>): 'check' | 'note' {
  return i.code === 'deprecated-directive' && i.directive !== undefined && directiveInfo(i.directive)?.stillNeeded ? 'note' : 'check';
}

export function distinctIssues(issues: ParseIssue[]): ParseIssue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    const key = `${i.code}|${i.directive ?? ''}|${i.value ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Splits a policy string into directives without any of the extraction heuristics. */
export function parseSinglePolicy(text: string, origin: PolicyOrigin = 'raw', reportOnly = false): Policy {
  return parsePolicy({ origin, reportOnly, text }, 0, []);
}

/** A hash as the console gives it, with or without its quotes: its source expression, or why no code would match it. */
export function readHash(typed: string): { source: string } | { problem: 'hash' | 'length' } {
  const source = `'${typed.trim().replace(/^'(.*)'$/, '$1')}'`;
  if (classify(source, { start: 0, end: source.length }).kind !== 'hash') return { problem: 'hash' };
  return hashFits(source) ? { source } : { problem: 'length' };
}
