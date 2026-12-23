import { readOwnTools as readOwn, OWN_TOOL_TYPES, type CustomTool, type OwnTool } from '@csp-explained/core';
import { pickTools as pick, type AskedTool, type ToolProblem, type Vendor } from '@csp-explained/core/catalogue';
import type { Translate } from '@csp-explained/core/i18n';
import type { Outcome } from './input.ts';

/** A `--tool` that can't be used as written, with what to say (`cli.errors.tool.<code>`). */
export interface ToolError {
  code: 'unknown' | 'feature' | 'field' | 'value' | 'empty';
  vars: Record<string, string>;
}

/** What to say about a `--tool` that can't be used as written. */
export const toolErrorText = (t: Translate, { code, vars }: ToolError) => t(`cli.errors.tool.${code}${code === 'unknown' && !vars.close ? 'Alone' : ''}`, vars);

function errorOf(p: ToolProblem): ToolError {
  switch (p.code) {
    case 'unknown':
      return { code: p.code, vars: { tool: p.tool, close: p.close.map((v) => `${v.id} (${v.name})`).join(', ') } };
    case 'feature':
      return { code: p.code, vars: { tool: p.vendor.name, feature: p.feature, features: p.vendor.features.map((f) => f.id).join(', ') } };
    case 'field':
      return { code: p.code, vars: { tool: p.vendor.name, field: p.field, fields: (p.vendor.fields ?? []).map((f) => f.id).join(', ') || '-' } };
    case 'value':
      return { code: p.code, vars: { tool: p.vendor.name, field: p.field.id, value: p.value, example: p.field.example } };
  }
}

/** One `--tool`: `<id>[:<feature>,…][,<field>=<value>]`. What follows a field, up to the next feature or field, is its value. */
function askedTool(catalogue: Vendor[], spec: string): AskedTool {
  const colon = spec.indexOf(':');
  const id = (colon === -1 ? spec : spec.slice(0, colon)).trim().toLowerCase();
  const vendor = catalogue.find((v) => v.id === id);
  const features: string[] = [];
  const fields: [string, string][] = [];
  for (const token of colon === -1 ? [] : spec.slice(colon + 1).split(',')) {
    const word = token.trim();
    if (!word) continue;
    const at = word.indexOf('=');
    if (at !== -1) fields.push([word.slice(0, at).trim(), word.slice(at + 1).trim()]);
    else if (fields.length > 0 && !vendor?.features.some((f) => f.id === word)) fields[fields.length - 1]![1] += `,${word}`;
    else features.push(word);
  }
  return { id, features, fields };
}

/**
 * The tools picked with `--tool <id>[:<feature>,…][,<field>=<value>]`, as `selectionsOf` takes them. A field's value may
 * name several hosts: `domains=google.fr,google.de`.
 */
export function pickTools(catalogue: Vendor[], specs: string[]): { picked: Record<string, string[]> } | { error: ToolError } {
  const asked = specs.map((spec) => askedTool(catalogue, spec));
  const empty = asked.findIndex((a) => !a.id);
  // The first mistake is the one to say: those before a `--tool` that names nothing come first.
  const read = pick(catalogue, empty === -1 ? asked : asked.slice(0, empty));
  if ('problem' in read) return { error: errorOf(read.problem) };
  return empty === -1 ? read : { error: { code: 'empty', vars: { spec: specs[empty]! } } };
}

/** The config file's own tools, as the core takes them: each kind of content and address one the browser understands. */
export function readOwnTools(t: Translate, tools: OwnTool[]): Outcome<CustomTool[]> {
  const read = readOwn(tools);
  if ('tools' in read) return { ok: read.tools };
  const { problem: p } = read;
  if (p.code === 'type') return { error: t('cli.errors.build.ownType', { tool: p.tool, type: p.type, types: OWN_TOOL_TYPES.join(', ') }) };
  return { error: t('cli.errors.build.ownSource', { tool: p.tool, values: p.values.join(' ') }) };
}
