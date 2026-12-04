import { relative, resolve } from 'node:path';
import { analyze, DEFAULT_ORIGIN, selectionsOf, type Analysis, type SecurityFinding, type VendorCheck } from '@csp-explained/core';
import { placeInput, readConfigFile, type Audience } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import type { ContentSource } from './content.ts';
import { EXIT, type Io } from './io.ts';
import { pickTools } from './selection.ts';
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

/** Where the policy came from: SARIF needs a file to point at. */
export type PolicySource = { kind: 'text' } | { kind: 'stdin' } | { kind: 'file'; path: string };

export interface CheckResult {
  analysis: Analysis;
  source: PolicySource;
  failOn: FailOn;
  /** Tools the enforced policies block. A tool that needs the page's nonce, or is only reported, doesn't fail. */
  blocked: VendorCheck[];
  /** Findings at `failOn` or above, in the policies as they are (not in the change proposed for the tools). */
  failing: SecurityFinding[];
  passed: boolean;
}

const RANK = { high: 0, medium: 1, low: 2, info: 3 } as const;

/** What fails, for `--fail-on`: blocked tools and findings at that level or above; nothing at all with `never`. */
export function evaluate(analysis: Analysis, source: PolicySource, failOn: FailOn): CheckResult {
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
  tool: string[];
  origin?: string;
  failOn?: string;
  audience?: string;
  format?: string;
}

type Outcome<T> = { ok: T } | { error: string };

const choice = <T extends string>(t: Translate, option: string, value: string | undefined, choices: readonly T[], fallback: T): Outcome<T> =>
  value === undefined || choices.includes(value as T)
    ? { ok: (value as T | undefined) ?? fallback }
    : { error: t('cli.errors.choice', { option, value, choices: choices.join(', ') }) };

/** The policy's text: given on the command line, in a file, or piped in. */
function readPolicyFile(path: string, io: Io, t: Translate): Outcome<{ text: string; source: PolicySource }> {
  try {
    return { ok: { text: io.readFile(resolve(io.cwd, path)), source: { kind: 'file', path } } };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { error: t(code === 'ENOENT' ? 'cli.errors.noFile' : 'cli.errors.file', { path, detail: e instanceof Error ? e.message : String(e) }) };
  }
}

/**
 * The policy's text: given on the command line, in a file, piped in, or the config file's `file`, in that order.
 * Empty piped input counts as none: CI runners give commands an empty input that isn't a terminal.
 */
async function readPolicy(o: CheckOptions, io: Io, t: Translate): Promise<Outcome<{ text: string; source: PolicySource }>> {
  if (o.policy !== undefined && o.file !== undefined) return { error: t('cli.errors.twoPolicies') };
  if (o.policy !== undefined) return { ok: { text: o.policy, source: { kind: 'text' } } };
  if (o.file !== undefined) return readPolicyFile(o.file, io, t);
  const piped = await io.stdin();
  if (piped !== undefined && piped.trim() !== '') return { ok: { text: piped, source: { kind: 'stdin' } } };
  if (o.configFile !== undefined) return readPolicyFile(o.configFile, io, t);
  return { error: t('cli.errors.noPolicy') };
}

/** `--origin`: the site's own address, for `'self'`. */
function readOrigin(t: Translate, typed: string | undefined): Outcome<string> {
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
function noPolicyText(t: Translate, analysis: Analysis): string {
  if (analysis.parsed.issues.some((i) => i.code === 'no-policy-found')) {
    // A redirect usually sends no policy: the page it leads to does.
    const redirect = /^\s*HTTP\/[\d.]+\s+3\d\d\b/i.test(analysis.parsed.input) && /^\s*location\s*:/im.test(analysis.parsed.input);
    return t(redirect ? 'cli.errors.noPolicyRedirect' : 'cli.errors.noPolicyFound');
  }
  const violation = analysis.parsed.issues.find((i) => i.code === 'violation-message');
  if (!violation) return t('cli.errors.emptyInput');
  return violation.directive ? t('cli.errors.violation', { directive: violation.directive }) : t('cli.errors.violationUnnamed');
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
    const { code, vars } = tools.error;
    io.err(t(`cli.errors.tool.${code}${code === 'unknown' && !vars.close ? 'Alone' : ''}`, vars));
    return EXIT.usage;
  }
  const policy = await readPolicy(o, io, t);
  if ('error' in policy) {
    io.err(policy.error);
    return EXIT.usage;
  }
  if (!('ok' in failOn && 'ok' in audience && 'ok' in format && 'ok' in origin)) return EXIT.usage;

  // Code scanning shows each result in a file: SARIF needs one.
  const { source } = policy.ok;
  if (format.ok === 'sarif' && source.kind !== 'file') {
    io.err(t('cli.errors.sarifFile'));
    return EXIT.usage;
  }

  const selections = selectionsOf(vendors, tools.picked);
  const sarifPath = source.kind === 'file' ? relative(io.cwd, resolve(io.cwd, source.path)) : '';

  // A server's or a host's configuration (nginx, Apache, _headers, vercel.json): each part of the site on its own.
  const config = source.kind === 'text' ? undefined : readConfigFile(policy.ok.text, source.kind === 'file' ? source.path : undefined);
  if (config) {
    const name = source.kind === 'file' ? source.path : '-';
    if (config.places.length === 0) {
      io.err(t('cli.config.noPlaces', { file: name, format: t(`config.formats.${config.format}`) }));
      return EXIT.usage;
    }
    const file = fileCheck(config, name, failOn.ok, t, (place) => {
      const result = evaluate(analyze(placeInput(place), selections, origin.ok), source, failOn.ok);
      return { result, view: checkView(result, t, audience.ok) };
    });
    if (format.ok === 'json') io.out(placesJson(file, origin.ok, t, audience.ok));
    else if (format.ok === 'markdown') io.out(placesMarkdown(file, t, version));
    else if (format.ok === 'sarif') {
      const lineStart = (line: number) => policy.ok.text.split('\n').slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0);
      const units = file.places.flatMap((p) => (p.checked ? [{ ...p.checked, from: lineStart(p.place.headers[0]!.line), key: p.place.scope.join(' › ') }] : []));
      io.out(sarifReport(units, t, audience.ok, version, policy.ok.text, sarifPath));
    } else io.out(placesText(file, t, io.colour));
    return file.passed ? EXIT.ok : EXIT.failed;
  }

  const analysis = analyze(policy.ok.text, selections, origin.ok);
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
