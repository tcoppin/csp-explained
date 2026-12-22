import { isValidSource, OWN_TOOL_TYPES, type CustomTool } from '@csp-explained/core';
import type { ResourceType } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { readField, readHosts, matchesTool, type Vendor } from '@csp-explained/core/catalogue';
import type { OwnTool } from './config.ts';
import type { Outcome } from './input.ts';

/** A `--tool` that can't be used as written, with what to say (`cli.errors.tool.<code>`). */
export interface ToolError {
  code: 'unknown' | 'feature' | 'field' | 'value' | 'empty';
  vars: Record<string, string>;
}

/** What to say about a `--tool` that can't be used as written. */
export const toolErrorText = (t: Translate, { code, vars }: ToolError) => t(`cli.errors.tool.${code}${code === 'unknown' && !vars.close ? 'Alone' : ''}`, vars);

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
 * The tools picked with `--tool <id>[:<feature>,…][,<field>=<value>]`, as `selectionsOf` takes them (id → feature ids and
 * `field=value` tokens). A tool alone gets the features the site preselects. A field's value may name several hosts:
 * `domains=google.fr,google.de` (what follows a field, up to the next feature or field, is its value).
 */
export function pickTools(catalogue: Vendor[], specs: string[]): { picked: Record<string, string[]> } | { error: ToolError } {
  const picked: Record<string, string[]> = {};
  for (const spec of specs) {
    const colon = spec.indexOf(':');
    const id = (colon === -1 ? spec : spec.slice(0, colon)).trim().toLowerCase();
    const vendor = catalogue.find((v) => v.id === id);
    if (!id) return { error: { code: 'empty', vars: { spec } } };
    if (!vendor) {
      const close = closeTools(catalogue, id).map((v) => `${v.id} (${v.name})`);
      return { error: { code: 'unknown', vars: { tool: id, close: close.join(', ') } } };
    }
    const features: string[] = [];
    const fields: [string, string][] = [];
    for (const token of colon === -1 ? [] : spec.slice(colon + 1).split(',')) {
      const word = token.trim();
      if (!word) continue;
      const at = word.indexOf('=');
      if (at !== -1) {
        fields.push([word.slice(0, at).trim(), word.slice(at + 1).trim()]);
      } else if (vendor.features.some((f) => f.id === word)) {
        features.push(word);
      } else if (fields.length > 0) {
        fields[fields.length - 1]![1] += `,${word}`;
      } else {
        return { error: { code: 'feature', vars: { tool: vendor.name, feature: word, features: vendor.features.map((f) => f.id).join(', ') } } };
      }
    }
    for (const [name, value] of fields) {
      const field = vendor.fields?.find((f) => f.id === name);
      if (!field) {
        const known = (vendor.fields ?? []).map((f) => f.id).join(', ');
        return { error: { code: 'field', vars: { tool: vendor.name, field: name, fields: known || '-' } } };
      }
      const readable = field.kind === 'hosts' ? readHosts(vendor, field, value).unknown.length === 0 && value !== '' : readField(vendor, field, value) !== undefined;
      if (!readable) return { error: { code: 'value', vars: { tool: vendor.name, field: name, value, example: field.example } } };
    }
    const preselected = vendor.features.filter((f) => f.default).map((f) => f.id);
    const chosen = features.length > 0 ? features : preselected.length > 0 ? preselected : vendor.features.map((f) => f.id);
    // `selectionsOf` reads field values as they are kept in share links: encoded.
    picked[vendor.id] = [...new Set([...(picked[vendor.id] ?? []), ...chosen, ...fields.map(([name, value]) => `${name}=${encodeURIComponent(value)}`)])];
  }
  return { picked };
}

/** The config file's own tools, as the core takes them: each kind of content and address one the browser understands. */
export function readOwnTools(t: Translate, tools: OwnTool[]): Outcome<CustomTool[]> {
  const out: CustomTool[] = [];
  for (const [i, tool] of tools.entries()) {
    const needs: CustomTool['needs'] = [];
    for (const [type, sources] of Object.entries(tool.needs)) {
      if (!(OWN_TOOL_TYPES as readonly string[]).includes(type)) return { error: t('cli.errors.build.ownType', { tool: tool.name, type, types: OWN_TOOL_TYPES.join(', ') }) };
      const invalid = sources.filter((s) => !isValidSource(s));
      if (invalid.length > 0) return { error: t('cli.errors.build.ownSource', { tool: tool.name, values: invalid.join(' ') }) };
      needs.push({ type: type as ResourceType, sources });
    }
    out.push({ id: `own-${i + 1}`, name: tool.name, needs });
  }
  return { ok: out };
}
