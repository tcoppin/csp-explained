import type { McpServer } from '@modelcontextprotocol/server';
import { DEFAULT_ORIGIN, OWN_TOOL_TYPES, ownToolSelection, readOwnTools, selectionsOf, type CustomTool, type SecurityFinding, type VendorSelection } from '@csp-explained/core';
import { pickTools, type Vendor } from '@csp-explained/core/catalogue';
import type { ParseResult } from '@csp-explained/core/csp';
import { translator, type Locale, type Translate } from '@csp-explained/core/i18n';
import { noPolicyReason, partsOf, type Part, type Parts } from '@csp-explained/core/reports';
import type { ContentSource } from './content.ts';
import type { PageReader } from './page.ts';
import type { Finding } from './schemas.ts';

/** What the server is given, so that tests run it without a network or a built catalogue. */
export interface Deps {
  version: string;
  content: ContentSource;
  readPage: PageReader;
}

export type Register = (server: McpServer, deps: Deps) => void;

/**
 * Something wrong in what was asked, said to the assistant with how to put it right. The SDK answers with it as an
 * error result (`isError`), which the assistant reads and can correct.
 */
export class InputError extends Error {}

/** The tools that work on what they are given: they change nothing and reach nothing outside. */
export const LOCAL = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const TRANSLATORS = new Map<Locale, Translate>();
export function translate(locale: Locale): Translate {
  const t = TRANSLATORS.get(locale) ?? translator(locale);
  TRANSLATORS.set(locale, t);
  return t;
}

export function readOrigin(typed: string | undefined): string {
  if (typed === undefined) return DEFAULT_ORIGIN;
  try {
    const url = new URL(typed);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin;
  } catch {
    // Said below.
  }
  throw new InputError(`"${typed}" isn't a site's address. Write origin in full, like https://shop.example.`);
}

export interface AskedTools {
  tools: { id: string; features?: string[]; fields?: Record<string, string> }[];
  own_tools: { name: string; needs: Partial<Record<string, string[]>> }[];
}

const named = (v: Vendor) => `${v.id} (${v.name})`;
const listed = (ids: string[]) => ids.join(', ') || 'none';

/** The catalogue's tools asked for, with their features and account addresses. */
export function pickedTools(vendors: Vendor[], asked: AskedTools['tools']): VendorSelection[] {
  const read = pickTools(vendors, asked.map(({ id, features, fields }) => ({ id, ...(features && { features }), ...(fields && { fields: Object.entries(fields) }) })));
  if ('picked' in read) return selectionsOf(vendors, read.picked);
  const p = read.problem;
  switch (p.code) {
    case 'unknown':
      throw new InputError(
        `The catalogue has no "${p.tool}" tool. ${p.close.length > 0 ? `Close: ${p.close.map(named).join(', ')}.` : 'Look for it with search_catalogue.'} If it isn't there, ask the user for the addresses its documentation gives and pass them in own_tools: don't guess them.`,
      );
    case 'feature':
      throw new InputError(`${p.vendor.name} has no "${p.feature}" feature. Its features: ${listed(p.vendor.features.map((f) => f.id))}.`);
    case 'field':
      throw new InputError(`${p.vendor.name} has no "${p.field}" field. Its fields: ${listed((p.vendor.fields ?? []).map((f) => f.id))}.`);
    case 'value':
      throw new InputError(`"${p.value}" isn't an address ${p.vendor.name} can use for ${p.field.id}. For example: ${p.field.example}.`);
  }
}

export function pickedOwnTools(asked: AskedTools['own_tools']): CustomTool[] {
  const read = readOwnTools(asked.map(({ name, needs }) => ({ name, needs: needs as Record<string, string[]> })));
  if ('tools' in read) return read.tools;
  const p = read.problem;
  if (p.code === 'type') throw new InputError(`${p.tool} can't load "${p.type}". Kinds of content: ${OWN_TOOL_TYPES.join(', ')}.`);
  throw new InputError(`${p.tool}: browsers don't understand ${p.values.join(' ')}. Write addresses like https://cdn.example.com or https://*.example.com; keywords need quotes, like 'self'.`);
}

export const allTools = (vendors: Vendor[], asked: AskedTools): VendorSelection[] => [...pickedTools(vendors, asked.tools), ...pickedOwnTools(asked.own_tools).map(ownToolSelection)];

/** The parts of the site in what was given: one for a policy, one per part for a server's configuration. */
export function readParts(text: string, filename: string | undefined, t: Translate): Parts {
  const read = partsOf(text, filename ?? '-', t);
  if ('error' in read) throw new InputError(`${read.error} If the policy is set elsewhere (the application's code, a CDN), read it from the page with read_page_policy.`);
  return read.ok;
}

/** What a part says beside its policy: its own notes, and the file's on the first one. */
export const partNotes = (parts: Parts, part: Part) => [...(part === parts.parts[0] ? (parts.config?.notes ?? []) : []), ...part.notes];

/** Whether there is something to work on: a policy without any directive (`;`) restricts nothing. */
export const hasPolicy = (parsed: Pick<ParseResult, 'policies'>) => parsed.policies.some((p) => p.directives.length > 0);

/** Why there is no policy to work on, and what to do instead. */
export function noPolicyError(parsed: Pick<ParseResult, 'input' | 'issues'>, name = 'policy'): InputError {
  const reason = noPolicyReason(parsed);
  const why = {
    html: 'this HTML has no Content-Security-Policy <meta> tag. Most sites send their policy in a response header: read it with read_page_policy.',
    redirect: 'these headers are a redirect and have no Content-Security-Policy. Read the page it leads to.',
    headers: "these headers have no Content-Security-Policy: the page doesn't send one.",
    empty: 'there is no directive in this text. Give the whole policy.',
    violation: 'this is an error message from the browser, not a policy. Explain it with explain_violations, and ask for the whole policy.',
  }[reason.code];
  return new InputError(`${name}: ${why}`);
}

/** The first ones, and how many were left out. */
export const capped = <T>(list: T[], max: number): { shown: T[]; more?: number } => (list.length > max ? { shown: list.slice(0, max), more: list.length - max } : { shown: list });

export const MAX_FINDINGS = 40;
export const MAX_REQUIREMENTS = 30;

/** A finding as results give it: what is empty, or says nothing here, left out. */
export const findingOf = (f: Pick<SecurityFinding, 'level' | 'directive' | 'value' | 'maybe' | 'policyIndex'>, text: string, several: boolean): Finding => ({
  level: f.level,
  ...(f.maybe && { possible: true }),
  ...(several && { policy: f.policyIndex + 1 }),
  ...(f.directive && { directive: f.directive }),
  ...(f.value && { value: f.value }),
  text,
});

export const isPartial = (v: Vendor) => v.confidence === 'partial';
