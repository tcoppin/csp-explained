import type { ResourceType } from '../csp/directives.ts';

/**
 * A catalogue entry, as the code uses it. Written by hand rather than inferred from the schema, so that using these
 * types doesn't need zod. `schema.ts` validates the YAML and doesn't compile when the two differ.
 */
export interface Vendor {
  id: string;
  name: string;
  category: VendorCategory;
  website: string;
  /** Official documentation every requirement comes from. */
  sources: string[];
  /** YYYY-MM-DD */
  lastVerified: string;
  /** `partial`: the official page could not be fully read; entries may be incomplete. */
  confidence: 'verified' | 'partial';
  nonce?: { supported: boolean; how?: string };
  notes?: string;
  fields?: Field[];
  /** A risk the tool brings to the site itself, in plain words: shown to everyone as a warning, wherever the tool appears. */
  warning?: string;
  features: Feature[];
}

export type VendorCategory =
  | 'tag-management'
  | 'analytics'
  | 'advertising'
  | 'experimentation'
  | 'session-replay'
  | 'consent'
  | 'chat'
  | 'payments'
  | 'forms'
  | 'monitoring'
  | 'library'
  | 'fonts'
  | 'cdn'
  | 'other';

export interface Feature {
  id: string;
  label: string;
  description?: string;
  /** Pre-selected when the vendor is picked. */
  default: boolean;
  requirements: FeatureRequirement[];
}

/** What a feature loads, as the catalogue lists it. `requirementsOf` makes one `Requirement` per source. */
export interface FeatureRequirement {
  type: ResourceType;
  sources: string[];
  reason: string;
  probe?: string;
  /** Set when loading: the catalogue's lines with their `{field}` placeholders, `sources` being them filled in. */
  templates?: string[];
}

/**
 * An address of the visitor's own account that some lines name as `{id}` (see fields.ts): `subdomain`, the part
 * before the tool's domain, fixed letters before it or not (a wildcard while empty); `host`, a whole host name (the line
 * is left out while empty); `hosts`, any number of hosts, among the `values` when the vendor lists
 * them (one line each, none while empty).
 */
export interface Field {
  id: string;
  label: string;
  description?: string;
  kind: 'subdomain' | 'host' | 'hosts';
  /** Shown as the field's placeholder and, on the tool's page, in its lines: a documentation domain (RFC 2606), or one of the `values`. */
  example: string;
  /** The values the vendor documents, to pick from rather than type (a host each, named as the vendor names it). */
  options?: { label: string; value: string }[];
  /** For `hosts`, when the vendor lists every host it can be. Nothing else is accepted, so a typo can't allow someone else's domain. */
  values?: string[];
}
