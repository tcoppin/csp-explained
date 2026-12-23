import * as z from 'zod/v4';
import {
  analyze,
  baselinePolicy,
  buildPolicy,
  customContribution,
  groupPlaced,
  isHashable,
  NONCE_PLACEHOLDER,
  SITE_NEEDS,
  siteContribution,
  siteHashesOf,
  vendorContribution,
  type HashableNeed,
  type PlacedRequirement,
  type SiteHashes,
  type SiteNeed,
} from '@csp-explained/core';
import { hashInlineCode, parse, readHash, type InlineHash } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { builtIssues, deploySnippet, headersBesideMeta, outcomeText, riskText, shownFindings, TARGETS } from '@csp-explained/core/reports';
import { capped, findingOf, hasPolicy, InputError, isPartial, LOCAL, MAX_FINDINGS, noPolicyError, partNotes, pickedOwnTools, pickedTools, readOrigin, readParts, translate, type Register } from '../common.ts';
import { safe } from '../safe.ts';
import { audience, credit, filename, finding, language, leftOut, origin, MAX_TEXT, ownTools, policy, tools } from '../schemas.ts';

const NEEDS = Object.keys(SITE_NEEDS) as [SiteNeed, ...SiteNeed[]];
const HASHABLE_NEEDS = NEEDS.filter(isHashable) as [HashableNeed, ...HashableNeed[]];

const output = z.object({
  policy: z.string().describe('The policy, in full.'),
  report_only: z.boolean(),
  code: z.string().optional().describe('The code to set it, for deploy.'),
  headers_beside_meta: z.string().optional().describe('What a <meta> tag cannot carry, to send as a header.'),
  needs: z
    .array(
      z.object({
        for: z.string().describe('Who asked: a tool, or the site itself.'),
        type: z.string(),
        sources: z.array(z.string()),
        outcome: z.enum(['added', 'allowed', 'unrestricted', 'needs-nonce', 'needs-hash', 'blocked']),
        text: z.string(),
      }),
    )
    .describe('What each one needs and what became of it. blocked and needs-hash still will not work.'),
  new_findings: z.array(finding).describe('Security risks the additions bring: say them with the policy.'),
  new_findings_left_out: leftOut,
  starting_findings: z.number().describe('How many risks the starting policy had already.'),
  mistakes: z.array(z.string()).describe('Mistakes in how the starting policy was written, still there.'),
  notes: z.array(z.string()).describe('What to do for it to work, and to try it safely.'),
  partial_documentation: z.array(z.string()).optional().describe("Tools whose documentation couldn't be read in full: they may need more. Tell the user."),
  credit,
});

/** Who asked for what, one line per kind of content and outcome. */
function needsOf(requirements: PlacedRequirement[], t: Translate) {
  const by = new Map<string, PlacedRequirement[]>();
  for (const p of requirements) by.set(`${p.by.kind} ${p.by.id}`, [...(by.get(`${p.by.kind} ${p.by.id}`) ?? []), p]);
  return [...by.values()].flatMap((placed) =>
    groupPlaced(placed).map((g) => ({ for: placed[0]!.by.label, type: g.type, sources: g.sources, outcome: g.outcome.kind, text: outcomeText(t, g.outcome) })),
  );
}

