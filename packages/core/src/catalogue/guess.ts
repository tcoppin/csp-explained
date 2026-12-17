import type { ParseResult } from '../csp/model.ts';
import { domainOf, overlap } from './former.ts';
import type { Vendor } from './types.ts';

type Domain = NonNullable<ReturnType<typeof domainOf>>;

/** The domains a tool's default features need, in the order its documentation lists them (the main one first). */
function neededDomains(vendor: Vendor): Domain[] {
  const domains = new Map<string, Domain>();
  for (const f of vendor.features.filter((f) => f.default)) {
    for (const r of f.requirements) {
      for (const source of r.sources) {
        // An address with a part to fill in (`https://{server}`) is the visitor's own: it names no tool.
        const d = source.includes('{') ? undefined : domainOf(source);
        if (d) domains.set(`${d.wildcard ? '*.' : ''}${d.name}`, d);
      }
    }
  }
  return [...domains.values()];
}

/**
 * The tools a policy seems set up for, in the catalogue's order: for each address the policy allows, the tool that
 * needs it. An address only one tool needs names that tool. One several tools need (www.googletagmanager.com, fonts
 * on Google's servers) names the one whose main address it is, when only one needs fewer addresses than the others:
 * the most specific explanation. A wildcard (`*.google.com`) or a tie (libraries served by the same CDN) names none.
 */
export function toolsInPolicy(parsed: Pick<ParseResult, 'policies'>, vendors: Vendor[]): Vendor[] {
  const needs = new Map(vendors.map((v) => [v, neededDomains(v)]));
  const found = new Set<Vendor>();
  for (const policy of parsed.policies) {
    for (const directive of policy.directives.filter((d) => d.known && !d.duplicate)) {
      for (const value of directive.values) {
        const allowed = value.kind === 'host' ? domainOf(value.raw) : undefined;
        if (!allowed) continue;
        const candidates = vendors.filter((v) => needs.get(v)!.some((d) => overlap(allowed, d)));
        if (candidates.length === 1) {
          found.add(candidates[0]!);
          continue;
        }
        if (allowed.wildcard) continue;
        const main = candidates.filter((v) => {
          const first = needs.get(v)![0];
          return first !== undefined && overlap(allowed, first);
        });
        const fewest = Math.min(...main.map((v) => needs.get(v)!.length));
        const best = main.filter((v) => needs.get(v)!.length === fewest);
        if (best.length === 1) found.add(best[0]!);
      }
    }
  }
  return vendors.filter((v) => found.has(v));
}
