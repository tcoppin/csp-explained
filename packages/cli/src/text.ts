import { patchedPolicies, type SecurityFinding, type VendorCheck } from '@csp-explained/core';
import { distinctIssues, issueLevel, type Audience } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { findingText, headerName, issueText, policyDiff, riskText, risksToCheck, summaryLine, toolNote } from '@csp-explained/core/reports';
import type { CheckResult } from './check.ts';

type Tone = 'good' | 'warn' | 'bad';

/** Colours only add to the words and marks, which say the same thing without them. */
const COLOURS: Record<Tone | 'dim' | 'bold', [number, number]> = { good: [32, 39], warn: [33, 39], bad: [31, 39], dim: [2, 22], bold: [1, 22] };
const MARK: Record<Tone, string> = { good: '✓', warn: '!', bad: '✗' };

const TONE = { allowed: 'good', reported: 'warn', 'needs-nonce': 'warn', blocked: 'bad' } as const satisfies Record<VendorCheck['verdict'], Tone>;

/** The findings this voice lists: plain risks for everyone, all but notes for developers, everything for security. */
function shownFindings(findings: SecurityFinding[], audience: Audience): SecurityFinding[] {
  if (audience === 'simple') return risksToCheck(findings);
  return audience === 'security' ? findings : findings.filter((f) => f.level !== 'info');
}

/** The report `check` prints in the terminal: tools, things to check, security findings, the change to make, the result. */
export function textReport(result: CheckResult, t: Translate, audience: Audience, colour: boolean): string {
  const paint = (style: keyof typeof COLOURS, text: string) => (colour ? `\x1b[${COLOURS[style][0]}m${text}\x1b[${COLOURS[style][1]}m` : text);
  const marked = (tone: Tone, text: string) => paint(tone, `${MARK[tone]} ${text}`);
  const { analysis: a } = result;
  const out: string[] = [];
  const heading = (text: string) => out.push('', paint('bold', text));

  const reportOnly = a.parsed.policies.every((p) => p.reportOnly);
  if (reportOnly) out.push(paint('warn', t('report.reportOnly').replace(/`/g, '')));

  if (a.vendors.length > 0) {
    heading(t('cli.check.tools'));
    for (const v of a.vendors) {
      const tone = TONE[v.verdict];
      out.push(`  ${marked(tone, t('cli.check.label', { label: v.vendor.name, text: t(`cli.verdict.${v.verdict}`) }))}`);
      // The lines that decided, unless everything is allowed.
      if (v.verdict === 'allowed') continue;
      for (const r of v.results.filter((r) => r.verdict !== 'allowed')) {
        const check = (r.verdict === 'reported' ? r.reportOnly : r.checks).find((c) => c.match.verdict !== 'allowed');
        const directive = check?.match.directive?.name ?? check?.match.requested ?? '';
        const what = `${t(`resources.${r.requirement.type}`)} ${r.requirement.source}`;
        out.push(`      ${paint(TONE[r.verdict], t(`cli.requirement.${r.verdict}`, { what, directive }))}`);
      }
      if (v.verdict === 'needs-nonce') out.push(`      ${v.vendor.nonce?.how ?? t('report.needsNonceNoHow')}`);
    }
  }

  const issues = distinctIssues(a.parsed.issues).sort((x, y) => (issueLevel(x) === issueLevel(y) ? 0 : issueLevel(x) === 'check' ? -1 : 1));
  if (issues.length > 0) {
    heading(t('issues.title'));
    for (const i of issues) {
      const level = issueLevel(i);
      out.push(`  ${marked(level === 'check' ? 'warn' : 'good', t('cli.check.label', { label: t(`issues.level.${level}`), text: issueText(t, i) }))}`);
    }
  }

  heading(t('report.security.title'));
  out.push(`  ${summaryLine(t, a.findings)}`);
  const findings = shownFindings(a.findings, audience);
  const failing = new Set(result.failing);
  const findingLine = (f: SecurityFinding) => {
    const level = t(`report.security.level.${f.level}`) + (f.maybe ? ` (${t('report.security.maybe')})` : '');
    const where = [f.directive, f.value].filter(Boolean).join(' ');
    const policy = a.parsed.policies.length > 1 ? ` [${t('analyzer.policy', { index: f.policyIndex + 1 })}${f.reportOnly ? `, ${t('analyzer.reportOnlyShort')}` : ''}]` : '';
    const note = toolNote(t, f, a);
    const text = audience === 'simple' ? riskText(t, f, 'simple') : findingText(t, f);
    const tone: Tone = failing.has(f) ? 'bad' : f.level === 'info' ? 'good' : 'warn';
    return `  ${marked(tone, t('cli.check.label', { label: level, text: `${where}${policy}` }))}\n    ${text}${note ? ` ${note}` : ''}`;
  };
  if (a.findings.length === 0) out.push(`  ${t('report.security.noFindings')}`);
  else out.push(...findings.map(findingLine));

  if (a.patches.length > 0) {
    heading(t('cli.check.change'));
    out.push(...policyDiff(a).split('\n').map((line) => `  ${line.startsWith('+') ? paint('good', line) : line.startsWith('-') ? paint('bad', line) : line}`));
    out.push('', `  ${t('cli.check.label', { label: t('report.developer.full'), text: '' }).trimEnd()}`);
    for (const p of patchedPolicies(a)) out.push(`  ${headerName(p.reportOnly)}: ${p.text}`);
    const introduced = shownFindings(a.introducedFindings, audience);
    if (introduced.length > 0) {
      out.push('', `  ${t('cli.check.label', { label: t('report.security.introduced'), text: '' }).trimEnd()}`);
      out.push(...introduced.map(findingLine));
    }
  }

  out.push('', resultLine(result, t, paint));
  return `${out.join('\n').replace(/^\n/, '')}\n`;
}

function resultLine(result: CheckResult, t: Translate, paint: (style: 'good' | 'bad' | 'bold', text: string) => string): string {
  if (result.failOn === 'never') return paint('bold', t('cli.result.never'));
  if (result.passed) return paint('good', `${MARK.good} ${t('cli.result.passed', { level: t(`report.security.level.${result.failOn}`).toLowerCase() })}`);
  const reasons = [
    ...(result.blocked.length > 0 ? [t('cli.result.blocked', { count: result.blocked.length, tools: result.blocked.map((v) => v.vendor.name).join(', ') })] : []),
    ...(result.failing.length > 0 ? [t('cli.result.findings', { count: result.failing.length, level: t(`report.security.level.${result.failOn}`).toLowerCase() })] : []),
  ];
  const list = new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(reasons);
  return paint('bad', `${MARK.bad} ${t('cli.result.failed', { reasons: list })}`);
}
