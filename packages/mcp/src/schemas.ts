import * as z from 'zod/v4';
import { OWN_TOOL_TYPES } from '@csp-explained/core';
import { LOCALES, type Locale } from '@csp-explained/core/i18n';

/** What several tools take or give. The descriptions are for the assistant: they are what it decides from. */

/** Enough for any policy, page or configuration. */
export const MAX_TEXT = 2_000_000;
export const text = (description: string) => z.string().max(MAX_TEXT).describe(description);

export const language = z
  .enum(LOCALES as unknown as [Locale, ...Locale[]])
  .default('en')
  .describe("Language of the result: the user's, when available.");

export const audience = z
  .enum(['developer', 'simple', 'security'])
  .default('developer')
  .describe('Who the result is for: "simple" is without jargon, "security" has every finding.');

export const origin = z.string().optional().describe("The site's address, like https://shop.example, if known: what 'self' stands for.");

const POLICY =
  'The policy, copied exactly: alone, or in HTTP headers, HTML or a server configuration (nginx, Apache, _headers, vercel.json).';
export const policy = text(POLICY).min(1);
export const filename = z.string().max(500).optional().describe('Name of the configuration file, like nginx.conf, to recognise its format. It is not read.');

export const tools = z
  .array(
    z.object({
      id: z.string().describe('Like "hotjar": search_catalogue finds it.'),
      features: z.array(z.string()).optional().describe('Ids of the features used, the usual ones by default.'),
      fields: z.record(z.string(), z.string()).optional().describe("Addresses of the site's own account, by field id."),
    }),
  )
  .max(100)
  .default([])
  .describe('The third-party tools the site uses, from the catalogue.');

export const ownTools = z
  .array(
    z.object({
      name: z.string().min(1),
      needs: z
        .partialRecord(z.enum(OWN_TOOL_TYPES), z.array(z.string()))
        .describe('Addresses by kind of content, like { "script": ["https://cdn.example.com"] }. Never guess them.'),
    }),
  )
  .max(100)
  .default([])
  .describe("Tools the catalogue doesn't have, with the addresses the user or their documentation gives.");

export const verdict = z.enum(['allowed', 'reported', 'needs-nonce', 'blocked']);

export const finding = z.object({
  level: z.enum(['high', 'medium', 'low', 'info']),
  possible: z.boolean().optional().describe('The risk depends on what the address serves: check it.'),
  policy: z.number().optional().describe('Which policy, from 1, when there are several.'),
  directive: z.string().optional(),
  value: z.string().optional(),
  text: z.string(),
});
export type Finding = z.infer<typeof finding>;

export const leftOut = z.number().optional().describe('How many more there are, left out to keep this short.');
export const credit = z.string().describe('Credit for the catalogue: keep it when sharing its data.');
