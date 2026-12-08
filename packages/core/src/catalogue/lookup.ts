import { CANONICAL_DIRECTIVE } from '../csp/directives.ts';
import { expressionMatchesUrl } from '../csp/matcher.ts';
import { parseHostSource } from '../csp/parser.ts';
import type { Vendor } from './types.ts';

/** Stands for the visitor's own site: catalogue sources are matched as if on a page served over https. */
const SELF = 'https://your-site.invalid';

/**
 * What was typed, read as an address to look up: `static.hotjar.com`, `https://region1.google-analytics.com/g/collect`,
 * or a value copied from a console message, quotes and final punctuation included. Undefined for anything else (a
 * tool's name), so the same field can search both.
 */
export function addressOf(query: string): URL | undefined {
  let q = query.trim().replace(/^['"‘“<(]+|['"’”>).,;:]+$/g, '');
  if (!q || /\s/.test(q) || !q.includes('.')) return undefined;
  if (q.startsWith('//')) q = `https:${q}`;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) q = `https://${q}`;
  try {
    const url = new URL(q);
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(url.hostname) ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * How a catalogue source relates to an address:
 * - `exact`: a policy with this source lets the browser load the address (the path is left out: people often type
 *   a host alone);
 * - `domain`: the source names another host under the typed one (`google.com` typed, `www.google.com` listed), or
 *   the same host on another scheme or port;
 * - undefined: unrelated, or not an address at all (`'self'`, `'unsafe-inline'`, `blob:`).
 */
export function sourceMatchesAddress(source: string, address: URL): 'exact' | 'domain' | undefined {
  const parts = parseHostSource(source);
  if (!parts || parts.host === '*' || !parts.host.includes('.')) return undefined;
  const host = { ...parts, path: undefined };
  const expression = { raw: source, kind: 'host' as const, value: source.toLowerCase(), span: { start: 0, end: 0 }, host };
  if (expressionMatchesUrl(expression, address.href, SELF)) return 'exact';
  const listed = parts.host.replace(/^\*\./, '').replace(/\.$/, '');
  const typed = address.hostname;
  return listed === typed || listed.endsWith(`.${typed}`) ? 'domain' : undefined;
}

/** An address a tool uses for one feature, and the directives it goes in. */
export interface AddressLine {
  /**
   * The addresses the line can be: one, or every value of a list it is written with (Google's country domains), each
   * with the list's value in place. The first one stands for them all until a search picks the one that matches.
   */
  sources: string[];
  /** The feature's label. */
  feature: string;
  directives: string[];
  /** An address the tool's documentation no longer lists (`former` in the catalogue). */
  former?: true;
}

/**
 * Every address a tool lists, once per feature, with the directives it goes in: what a search by address can find.
 * The addresses it no longer documents come last, marked, so that one copied from an old policy still finds the tool.
 * Keywords, schemes and hosts without a dot (`localhost`) aren't addresses to look up.
 */
export function addressLines(v: Vendor): AddressLine[] {
  const lines = new Map<string, AddressLine>();
  const lists = (v.fields ?? []).filter((field) => field.values);
  const features = [...v.features.map((f) => ({ f, former: false })), ...(v.former ?? []).map((f) => ({ f, former: true }))];
  for (const { f, former } of features) {
    for (const r of f.requirements) {
      const add = (name: string, sources: string[]) => {
        const key = `${f.id} ${name}`;
        const line = lines.get(key) ?? { sources, feature: f.label, directives: [], ...(former && { former: true as const }) };
        const directive = CANONICAL_DIRECTIVE[r.type];
        if (!line.directives.includes(directive)) line.directives.push(directive);
        lines.set(key, line);
      };
      const listed = new Set<string>();
      for (const template of r.templates ?? []) {
        const list = lists.find((field) => template.includes(`{${field.id}}`));
        if (!list) continue;
        // An address the tool also names on its own (google.com) keeps its own line.
        const sources = list.values!.map((value) => template.replace(`{${list.id}}`, value)).filter((s) => !r.templates!.includes(s));
        for (const s of sources) listed.add(s);
        add(template, sources);
      }
      for (const source of r.sources) {
        if (!listed.has(source) && parseHostSource(source)?.host.includes('.')) add(source, [source]);
      }
    }
  }
  return [...lines.values()];
}

/**
 * A search by address over lines (each the `sources` of an `AddressLine`), tool by tool: in `sources`, for each line,
 * the address to show when it matches, else undefined. Lines that let the browser load the address win (`exact`):
 * when no line does, those naming a host under it are shown instead (`google.com` typed finds `www.google.com`).
 */
export function matchAddress(tools: string[][][], address: URL): { exact: boolean; sources: (string | undefined)[][] } {
  const best = (sources: string[]) => {
    for (const kind of ['exact', 'domain'] as const) {
      const source = sources.find((s) => sourceMatchesAddress(s, address) === kind);
      if (source) return { kind, source };
    }
    return undefined;
  };
  const found = tools.map((lines) => lines.map(best));
  const exact = found.some((lines) => lines.some((m) => m?.kind === 'exact'));
  return { exact, sources: found.map((lines) => lines.map((m) => (m?.kind === (exact ? 'exact' : 'domain') ? m.source : undefined))) };
}
