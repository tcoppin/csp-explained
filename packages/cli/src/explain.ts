import { analyze, selectionsOf, type Analysis } from '@csp-explained/core';
import { distinctIssues, issueLevel, placeInput, readConfigFile } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { developerReport, issueText, itRequest, securityReport, TARGETS, type MessageFormat, type Target } from '@csp-explained/core/reports';
import { AUDIENCES, noPolicyText, readOrigin, readPolicy } from './check.ts';
import type { ContentSource } from './content.ts';
import { choice, pageOrigin, type Outcome } from './input.ts';
import { EXIT, type Io } from './io.ts';
import { pickTools, toolErrorText } from './selection.ts';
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
  origin?: string;
  audience?: string;
  message?: string;
  deploy?: string;
}

/**
 * The policy to explain: the text as it is, or the one policy a server's or a host's configuration sets. A file that
 * sets several, for different parts of the site, is for `check`, which reads each part on its own.
 */
export function onePolicy(text: string, path: string | undefined, t: Translate, command = 'explain'): Outcome<string> {
  const config = readConfigFile(text, path);
  if (!config) return { ok: text };
  const file = path ?? '-';
  if (config.places.length === 0) return { error: t('cli.config.noPlaces', { file, format: t(`config.formats.${config.format}`) }) };
  if (config.places.length > 1) return { error: t('cli.errors.explain.places', { file, count: config.places.length, command }) };
  return { ok: placeInput(config.places[0]!) };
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
  // The message to IT and the change to make are about the tools: without them, there is nothing to ask for.
  if (Object.keys(tools.picked).length === 0 && audience.ok !== 'security') {
    io.err(t('cli.errors.explain.noTools'));
    return EXIT.usage;
  }

  const input = await readPolicy({ text: o.policy, file: o.file, url: o.url, fallbackFile: o.configFile, fallbackUrl: o.configUrl }, io, t, t('cli.errors.explain.none'));
  if ('error' in input) {
    io.err(input.error);
    return EXIT.usage;
  }
  const { source } = input.ok;
  const policy = source.kind === 'text' || source.kind === 'url' ? { ok: input.ok.text } : onePolicy(input.ok.text, source.kind === 'file' ? source.path : undefined, t);
  if ('error' in policy) {
    io.err(policy.error);
    return EXIT.usage;
  }

  // A page's own address is what 'self' stands for there, and the site the message to IT is about.
  const analysis: Analysis = analyze(policy.ok, selectionsOf(vendors, tools.picked), pageOrigin(source, o.origin) ?? origin.ok);
  if (analysis.parsed.policies.length === 0) {
    io.err(noPolicyText(t, analysis));
    return EXIT.usage;
  }
  // Mistakes in how the policy is written (a typo in a directive's name) aren't in the reports: said beside them, on
  // stderr, so that what is written stays the report alone.
  const mistakes = distinctIssues(analysis.parsed.issues).filter((i) => issueLevel(i) === 'check');
  if (mistakes.length > 0) {
    const label = (text: string) => t('cli.check.label', { label: t('issues.level.check'), text });
    io.err([t('issues.title'), ...mistakes.map((i) => `  ${MARK.warn} ${label(issueText(t, i))}`), ''].join('\n'));
  }
  if (audience.ok === 'simple') io.out(itRequest(analysis, t, { format: message.ok, site: o.origin ?? (source.kind === 'url' ? source.url : undefined), toolUrl: sitePage(t, '/') }));
  else if (audience.ok === 'developer') io.out(developerReport(analysis, t, deploy.ok));
  else io.out(securityReport(analysis, t));
  // A report, not a check: `check` is what fails.
  return EXIT.ok;
}
