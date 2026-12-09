import { resolve } from 'node:path';
import { pageInput } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import type { Io } from './io.ts';

/** Where the text came from: SARIF needs a file to point at. */
export type Source = { kind: 'text' } | { kind: 'stdin' } | { kind: 'file'; path: string } | UrlSource;

/** A page's response: its policies are in the text, and what a browser ignores is counted here. */
export interface UrlSource {
  kind: 'url';
  /** As given. */
  url: string;
  /** The address that answered, after redirects. */
  final: string;
  status: number;
  /** CSP <meta> tags outside the <head>, which browsers ignore. */
  ignoredMeta: number;
}

export type Outcome<T> = { ok: T } | { error: string };

export interface Given {
  /** Typed on the command line. */
  text?: string;
  /** `--file`. */
  file?: string;
  /** `--url`: a page, whose headers and <meta> tags are read. */
  url?: string;
  /** A file to read when nothing else is given (the config file's `file`). */
  fallbackFile?: string;
  /** A page to read when nothing else is given (the config file's `url`). */
  fallbackUrl?: string;
}

/** What to say when the text is given twice, or not at all: each command names what it reads. */
export interface Missing {
  twice: string;
  none: string;
}

/** A file's text, or why it couldn't be read. */
export function readFile(path: string, io: Io, t: Translate): Outcome<{ text: string; source: Source }> {
  try {
    return { ok: { text: io.readFile(resolve(io.cwd, path)), source: { kind: 'file', path } } };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { error: t(code === 'ENOENT' ? 'cli.errors.noFile' : 'cli.errors.file', { path, detail: e instanceof Error ? e.message : String(e) }) };
  }
}

/**
 * The text a command reads: given on the command line, in a file, piped in, or the fallback file, in that order.
 * Empty piped input counts as none: CI runners give commands an empty input that isn't a terminal.
 */
export async function readInput(given: Given, io: Io, t: Translate, missing: Missing): Promise<Outcome<{ text: string; source: Source }>> {
  if ([given.text, given.file, given.url].filter((g) => g !== undefined).length > 1) return { error: missing.twice };
  if (given.text !== undefined) return { ok: { text: given.text, source: { kind: 'text' } } };
  if (given.file !== undefined) return readFile(given.file, io, t);
  if (given.url !== undefined) return readUrl(given.url, io, t);
  const piped = await io.stdin();
  if (piped !== undefined && piped.trim() !== '') return { ok: { text: piped, source: { kind: 'stdin' } } };
  if (given.fallbackFile !== undefined) return readFile(given.fallbackFile, io, t);
  if (given.fallbackUrl !== undefined) return readUrl(given.fallbackUrl, io, t);
  return { error: missing.none };
}

/**
 * Why a request got no answer, from what `fetch` throws: its cause says more than "fetch failed". The usual reasons
 * in words (`cli.url.reasons.*`), the others as Node gives them.
 */
function failure(e: unknown, t: Translate): string {
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return t('cli.url.reasons.timeout');
  const cause = (e as { cause?: { code?: string; message?: string } }).cause;
  const code = cause?.code ?? '';
  if (t.has(`cli.url.reasons.${code}`)) return t(`cli.url.reasons.${code}`);
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) return t('cli.url.reasons.certificate');
  return cause?.message ?? (e instanceof Error ? e.message : String(e));
}

/** A page's CSP headers and the <meta> tags of its HTML, as served: what its JavaScript adds later isn't there. */
export async function readUrl(url: string, io: Io, t: Translate): Promise<Outcome<{ text: string; source: UrlSource }>> {
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    // Said below.
  }
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) return { error: t('cli.errors.url', { url }) };
  try {
    const page = await io.fetchPage(parsed.href);
    const read = pageInput(page.headers, page.html);
    return { ok: { text: read.text, source: { kind: 'url', url, final: page.url, status: page.status, ignoredMeta: read.ignoredMeta } } };
  } catch (e) {
    return { error: t('cli.errors.fetch', { url, detail: failure(e, t) }) };
  }
}

/**
 * What to say beside the report about the page that was read, on stderr: a redirect, an error status (an error page
 * may send other headers than the page), <meta> tags browsers ignore.
 */
export function pageNotes(source: UrlSource, t: Translate): string[] {
  return [
    ...(source.final !== new URL(source.url).href ? [t('cli.url.redirected', { url: source.url, final: source.final })] : []),
    ...(source.status >= 400 ? [t('cli.url.status', { url: source.final, status: source.status })] : []),
    ...(source.ignoredMeta > 0 ? [t('cli.url.ignoredMeta', { count: source.ignoredMeta })] : []),
  ];
}

/** With no `--origin`, a page's policy is read for that page: `'self'` stands for its origin. */
export const pageOrigin = (source: Source, given: string | undefined) => (given === undefined && source.kind === 'url' ? new URL(source.final).origin : undefined);

/** An option that takes one of a few values: the value, its default, or what it can be. */
export const choice = <T extends string>(t: Translate, option: string, value: string | undefined, choices: readonly T[], fallback: T): Outcome<T> =>
  value === undefined || choices.includes(value as T)
    ? { ok: (value as T | undefined) ?? fallback }
    : { error: t('cli.errors.choice', { option, value, choices: choices.join(', ') }) };
