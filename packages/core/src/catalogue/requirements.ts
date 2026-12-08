import type { Requirement } from '../csp/compat.ts';
import { CANONICAL_DIRECTIVE } from '../csp/directives.ts';
import { resolveVendor } from './fields.ts';
import type { Feature, Vendor } from './types.ts';

/**
 * Flattens a feature into one requirement per source expression.
 * Kept apart from the schema so the browser bundle doesn't pull in YAML and zod.
 */
export function requirementsOf(feature: Pick<Feature, 'requirements'>): Requirement[] {
  return feature.requirements.flatMap((r) =>
    r.sources.map((source) => ({ type: r.type, source, reason: r.reason, ...(r.probe ? { probe: r.probe } : {}) })),
  );
}

/**
 * What a tool's default setup needs (its first feature when none is on by default): the directives it adds to, and
 * the 'unsafe-…' keywords it asks for. Lines that wait on an address of the site's account count too.
 */
export function defaultNeeds(tool: Vendor): { directives: string[]; unsafe: string[] } {
  const v = resolveVendor(tool, {}, 'example');
  const defaults = v.features.filter((f) => f.default);
  const requirements = (defaults.length > 0 ? defaults : v.features.slice(0, 1)).flatMap((f) => requirementsOf(f));
  return {
    directives: [...new Set(requirements.map((r) => CANONICAL_DIRECTIVE[r.type]))],
    unsafe: [...new Set(requirements.map((r) => r.source).filter((s) => s.startsWith("'unsafe-")))],
  };
}
