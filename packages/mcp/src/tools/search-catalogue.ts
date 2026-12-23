import * as z from 'zod/v4';
import { addressLines, addressOf, closeTools, groupByCategory, matchAddress, matchesTool, type Vendor } from '@csp-explained/core/catalogue';
import type { Translate } from '@csp-explained/core/i18n';
import { sitePage } from '@csp-explained/core/reports';
import { LOCAL, translate, type Register } from '../common.ts';
import { safe } from '../safe.ts';
import { credit, language } from '../schemas.ts';

const summary = z.object({ id: z.string(), name: z.string(), category: z.string() });

const details = summary.extend({
  warning: z.string().optional().describe('A risk the tool brings to the site itself: tell the user.'),
  features: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string().optional(),
      usual: z.boolean().describe('Taken when no feature is named.'),
      loads: z.array(z.object({ type: z.string(), sources: z.array(z.string()), reason: z.string() })),
    }),
  ),
  fields: z
    .array(z.object({ id: z.string(), name: z.string(), description: z.string().optional(), example: z.string(), values: z.array(z.string()).optional() }))
    .optional()
    .describe("Addresses of the site's own account: ask the user for them."),
  nonce: z.object({ supported: z.boolean(), how: z.string().optional() }).optional(),
  documentation: z.object({
    sources: z.array(z.string()),
    last_verified: z.string(),
    partial: z.boolean().describe("The documentation couldn't be read in full: the tool may need more. Tell the user."),
  }),
  page: z.string().describe('Its page on CSP Explained.'),
});

const output = z.object({
  tools: z.array(summary).describe('Tools that match, or every tool when nothing was asked for.'),
  tool: details.optional().describe('In full, when one tool was asked for or only one matches.'),
  by_address: z.enum(['exact', 'same-domain']).optional().describe("For an address: whether these tools' documentation lists it, or only another address of its domain."),
  suggestions: z.array(summary).optional().describe('Tools with a close name, when none matches.'),
  credit,
});

const MAX_VALUES = 30;

export function toolDetails(v: Vendor, t: Translate): z.infer<typeof details> {
  return {
    ...summaryOf(v, t),
    ...(v.warning && { warning: v.warning }),
    features: v.features.map((f) => ({
      id: f.id,
      name: f.label,
      ...(f.description && { description: f.description }),
      usual: f.default,
      loads: f.requirements.map((r) => ({ type: r.type, sources: (r.templates ?? r.sources).slice(0, MAX_VALUES), reason: r.reason })),
    })),
    ...(v.fields?.length && {
      fields: v.fields.map((f) => ({ id: f.id, name: f.label, ...(f.description && { description: f.description }), example: f.example, ...(f.values && { values: f.values.slice(0, MAX_VALUES) }) })),
    }),
    ...(v.nonce && { nonce: { supported: v.nonce.supported, ...(v.nonce.how && { how: v.nonce.how }) } }),
    documentation: { sources: v.sources, last_verified: v.lastVerified, partial: v.confidence === 'partial' },
    page: sitePage(t, `/vendors/${v.id}`),
  };
}

const summaryOf = (v: Vendor, t: Translate) => ({ id: v.id, name: v.name, category: t(`categories.${v.category}`) });

function find(vendors: Vendor[], query: string, t: Translate): { found: Vendor[]; by?: 'exact' | 'same-domain' } {
  const address = addressOf(query);
  if (address) {
    const { exact, sources } = matchAddress(vendors.map((v) => addressLines(v).map((l) => l.sources)), address);
    const found = vendors.filter((_, i) => sources[i]!.some(Boolean));
    return found.length > 0 ? { found, by: exact ? 'exact' : 'same-domain' } : { found };
  }
  return { found: groupByCategory(vendors, t).flatMap((g) => g.vendors.filter((v) => matchesTool(v, query, g.label) || v.id.includes(query.trim().toLowerCase()))) };
}

export const searchCatalogue: Register = (server, { content }) => {
  server.registerTool(
    'search_catalogue',
    {
      title: 'Search the tools catalogue',
      description:
        "Finds third-party tools (analytics, tag managers, chat, payments, consent…) and exactly what each one needs in a Content-Security-Policy, from the vendor's official documentation. Use it before naming any vendor's domain, instead of answering from memory: they change. Search by name, by category, or by an address seen in a policy or an error (static.hotjar.com) to find which tool uses it. Without a query, lists every tool.",
      inputSchema: z.object({
        query: z.string().max(300).optional().describe('A name, abbreviation (GTM), category or address.'),
        id: z.string().max(100).optional().describe('One tool in full, by its id: its features, addresses, account fields and sources.'),
        language,
      }),
      outputSchema: output,
      annotations: LOCAL,
    },
    async ({ query, id, language }) => {
      const t = translate(language);
      const { vendors } = await content(language);
      const asked = id?.trim().toLowerCase() || undefined;
      const words = query?.trim() || undefined;
      const one = vendors.find((v) => v.id === (asked ?? words?.toLowerCase()));
      const { found, by } = one ? { found: [one], by: undefined } : asked ? { found: [], by: undefined } : words ? find(vendors, words, t) : { found: vendors, by: undefined };
      const close = found.length === 0 ? closeTools(vendors, asked ?? words!) : [];
      return {
        structuredContent: safe({
          tools: found.map((v) => summaryOf(v, t)),
          ...(found.length === 1 && { tool: toolDetails(found[0]!, t) }),
          ...(by && { by_address: by }),
          ...(close.length > 0 && { suggestions: close.map((v) => summaryOf(v, t)) }),
          credit: t('report.credit'),
        }),
      };
    },
  );
};
