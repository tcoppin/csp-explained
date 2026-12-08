/**
 * The site's reference of directives and keywords: which keyword gets which page, and what a search of the reference
 * finds. Island-safe: no YAML, zod or Node.
 */
import { sourceDocId } from './content.ts';
import type { SourceExpression } from './csp/model.ts';

/** Keywords proper, or the kinds of address a policy can list. */
export type KeywordGroup = 'keyword' | 'address';

export interface KeywordPage {
  /** Its entry in sources.yaml. */
  id: string;
  /** Its page: `/keywords/<slug>`. */
  slug: string;
  /** How it is written in a policy. */
  label: string;
  group: KeywordGroup;
}

const keyword = (label: string, id = label): KeywordPage => ({ id, slug: label.replace(/'/g, ''), label, group: 'keyword' });
const address = (id: string, slug: string, label: string): KeywordPage => ({ id, slug, label, group: 'address' });

/** One page per entry of sources.yaml, in the order the reference lists them. */
export const KEYWORD_PAGES: readonly KeywordPage[] = [
  keyword("'self'"),
  keyword("'none'"),
  keyword("'unsafe-inline'"),
  keyword("'unsafe-eval'"),
  { id: 'nonce', slug: 'nonce', label: "'nonce-…'", group: 'keyword' },
  { id: 'hash', slug: 'hash', label: "'sha256-…'", group: 'keyword' },
  keyword("'strict-dynamic'"),
  keyword("'unsafe-hashes'"),
  keyword("'wasm-unsafe-eval'"),
  keyword("'trusted-types-eval'"),
  keyword("'report-sample'"),
  { id: 'report-hash', slug: 'report-hash', label: "'report-sha256'", group: 'keyword' },
  keyword("'inline-speculation-rules'"),
  keyword("'unsafe-webtransport-hashes'"),
  keyword("'unsafe-allow-redirects'"),
  address('host', 'host', 'example.com'),
  address('wildcard-host', 'wildcard-host', '*.example.com'),
  address('wildcard', 'wildcard', '*'),
  address('scheme:https:', 'https', 'https:'),
  address('scheme:data:', 'data', 'data:'),
  address('scheme:blob:', 'blob', 'blob:'),
  address('scheme', 'scheme', 'wss:'),
];

/** The page explaining a sources.yaml entry (`sourceDocId`), if it has one. */
export const keywordPage = (id: string): KeywordPage | undefined => KEYWORD_PAGES.find((p) => p.id === id);

/** The page explaining a value of a policy: its keyword's, or its kind of address's (any other scheme: `scheme`). */
export function sourcePage(expr: SourceExpression): KeywordPage | undefined {
  const id = sourceDocId(expr);
  if (!id) return undefined;
  return keywordPage(id) ?? (expr.kind === 'scheme' ? keywordPage('scheme') : undefined);
}

/** Lowercase, without accents, quotes, hyphens or spaces: `'Unsafe-Eval'` and `unsafe eval` are the same. */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Below this length a word only finds names and titles: one or two letters are in almost every explanation. */
const MIN_TEXT_WORD = 3;

/** An entry of the reference (a directive, a keyword, a guide) as a search sees it. */
export interface ReferenceEntry {
  /** How it is written: `script-src`, `'unsafe-eval'`; and any other name it goes by (its page's slug). */
  names: readonly string[];
  title: string;
  /** Its explanations, or the words a guide is about. */
  text: readonly string[];
}

/**
 * How well an entry matches what was typed: 3 by its name, 2 by its title, 1 when every word typed is somewhere in
 * it, 0 not at all. Everything matches an empty query (3).
 */
export function matchReference(entry: ReferenceEntry, query: string): number {
  const q = fold(query);
  if (!q) return 3;
  if (entry.names.some((n) => fold(n).includes(q))) return 3;
  if (fold(entry.title).includes(q)) return 2;
  const words = query.split(/\s+/).map(fold).filter(Boolean);
  const all = fold([...entry.names, entry.title, ...entry.text].join(' '));
  const found = (w: string) => (w.length < MIN_TEXT_WORD ? entry.names.some((n) => fold(n).includes(w)) || fold(entry.title).includes(w) : all.includes(w));
  return words.every(found) ? 1 : 0;
}

/**
 * What a search of the reference shows: the entries named or titled like the query when there are any, otherwise
 * those that mention it. `'unsafe-eval'` finds its own page, not every explanation that mentions eval.
 */
export function searchReference<T extends ReferenceEntry>(entries: readonly T[], query: string): T[] {
  const ranked = entries.map((entry) => ({ entry, rank: matchReference(entry, query) }));
  const least = ranked.some((r) => r.rank >= 2) ? 2 : 1;
  return ranked.filter((r) => r.rank >= least).map((r) => r.entry);
}
