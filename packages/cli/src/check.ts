import { relative, resolve } from 'node:path';
import { analyze, DEFAULT_ORIGIN, ownToolSelection, selectionsOf, type Analysis, type SecurityFinding, type VendorCheck } from '@csp-explained/core';
import { placeInput, readConfigFile, type Audience } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import type { ContentSource } from './content.ts';
import { choice, pageNotes, pageOrigin, readInput, type Given, type Outcome, type Source } from './input.ts';
import { EXIT, type Io } from './io.ts';
import { pickTools, readOwnTools, toolErrorText } from './selection.ts';
import type { OwnTool } from './config.ts';
import { jsonReport, placesJson } from './json.ts';
import { markdownReport } from './markdown.ts';
import { fileCheck, placesMarkdown, placesText } from './places.ts';
import { sarifReport } from './sarif.ts';
import { textReport } from './text.ts';
import { checkView } from './view.ts';

export const FAIL_LEVELS = ['high', 'medium', 'low', 'never'] as const;
export type FailOn = (typeof FAIL_LEVELS)[number];
export const AUDIENCES = ['developer', 'simple', 'security'] as const satisfies readonly Audience[];
export const FORMATS = ['text', 'json', 'markdown', 'sarif'] as const;

export interface CheckResult {
  analysis: Analysis;
  source: Source;
  failOn: FailOn;
  /** Tools the enforced policies block. A tool that needs the page's nonce, or is only reported, doesn't fail. */
  blocked: VendorCheck[];
  /** Findings at `failOn` or above, in the policies as they are (not in the change proposed for the tools). */
  failing: SecurityFinding[];
  passed: boolean;
}

const RANK = { high: 0, medium: 1, low: 2, info: 3 } as const;

/** What fails, for `--fail-on`: blocked tools and findings at that level or above; nothing at all with `never`. */
export function evaluate(analysis: Analysis, source: Source, failOn: FailOn): CheckResult {
  const blocked = failOn === 'never' ? [] : analysis.vendors.filter((v) => v.verdict === 'blocked');
  const failing = failOn === 'never' ? [] : analysis.findings.filter((f) => RANK[f.level] <= RANK[failOn]);
  return { analysis, source, failOn, blocked, failing, passed: blocked.length === 0 && failing.length === 0 };
}

/** The options of `check` once read, from the command line (and, later, a config file). */
export interface CheckOptions {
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
  failOn?: string;
  audience?: string;
  format?: string;
}

/** `--origin`: the site's own address, for `'self'`. */
export function readOrigin(t: Translate, typed: string | undefined): Outcome<string> {
  if (typed === undefined) return { ok: DEFAULT_ORIGIN };
  try {
    const url = new URL(typed);
    if (url.protocol === 'https:' || url.protocol === 'http:') return { ok: url.origin };
  } catch {
    // Said below.
  }
  return { error: t('cli.errors.origin', { origin: typed }) };
}

/** Why there is nothing to check: an error message pasted instead of the policy, or no directive at all. */
export function noPolicyText(t: Translate, analysis: Pick<Analysis, 'parsed'>): string {
  if (analysis.parsed.issues.some((i) => i.code === 'no-policy-found')) {
    if (analysis.parsed.issues.some((i) => i.code === 'html-without-policy')) return t('cli.errors.noPolicyHtml');
    // A redirect usually sends no policy: the page it leads to does.
    const redirect = /^\s*HTTP\/[\d.]+\s+3\d\d\b/i.test(analysis.parsed.input) && /^\s*location\s*:/im.test(analysis.parsed.input);
    return t(redirect ? 'cli.errors.noPolicyRedirect' : 'cli.errors.noPolicyFound');
  }
  const violation = analysis.parsed.issues.find((i) => i.code === 'violation-message');
  if (!violation) return t('cli.errors.emptyInput');
  return violation.directive ? t('cli.errors.violation', { directive: violation.directive }) : t('cli.errors.violationUnnamed');
}

/**
 * The policy, as `check` and `explain` read it. From a page, what was noticed about it goes to stderr, and a page
 * without a policy is said here: its text is empty, which the parser would take for a policy without directives.
 */
export async function readPolicy(given: Given, io: Io, t: Translate, none: string): Promise<Outcome<{ text: string; source: Source }>> {
  const policy = await readInput(given, io, t, { twice: t('cli.errors.twoPolicies'), none });
  if ('error' in policy || policy.ok.source.kind !== 'url') return policy;
  const { source } = policy.ok;
  const notes = pageNotes(source, t);
  if (notes.length > 0) io.err(notes.join('\n'));
  if (policy.ok.text.trim() === '') return { error: t('cli.errors.noPolicyUrl', { url: source.final }) };
  return policy;
}

