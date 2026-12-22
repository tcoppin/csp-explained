import { analyze, ownToolSelection, selectionsOf, type Analysis } from '@csp-explained/core';
import { distinctIssues, issueLevel } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { developerReport, issueText, itRequest, securityReport, TARGETS, type MessageFormat, type Target } from '@csp-explained/core/reports';
import { AUDIENCES, noPolicyText, readOrigin, readPolicy } from './check.ts';
import type { ContentSource } from './content.ts';
import { choice, pageOrigin } from './input.ts';
import { partsOf } from './parts.ts';
import { EXIT, type Io } from './io.ts';
import { pickTools, readOwnTools, toolErrorText } from './selection.ts';
import type { OwnTool } from './config.ts';
import { sitePage } from './site.ts';
import { MARK } from './text.ts';

export const MESSAGE_FORMATS = ['email', 'chat', 'ticket'] as const satisfies readonly MessageFormat[];

/** The options of `explain` once read, from the command line and the config file. */
export interface ExplainOptions {
  policy?: string;
  file?: string;
  /** The config file's `file`: used when nothing is given on the command line or piped in. */
  configFile?: string;
  /** `--url`, and the config file's `url`, used like its `file`. */
  url?: string;
  configUrl?: string;
  tool: string[];
  /** The config file's `ownTools`. */
  ownTools: OwnTool[];
  origin?: string;
  audience?: string;
  message?: string;
  deploy?: string;
}

/** `csp-explained explain`: writes the report the site's Report tab shows, for one audience. */
export async function runExplain(o: ExplainOptions, io: Io, t: Translate, content: ContentSource): Promise<number> {
  const audience = choice(t, '--audience', o.audience, AUDIENCES, 'developer');
  const message = choice(t, '--message', o.message, MESSAGE_FORMATS, 'email');
  const deploy = o.deploy === undefined ? { ok: undefined } : choice<Target>(t, '--deploy', o.deploy, TARGETS, 'nginx');
  const origin = readOrigin(t, o.origin);
  for (const outcome of [audience, message, deploy, origin]) {
    if ('error' in outcome) {
      io.err(outcome.error);
      return EXIT.usage;
    }
  }
  if (!('ok' in audience && 'ok' in message && 'ok' in deploy && 'ok' in origin)) return EXIT.usage;
  // An option for another audience's report would be left out without a word.
  if (o.message !== undefined && audience.ok !== 'simple') {
    io.err(t('cli.errors.explain.message'));
    return EXIT.usage;
  }
  if (o.deploy !== undefined && audience.ok !== 'developer') {
    io.err(t('cli.errors.explain.deploy'));
    return EXIT.usage;
  }

  const { vendors } = await content(t.locale);
  const tools = pickTools(vendors, o.tool);
  if ('error' in tools) {
    io.err(toolErrorText(t, tools.error));
    return EXIT.usage;
  }
  const own = readOwnTools(t, o.ownTools);
  if ('error' in own) {
    io.err(own.error);
    return EXIT.usage;
  }
  // The message to IT and the change to make are about the tools: without them, there is nothing to ask for.
  if (Object.keys(tools.picked).length === 0 && own.ok.length === 0 && audience.ok !== 'security') {
    io.err(t('cli.errors.explain.noTools'));
    return EXIT.usage;
  }

  const input = await readPolicy({ text: o.policy, file: o.file, url: o.url, fallbackFile: o.configFile, fallbackUrl: o.configUrl }, io, t, t('cli.errors.explain.none'));
  if ('error' in input) {
    io.err(input.error);
    return EXIT.usage;
  }
  const { source } = input.ok;
  const read = partsOf(input.ok.text, source.kind === 'file' ? source.path : source.kind === 'stdin' ? '-' : undefined, t);
  if ('error' in read) {
    io.err(read.error);
    return EXIT.usage;
  }
  const { parts, config } = read.ok;
  const selections = [...selectionsOf(vendors, tools.picked), ...own.ok.map(ownToolSelection)];
  // A page's own address is what 'self' stands for there, and the site the message to IT is about.
  const self = pageOrigin(source, o.origin) ?? origin.ok;
  const site = o.origin ?? (source.kind === 'url' ? source.url : undefined);
  const out: string[] = config ? [config.title, ...config.notes.map((n) => `${MARK.warn} ${n}`)] : [];
  for (const part of parts) {
    // A configuration's parts each get their report, under the name `check` gives them.
    if (part.title) out.push('', `━━ ${part.title}`, ...part.notes.map((n) => `${MARK.warn} ${n}`), '');
    if (part.text === '') {
      out.push(t('config.noPolicy'));
      continue;
    }
    const analysis: Analysis = analyze(part.text, selections, self);
    if (analysis.parsed.policies.length === 0) {
      io.err(noPolicyText(t, analysis));
      return EXIT.usage;
    }
    // Mistakes in how the policy is written (a typo in a directive's name) aren't in the reports: said beside them,
    // on stderr, so that what is written stays the report alone.
    const mistakes = distinctIssues(analysis.parsed.issues).filter((i) => issueLevel(i) === 'check');
    if (mistakes.length > 0) {
      const label = (text: string) => t('cli.check.label', { label: t('issues.level.check'), text });
      io.err([...(part.title ? [part.title] : []), t('issues.title'), ...mistakes.map((i) => `  ${MARK.warn} ${label(issueText(t, i))}`), ''].join('\n'));
    }
    if (audience.ok === 'simple') out.push(itRequest(analysis, t, { format: message.ok, site, toolUrl: sitePage(t, '/') }));
    else if (audience.ok === 'developer') out.push(developerReport(analysis, t, deploy.ok));
    else out.push(securityReport(analysis, t));
  }
  io.out(out.join('\n'));
  // A report, not a check: `check` is what fails.
  return EXIT.ok;
}