export const buildPolicyTool: Register = (server, { content }) => {
  server.registerTool(
    'build_policy',
    {
      title: 'Build a policy',
      description:
        "Writes a Content-Security-Policy for a site and its third-party tools, from a strict start or the site's current policy, with what each tool's documentation asks for and the risks that brings. Prefer it to writing a policy yourself. Can also hash inline code, and give the code for a server.",
      inputSchema: z.object({
        policy: policy.optional().describe('The current policy, to build on: alone, or in HTTP headers, HTML or a server configuration. Left out, it begins from start.'),
        filename,
        start: z
          .enum(['allowlist', 'nonce'])
          .optional()
          .describe('Without a policy: "allowlist" (by default) allows the site, then each address. "nonce" is safer against XSS, for servers that can put a fresh random value in each page.'),
        older_browsers: z.boolean().default(false).describe('With "nonce": also work in browsers from before 2022.'),
        needs: z
          .array(z.enum(NEEDS))
          .default([])
          .describe("What the site's own pages use. Ask the user or look at the pages: most weaken the policy."),
        hashes: z.array(z.object({ need: z.enum(HASHABLE_NEEDS), hash: z.string() })).max(500).default([]).describe('Inline code to allow by hash (sha256-…) rather than all of it.'),
        html: z.array(z.string().max(MAX_TEXT)).max(50).default([]).describe("Pages as served, to allow their inline code by hash. Only if they are the same at every visit."),
        tools,
        own_tools: ownTools,
        deploy: z.enum(TARGETS).optional().describe('Where to set the policy, to have the code for it.'),
        origin,
        audience,
        language,
      }),
      outputSchema: output,
      annotations: LOCAL,
    },
    async (args) => {
      const t = translate(args.language);
      if (args.policy !== undefined && (args.start || args.older_browsers)) throw new InputError('Give a policy to build on, or start, not both.');
      if (args.older_browsers && args.start !== 'nonce') throw new InputError(`older_browsers goes with start "nonce": it is the fallback for browsers too old for 'strict-dynamic'.`);
      const self = readOrigin(args.origin);
      const { vendors } = await content(args.language);
      const selections = pickedTools(vendors, args.tools);
      const own = pickedOwnTools(args.own_tools);
      const notes: string[] = [];

      const given: SiteHashes = {};
      for (const { need, hash } of args.hashes) {
        const read = readHash(hash);
        if ('problem' in read) throw new InputError(`"${hash}" ${read.problem === 'length' ? 'is too short or too long for its algorithm, so it would match no code' : "isn't a hash browsers know"}. Copy it whole, as the console gives it: sha256-…`);
        (given[need] ??= []).push(read.source);
      }
      const hashed: InlineHash[] = [];
      for (const [i, html] of args.html.entries()) {
        const read = await hashInlineCode(html);
        if (read.left.some((l) => l.reason === 'untagged')) throw new InputError(`html ${i + 1} isn't HTML: give the page with its <script> and <style> tags. For one piece of code, give its hash in hashes.`);
        hashed.push(...read.hashed.map((h) => h.hash));
        notes.push(...read.left.map((l) => t(`hashes.skipped.${l.reason}`)), ...(read.hashed.some((h) => h.block.integrity) ? [t('hashes.external')] : []));
      }
      const hashes = siteHashesOf(hashed, given);

      let base = baselinePolicy(args.start ?? 'allowlist', args.older_browsers);
      if (args.policy !== undefined) {
        const parts = readParts(args.policy, args.filename, t);
        if (parts.parts.length > 1) throw new InputError(`This configuration sets a policy for several parts of the site: give the policy of one of them. ${parts.parts.map((p) => p.title).join('; ')}`);
        const [part] = parts.parts;
        if (!hasPolicy(parse(part!.text))) throw noPolicyError(parse(part!.text));
        base = part!.text;
        notes.push(...partNotes(parts, part!));
      }

      // Inline code listed by hash is allowed by hash only: its need comes with it.
      const needs = [...new Set([...args.needs, ...(Object.keys(hashes) as SiteNeed[])])];
      const built = buildPolicy(
        base,
        [{ ...siteContribution(needs, hashes), by: { kind: 'site', id: 'site', label: t('build.site.you') } }, ...selections.map(vendorContribution), ...own.map(customContribution)],
        self,
      );
      if (built.otherPolicies > 0) notes.push(t('build.start.otherPolicies', { count: built.otherPolicies }));
      if (built.text.includes(NONCE_PLACEHOLDER)) notes.push(t('build.review.nonce', { placeholder: NONCE_PLACEHOLDER }));
      if (!built.policy?.reportOnly) notes.push(t('build.review.reportOnly'));

      const introduced = shownFindings(built.introducedFindings, args.audience);
      const { shown, more } = capped(introduced, MAX_FINDINGS);
      const deployed = args.deploy && analyze(built.text, [], self);
      const beside = deployed && args.deploy === 'meta' ? headersBesideMeta(deployed) : '';
      const partial = selections.filter((s) => isPartial(s.vendor)).map((s) => s.vendor.name);
      return {
        structuredContent: safe({
          policy: built.text,
          report_only: Boolean(built.policy?.reportOnly),
          ...(deployed && { code: deploySnippet(deployed, args.deploy!) }),
          ...(beside && { headers_beside_meta: beside }),
          needs: needsOf(built.requirements, t),
          new_findings: shown.map((f) => findingOf(f, riskText(t, f, args.audience), false)),
          ...(more && { new_findings_left_out: more }),
          starting_findings: shownFindings(built.findings, args.audience).length - introduced.length,
          mistakes: builtIssues(built, t).map((i) => i.text),
          notes: [...new Set(notes)],
          ...(partial.length > 0 && { partial_documentation: partial }),
          credit: t('report.credit'),
        }),
      };
    },
  );
};