/** `csp-explained check`: prints what it found, and gives the exit code. */
export async function runCheck(o: CheckOptions, io: Io, t: Translate, content: ContentSource, version: string): Promise<number> {
  const failOn = choice(t, '--fail-on', o.failOn, FAIL_LEVELS, 'high');
  const audience = choice(t, '--audience', o.audience, AUDIENCES, 'developer');
  const format = choice(t, '--format', o.format, FORMATS, 'text');
  const origin = readOrigin(t, o.origin);
  const { vendors } = await content(t.locale);
  const tools = pickTools(vendors, o.tool);
  for (const outcome of [failOn, audience, format, origin]) {
    if ('error' in outcome) {
      io.err(outcome.error);
      return EXIT.usage;
    }
  }
  if ('error' in tools) {
    io.err(toolErrorText(t, tools.error));
    return EXIT.usage;
  }
  const own = readOwnTools(t, o.ownTools);
  if ('error' in own) {
    io.err(own.error);
    return EXIT.usage;
  }
  const policy = await readPolicy({ text: o.policy, file: o.file, url: o.url, fallbackFile: o.configFile, fallbackUrl: o.configUrl }, io, t, t('cli.errors.noPolicy'));
  if ('error' in policy) {
    io.err(policy.error);
    return EXIT.usage;
  }
  if (!('ok' in failOn && 'ok' in audience && 'ok' in format && 'ok' in origin)) return EXIT.usage;
  // A page's own address is what 'self' stands for there, unless --origin says otherwise.
  const self = pageOrigin(policy.ok.source, o.origin) ?? origin.ok;

  // Code scanning shows each result in a file: SARIF needs one.
  const { source } = policy.ok;
  if (format.ok === 'sarif' && source.kind !== 'file') {
    io.err(t('cli.errors.sarifFile'));
    return EXIT.usage;
  }

  const selections = [...selectionsOf(vendors, tools.picked), ...own.ok.map(ownToolSelection)];
  const sarifPath = source.kind === 'file' ? relative(io.cwd, resolve(io.cwd, source.path)) : '';

  // A server's or a host's configuration (nginx, Apache, _headers, vercel.json): each part of the site on its own.
  const config = source.kind === 'text' || source.kind === 'url' ? undefined : readConfigFile(policy.ok.text, source.kind === 'file' ? source.path : undefined);
  if (config) {
    const name = source.kind === 'file' ? source.path : '-';
    if (config.places.length === 0) {
      io.err(t('cli.config.noPlaces', { file: name, format: t(`config.formats.${config.format}`) }));
      return EXIT.usage;
    }
    const file = fileCheck(config, name, failOn.ok, t, (place) => {
      const result = evaluate(analyze(placeInput(place), selections, self), source, failOn.ok);
      return { result, view: checkView(result, t, audience.ok) };
    });
    if (format.ok === 'json') io.out(placesJson(file, self, t, audience.ok));
    else if (format.ok === 'markdown') io.out(placesMarkdown(file, t, version));
    else if (format.ok === 'sarif') {
      const lineStart = (line: number) => policy.ok.text.split('\n').slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0);
      const units = file.places.flatMap((p) => (p.checked ? [{ ...p.checked, from: lineStart(p.place.headers[0]!.line), key: p.place.scope.join(' › ') }] : []));
      io.out(sarifReport(units, t, audience.ok, version, policy.ok.text, sarifPath));
    } else io.out(placesText(file, t, io.colour));
    return file.passed ? EXIT.ok : EXIT.failed;
  }

  const analysis = analyze(policy.ok.text, selections, self);
  if (analysis.parsed.policies.length === 0) {
    io.err(noPolicyText(t, analysis));
    return EXIT.usage;
  }
  const result = evaluate(analysis, policy.ok.source, failOn.ok);
  const view = checkView(result, t, audience.ok);
  if (format.ok === 'json') io.out(jsonReport(result, view, t, audience.ok));
  else if (format.ok === 'markdown') io.out(markdownReport(view, t, version));
  else if (format.ok === 'sarif' && source.kind === 'file') io.out(sarifReport([{ result, view }], t, audience.ok, version, policy.ok.text, sarifPath));
  else io.out(textReport(view, t, io.colour));
  return result.passed ? EXIT.ok : EXIT.failed;
}
