import type { ParseResult } from '../csp/model.ts';
import { parseHostSource } from '../csp/parser.ts';
import type { FormerFeature, Vendor } from './types.ts';

/** Addresses a tool no longer documents (`former` in the catalogue) that a policy still allows. */
export interface FormerAddress {
  vendor: Vendor;
  feature: FormerFeature;
  /** The policy's values that name one, each once and in the policy's order (`https://acme.piwik.pro`). */
  values: string[];
}

/** The domain a source names, and whether its subdomains are meant: undefined for anything wider than one domain. */
export function domainOf(source: string): { name: string; wildcard: boolean } | undefined {
  const host = parseHostSource(source)?.host;
  if (!host || host === '*') return undefined;
  const wildcard = host.startsWith('*.');
  const name = (wildcard ? host.slice(2) : host).replace(/\.$/, '').toLowerCase();
  // `*.pro` names every site of a top-level domain, not a tool's address.
  return name.includes('.') ? { name, wildcard } : undefined;
}

/** Do the two sources share an address: the same host, or one a wildcard that covers the other's? */
export function overlap(a: { name: string; wildcard: boolean }, b: { name: string; wildcard: boolean }): boolean {
  return a.name === b.name || (b.wildcard && a.name.endsWith(`.${b.name}`)) || (a.wildcard && b.name.endsWith(`.${a.name}`));
}

/**
 * The addresses of the policies that a tool's documentation used to list and no longer does: whatever the directive,
 * since the point is to send the reader to the tool's current documentation, whose addresses may differ. One entry per
 * former feature, across every policy. Duplicate and unknown directives are left out, as browsers ignore them.
 */
export function formerAddresses(parsed: Pick<ParseResult, 'policies'>, vendors: Vendor[]): FormerAddress[] {
  const out: FormerAddress[] = [];
  for (const vendor of vendors) {
    for (const feature of vendor.former ?? []) {
      const listed = feature.requirements.flatMap((r) => r.sources.map(domainOf)).filter((d) => d !== undefined);
      const values: string[] = [];
      for (const policy of parsed.policies) {
        for (const d of policy.directives.filter((d) => d.known && !d.duplicate)) {
          for (const v of d.values) {
            const domain = v.kind === 'host' ? domainOf(v.raw) : undefined;
            if (domain && listed.some((l) => overlap(domain, l)) && !values.includes(v.raw)) values.push(v.raw);
          }
        }
      }
      if (values.length > 0) out.push({ vendor, feature, values });
    }
  }
  return out;
}
