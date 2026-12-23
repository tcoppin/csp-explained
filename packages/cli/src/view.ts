import { patchedPolicies, type SecurityFinding, type VendorCheck } from '@csp-explained/core';
import { distinctIssues, issueLevel, shownVerdict, type Audience, type ParseIssue } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { findingPlace, findingWords, headerName, isSyntaxFinding, issueText, policyDiff, shownFindings, summaryLine, toolDirective, toolNonceText, toolVerdictText, type Tone } from '@csp-explained/core/reports';
import type { CheckResult } from './check.ts';

export const VERDICT_TONE = { allowed: 'good', reported: 'warn', 'needs-nonce': 'warn', blocked: 'bad' } as const satisfies Record<VendorCheck['verdict'], Tone>;

export interface FindingView {
  finding: SecurityFinding;
  /** "High (possible)". */
  level: string;
  /** The directive and value: `script-src 'unsafe-inline'`. */
  where: string;
  /** Which policy, when there are several: "Policy 2, report-only". */
  policy?: string;
  text: string;
  tone: Tone;
}

export interface ToolView {
  check: VendorCheck;
  verdict: string;
  tone: Tone;
  /** What isn't allowed, one line each (none when the tool works): the resource, its address and the rule that decided. */
  lines: { resource: string; source: string; directive: string; verdict: Exclude<VendorCheck['verdict'], 'allowed'>; text: string; tone: Tone }[];
  /** How to pass the nonce on, when the tool needs it. */
  nonce?: string;
}

/** What `check` says, in the chosen language and voice, before it is written as text, Markdown or JSON. */
export interface CheckView {
  reportOnly?: string;
  tools: ToolView[];
  issues: { issue: ParseIssue; level: string; text: string; tone: Tone }[];
  summary: string;
  noFindings?: string;
  findings: FindingView[];
  change?: { diff: string; policies: { header: string; text: string }[]; introduced: FindingView[] };
  result: { text: string; tone: Tone | 'never' };
}

/** How each finding is said, in this voice. */
export function findingViewer(result: CheckResult, t: Translate, audience: Audience): (f: SecurityFinding) => FindingView {
  const { analysis: a } = result;
  const failing = new Set(result.failing);
  const several = a.parsed.policies.length > 1;
  return (f) => {
    return {
      finding: f,
      level: t(`report.security.level.${f.level}`) + (f.maybe ? ` (${t('report.security.maybe')})` : ''),
      where: findingPlace(f),
      ...(several && { policy: t('analyzer.policy', { index: f.policyIndex + 1 }) + (f.reportOnly ? `, ${t('analyzer.reportOnlyShort')}` : '') }),
      text: findingWords(t, f, a, audience),
      tone: failing.has(f) ? 'bad' : f.level === 'info' ? 'good' : 'warn',
    };
  };
}

export function checkView(result: CheckResult, t: Translate, audience: Audience): CheckView {
  const { analysis: a } = result;
  const findingView = findingViewer(result, t, audience);
  const failing = new Set(result.failing);
  // The count says what the list holds: a mistake in how the policy is written is counted where it is listed.
  const counted = audience === 'security' ? a.findings : a.findings.filter((f) => !isSyntaxFinding(f) || failing.has(f));

  const tools = a.vendors.map((v): ToolView => ({
    check: v,
    verdict: toolVerdictText(t, v),
    tone: VERDICT_TONE[shownVerdict(v)],
    lines: v.results
      .filter((r) => shownVerdict(r) !== 'allowed')
      .map((r) => {
        const verdict = shownVerdict(r) as Exclude<VendorCheck['verdict'], 'allowed'>;
        const directive = toolDirective(r) ?? '';
        const resource = t(`resources.${r.requirement.type}`);
        const { source } = r.requirement;
        return { resource, source, directive, verdict, text: t(`report.requirement.${verdict}`, { what: `${resource} ${source}`, directive }), tone: VERDICT_TONE[verdict] };
        }),
    nonce: toolNonceText(t, v),
  }));

  const issues = distinctIssues(a.parsed.issues)
    .sort((x, y) => (issueLevel(x) === issueLevel(y) ? 0 : issueLevel(x) === 'check' ? -1 : 1))
    .map((issue) => {
      const level = issueLevel(issue);
      return { issue, level: t(`issues.level.${level}`), text: issueText(t, issue), tone: level === 'check' ? ('warn' as const) : ('good' as const) };
    });

  const change =
    a.patches.length > 0
      ? {
          diff: policyDiff(a),
          policies: patchedPolicies(a).map((p) => ({ header: headerName(p.reportOnly), text: p.text })),
          introduced: shownFindings(a.introducedFindings, audience).map(findingView),
        }
      : undefined;

  return {
    ...(a.parsed.policies.every((p) => p.reportOnly) && { reportOnly: t('report.reportOnly') }),
    tools,
    issues,
    summary: summaryLine(t, counted),
    ...(counted.length === 0 && { noFindings: t('report.security.noFindings') }),
    findings: shownFindings(a.findings, audience, failing).map(findingView),
    ...(change && { change }),
    result: resultOf(result, t),
  };
}

/** The last line: passed, or what failed. Also said once for all the places of a configuration file. */
export function resultOf(result: Pick<CheckResult, 'failOn' | 'passed' | 'blocked' | 'failing'>, t: Translate): CheckView['result'] {
  if (result.failOn === 'never') return { text: t('cli.result.never'), tone: 'never' };
  const level = t(`report.security.level.${result.failOn}`).toLowerCase();
  if (result.passed) return { text: t('cli.result.passed', { level }), tone: 'good' };
  const reasons = [
    ...(result.blocked.length > 0 ? [t('cli.result.blocked', { count: result.blocked.length, tools: result.blocked.map((v) => v.vendor.name).join(', ') })] : []),
    ...(result.failing.length > 0 ? [t('cli.result.findings', { count: result.failing.length, level })] : []),
  ];
  return { text: t('cli.result.failed', { reasons: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(reasons) }), tone: 'bad' };
}
