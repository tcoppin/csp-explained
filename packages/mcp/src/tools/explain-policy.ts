import * as z from 'zod/v4';
import { analyze } from '@csp-explained/core';
import { distinctIssues, issueLevel } from '@csp-explained/core/csp';
import { developerReport, issueText, itRequest, securityReport, sitePage, TARGETS } from '@csp-explained/core/reports';
import { allTools, hasPolicy, InputError, LOCAL, noPolicyError, partNotes, readOrigin, readParts, translate, type Register } from '../common.ts';
import { safeText } from '../safe.ts';
import { audience, filename, language, origin, ownTools, policy, tools } from '../schemas.ts';

export const explainPolicy: Register = (server, { content }) => {
  server.registerTool(
    'explain_policy',
    {
      title: 'Write a report about a policy',
      description:
        'Writes a ready-to-share report about a Content-Security-Policy, as Markdown. For developers: the change to make so that the tools work, with the code for their server (deploy). For "simple": a message to send to the IT team. For "security": the security review. Give it to the user as it is. To only answer a question about a policy, use check_policy.',
      inputSchema: z.object({
        policy,
        filename,
        tools,
        own_tools: ownTools,
        origin,
        audience: audience.describe('Which report: "developer" (the change to make), "simple" (the message to IT) or "security" (the security review). The first two are about tools: name them.'),
        message: z.enum(['email', 'chat', 'ticket']).optional().describe('Form of the message to IT, for "simple": email unless said otherwise.'),
        deploy: z.enum(TARGETS).optional().describe('Where the policy is set, for "developer": the report then has the code for it.'),
        language,
      }),
      annotations: LOCAL,
    },
    async (args) => {
      const t = translate(args.language);
      if (args.message && args.audience !== 'simple') throw new InputError('message is for the message to IT: use it with audience "simple".');
      if (args.deploy && args.audience !== 'developer') throw new InputError('deploy is for the change to make: use it with audience "developer".');
      const self = readOrigin(args.origin);
      const { vendors } = await content(args.language);
      const selections = allTools(vendors, args);
      if (selections.length === 0 && args.audience !== 'security') {
        throw new InputError('This report is about the tools the site uses: name them in tools or own_tools. Only audience "security" needs none. To explain a policy without a report, use check_policy.');
      }
      const parts = readParts(args.policy, args.filename, t);
      const out: string[] = [];
      for (const part of parts.parts) {
        const notes = partNotes(parts, part).map((n) => `> ${n}`);
        if (part.title) out.push(`# ${part.title}`);
        if (notes.length > 0) out.push(notes.join('\n>\n'));
        if (parts.config && part.text === '') {
          out.push(t('config.noPolicy'));
          continue;
        }
        const analysis = analyze(part.text, selections, self);
        if (!hasPolicy(analysis.parsed)) throw noPolicyError(analysis.parsed);
        // Mistakes in how the policy is written aren't in the reports, which are to be shared: said beside them.
        const mistakes = distinctIssues(analysis.parsed.issues).filter((i) => issueLevel(i) === 'check');
        if (mistakes.length > 0) out.push([`**${t('issues.title')}**`, '', ...mistakes.map((i) => `- ${issueText(t, i)}`)].join('\n'));
        if (args.audience === 'simple') out.push(itRequest(analysis, t, { format: args.message ?? 'email', site: args.origin, toolUrl: sitePage(t, '/') }));
        else if (args.audience === 'developer') out.push(developerReport(analysis, t, args.deploy));
        else out.push(securityReport(analysis, t));
      }
      return { content: [{ type: 'text', text: safeText(out.join('\n\n')) }] };
    },
  );
};
