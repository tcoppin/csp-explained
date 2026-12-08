import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { EFFECTIVE_DIRECTIVE, type ResourceType } from '../csp/directives.ts';
import type { Vendor } from '../catalogue/types.ts';

/** Validates the catalogue's YAML. What each key means is described with the types (`types.ts`). */

const RESOURCE_TYPES = Object.keys(EFFECTIVE_DIRECTIVE) as [ResourceType, ...ResourceType[]];

const RequirementSchema = z.object({
  type: z.enum(RESOURCE_TYPES),
  sources: z.array(z.string().min(1)).min(1),
  reason: z.string().min(1),
  probe: z.url().optional(),
  templates: z.array(z.string()).optional(),
});

const FieldSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  label: z.string().min(1),
  description: z.string().optional(),
  kind: z.enum(['subdomain', 'host', 'hosts']),
  example: z.string().min(1),
  options: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).optional(),
  values: z.array(z.string().min(1)).min(1).optional(),
});

const FeatureSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  label: z.string().min(1),
  description: z.string().optional(),
  default: z.boolean().default(false),
  requirements: z.array(RequirementSchema).min(1),
});

export const VendorSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  category: z.enum(['tag-management', 'analytics', 'advertising', 'experimentation', 'session-replay', 'consent', 'chat', 'payments', 'forms', 'monitoring', 'library', 'fonts', 'cdn', 'other']),
  website: z.url(),
  sources: z.array(z.url()).min(1),
  watch: z.record(z.url(), z.url()).optional(),
  lastVerified: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  confidence: z.enum(['verified', 'partial']),
  nonce: z
    .object({
      supported: z.boolean(),
      how: z.string().optional(),
    })
    .optional(),
  notes: z.string().optional(),
  fields: z.array(FieldSchema).optional(),
  warning: z.string().optional(),
  features: z.array(FeatureSchema).min(1),
  former: z.array(FeatureSchema.omit({ default: true })).min(1).optional(),
});

/** True only when the types are the same, optional keys included (assignable both ways isn't enough for those). */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
/** Flattens a type all the way down, so that only its keys and values are compared, not how it was declared. */
type Plain<T> = T extends object ? { [K in keyof T]: Plain<T[K]> } : T;

// Doesn't compile when the schema and the types differ: change both.
true satisfies Same<Plain<z.output<typeof VendorSchema>>, Plain<Vendor>>;

export function parseVendor(yamlText: string): Vendor {
  return VendorSchema.parse(parseYaml(yamlText));
}
