import { readField, readHosts } from './fields.ts';
import { matchesTool } from './search.ts';
import type { Field, Vendor } from './types.ts';

/** A tool asked for: its id, and its features and account addresses when they are named. */
export interface AskedTool {
  id: string;
  features?: string[];
  /** Field id and value. A value may name several hosts, with commas. */
  fields?: [string, string][];
}

/** Why a tool can't be used as asked. */
export type ToolProblem =
  /** `close`: tools with a name like it, to suggest. */
  | { code: 'unknown'; tool: string; close: Vendor[] }
  | { code: 'feature'; vendor: Vendor; feature: string }
  | { code: 'field'; vendor: Vendor; field: string }
  | { code: 'value'; vendor: Vendor; field: Field; value: string };

/** How many letters to add, remove or change to go from one word to the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** Tools close to what was typed, to suggest: by name or initials (`ga4`), part of the id, or a typo in it. */
export function closeTools(catalogue: Vendor[], typed: string): Vendor[] {
  const words = typed.toLowerCase().split(/[-_\s]+/).filter(Boolean);
  const typo = Math.min(2, Math.floor(typed.length / 3));
  return catalogue
    .filter((v) => matchesTool(v, typed) || words.some((w) => w.length > 2 && v.id.includes(w)) || distance(v.id, typed) <= typo)
    .slice(0, 5);
}

/**
 * The tools asked for, as `selectionsOf` takes them (id → feature ids and `field=value` tokens), or what is wrong with
 * the first one that can't be used. A tool alone gets the features the site preselects.
 */
export function pickTools(catalogue: Vendor[], asked: AskedTool[]): { picked: Record<string, string[]> } | { problem: ToolProblem } {
  const picked: Record<string, string[]> = {};
  for (const { id: typed, features = [], fields = [] } of asked) {
    const id = typed.trim().toLowerCase();
    const vendor = catalogue.find((v) => v.id === id);
    if (!vendor) return { problem: { code: 'unknown', tool: id, close: closeTools(catalogue, id) } };
    const feature = features.find((name) => !vendor.features.some((f) => f.id === name));
    if (feature !== undefined) return { problem: { code: 'feature', vendor, feature } };
    for (const [name, value] of fields) {
      const field = vendor.fields?.find((f) => f.id === name);
      if (!field) return { problem: { code: 'field', vendor, field: name } };
      const readable = field.kind === 'hosts' ? readHosts(vendor, field, value).unknown.length === 0 && value !== '' : readField(vendor, field, value) !== undefined;
      if (!readable) return { problem: { code: 'value', vendor, field, value } };
    }
    const preselected = vendor.features.filter((f) => f.default).map((f) => f.id);
    const chosen = features.length > 0 ? features : preselected.length > 0 ? preselected : vendor.features.map((f) => f.id);
    // `selectionsOf` reads field values as they are kept in share links: encoded.
    picked[vendor.id] = [...new Set([...(picked[vendor.id] ?? []), ...chosen, ...fields.map(([name, value]) => `${name}=${encodeURIComponent(value)}`)])];
  }
  return { picked };
}
