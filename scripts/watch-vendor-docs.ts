/**
 * Detects changes in vendors' official CSP documentation.
 *
 * For every source URL in the catalogue, keeps only the CSP-relevant tokens of the page
 * (directive names, keywords, hosts) and compares them with the snapshot in
 * catalogue/doc-snapshots.json. Cosmetic page changes are ignored; a new or removed domain is not.
 *
 *   npx tsx scripts/watch-vendor-docs.ts            # report changes (markdown on stdout)
 *   npx tsx scripts/watch-vendor-docs.ts --update   # also rewrite the snapshot file
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseVendor } from '@csp-explained/core/loader';
import type { Vendor } from '@csp-explained/core/catalogue';

const ROOT = join(import.meta.dirname, '..');
const VENDORS = join(ROOT, 'catalogue', 'vendors');
const SNAPSHOTS = join(ROOT, 'catalogue', 'doc-snapshots.json');

type Snapshots = Record<string, string[]>;

const DIRECTIVE = /\b[a-z]+-src(?:-elem|-attr)?\b|\b(?:frame-ancestors|form-action|base-uri|upgrade-insecure-requests)\b/g;
const KEYWORD = /'(?:self|none|unsafe-inline|unsafe-eval|strict-dynamic|unsafe-hashes|wasm-unsafe-eval)'/g;
/** A host, also when a list writes it with a dot first, as Google's country domains (`.google.fr`). */
const HOST = /(?:(?<![\w.*/-])|(?<=(?:^|\s)\.))(?:(?:https?|wss?):\/\/)?(?:\*\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi;
/** Domains reserved for documentation (RFC 2606): vendors use them as placeholders for your own site. */
const PLACEHOLDER = /(?:^|[/.])example(?:\.(?:com|net|org))?$/;

export function extractTokens(html: string): string[] {
  const text = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
  const tokens = new Set<string>();
  for (const re of [DIRECTIVE, KEYWORD, HOST]) for (const m of text.matchAll(re)) tokens.add(m[0].toLowerCase());
  return [...tokens].filter((t) => !PLACEHOLDER.test(t)).sort();
}

/**
 * Asks for English: without a language, some sites (Google's developer docs) serve a translation picked at random,
 * often older than the English page, which reads as hosts added and removed.
 */
const HEADERS = { 'user-agent': 'csp-explained-catalogue-watch (+https://github.com)', 'accept-language': 'en' };

export async function fetchTokens(url: string, get: typeof fetch = fetch): Promise<string[] | Error> {
  try {
    const res = await get(url, { headers: HEADERS, redirect: 'follow' });
    if (!res.ok) return new Error(`HTTP ${res.status}`);
    return extractTokens(await res.text());
  } catch (e) {
    return e instanceof Error ? e : new Error(String(e));
  }
}

/**
 * A page that had CSP content and now has none was most likely not served whole (an error or a bot check answered
 * with 200): reading it as every token removed would ask to review the tool for nothing.
 */
export const emptied = (before: string[] | undefined, tokens: string[] | Error): boolean =>
  !(tokens instanceof Error) && tokens.length === 0 && (before?.length ?? 0) > 0;

/** The pages to read for a tool: each source, or the address its `watch` gives for it (snapshots are kept by that one). */
export const watchedPages = (vendor: Pick<Vendor, 'sources' | 'watch'>) =>
  vendor.sources.map((source) => ({ source, read: vendor.watch?.[source] ?? source }));

/**
 * The snapshots to keep: what was read this time, the last one for a page that couldn't be read, and nothing for an
 * address no tool watches any more. Pages keep their place in the file, new ones go last, so a diff shows what changed.
 */
export function nextSnapshots(previous: Snapshots, read: Record<string, string[] | Error>): Snapshots {
  const next: Snapshots = {};
  for (const url of [...Object.keys(previous), ...Object.keys(read)]) {
    if (!(url in read) || url in next) continue;
    const tokens = read[url]!;
    if (!(tokens instanceof Error)) next[url] = tokens;
    else if (previous[url]) next[url] = previous[url];
  }
  return next;
}

async function main() {
  const update = process.argv.includes('--update');
  let previous: Snapshots = {};
  try {
    previous = JSON.parse(readFileSync(SNAPSHOTS, 'utf8')) as Snapshots;
  } catch {
    // First run: everything is new.
  }

  const read: Record<string, string[] | Error> = {};
  const report: string[] = [];

  for (const file of readdirSync(VENDORS).filter((f) => f.endsWith('.yaml')).sort()) {
    const vendor = parseVendor(readFileSync(join(VENDORS, file), 'utf8'));
    for (const { source, read: url } of watchedPages(vendor)) {
      const fetched = await fetchTokens(url);
      const tokens = emptied(previous[url], fetched) ? new Error('no CSP content in the page') : fetched;
      read[url] = tokens;
      const where = url === source ? url : `${source} (read from ${url})`;
      if (tokens instanceof Error) {
        report.push(`- **${vendor.name}**: could not read ${where} (${tokens.message}). Check it by hand.`);
        continue;
      }
      const before = previous[url];
      if (!before) continue;
      const added = tokens.filter((t) => !before.includes(t));
      const removed = before.filter((t) => !tokens.includes(t));
      if (added.length || removed.length) {
        report.push(
          `- **${vendor.name}** (\`catalogue/vendors/${file}\`): ${where}`,
          ...(added.length ? [`  - added: ${added.map((t) => `\`${t}\``).join(', ')}`] : []),
          ...(removed.length ? [`  - removed: ${removed.map((t) => `\`${t}\``).join(', ')}`] : []),
        );
      }
    }
  }

  if (update) writeFileSync(SNAPSHOTS, `${JSON.stringify(nextSnapshots(previous, read), null, 2)}\n`);
  console.log(report.length ? `Vendor documentation changed:\n\n${report.join('\n')}` : 'No vendor documentation change detected.');
}

if (process.argv[1] && import.meta.filename === process.argv[1]) await main();
