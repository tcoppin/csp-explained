import * as z from 'zod/v4';
import { OWN_TOOL_TYPES } from '@csp-explained/core';
import { LOCALES, type Locale } from '@csp-explained/core/i18n';

/** What several tools take or give. The descriptions are for the assistant: they are what it decides from. */

/** Enough for any policy, page or configuration. */
const MAX_TEXT = 2_000_000;
export const text = (description: string) => z.string().max(MAX_TEXT).describe(description);

export const language = z
  .enum(LOCALES as unknown as [Locale, ...Locale[]])
  .default('en')
  .describe('Language of the explanations in the result. Use the one the user writes in when it is available.');

export const audience = z
  .enum(['developer', 'simple', 'security'])
  .default('developer')
  .describe('Who the explanations are for: "developer", "simple" (anyone, without jargon) or "security" (every finding, notes included).');

export const origin = z.string().optional().describe("The site's own address, which 'self' stands for, like https://shop.example. Give it when it is known.");

const POLICY =
  'The Content-Security-Policy, copied exactly. Also accepted: HTTP response headers, HTML with a CSP <meta> tag, or a server configuration that sends policies (nginx, Apache or .htaccess, _headers, vercel.json).';
export const policy = text(POLICY).min(1);
export const filename = z.string().max(500).optional().describe('Name of the file the policy comes from, like nginx.conf or vercel.json: it helps recognise a server configuration. The file is not read.');

export const tools = z
  .array(
    z.object({
      id: z.string().describe('Its id in the catalogue, like "hotjar" or "google-tag-manager". Find it with search_catalogue.'),
      features: z.array(z.string()).optional().describe('Ids of the features the site uses. Left out, the usual ones.'),
      fields: z.record(z.string(), z.string()).optional().describe("Addresses of the site's own account, by field id, for tools that have some (search_catalogue lists them)."),
    }),
  )
  .max(100)
  .default([])
  .describe('Third-party tools the site uses, from the catalogue.');

export const ownTools = z
  .array(
    z.object({
      name: z.string().min(1),
      needs: z
        .partialRecord(z.enum(OWN_TOOL_TYPES), z.array(z.string()))
        .describe('Addresses by kind of content, like { "script": ["https://cdn.example.com"] }. Only addresses the user or the tool\'s documentation gave: never guess them.'),
    }),
  )
  .max(100)
  .default([])
  .describe('Tools the catalogue does not know, and what each one loads.');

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
