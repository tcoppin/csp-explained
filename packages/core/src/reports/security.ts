import type { Translate } from '../i18n/translator.ts';
import { toolsNeeding, type Analysis } from '../analysis.ts';
import type { Audience } from '../csp/model.ts';
import { findingKey, type SecurityFinding } from '../csp/security.ts';

export function countByLevel(findings: SecurityFinding[]) {
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.level]++;
  return counts;
}

/**
 * "2 high, 1 medium, 0 low findings", with the informational notes when there are some. Each count is a message of its
 * own: a plural form follows one number, and "1 moyen" isn't "2 moyens".
 */
export function summaryLine(t: Translate, findings: SecurityFinding[]): string {
  const { info, ...counts } = countByLevel(findings);
  const levels = Object.fromEntries(Object.entries(counts).map(([level, count]) => [level, t(`report.security.count.${level}`, { count })]));
  return t(info > 0 ? 'report.security.summaryNotes' : 'report.security.summary', { ...levels, info });
}

/**
 * Whether the security review suggests a strict policy (nonces or hashes with 'strict-dynamic'): only while none of
 * the policies uses 'strict-dynamic' yet.
 */
export function suggestsStrictPolicy(a: Pick<Analysis, 'parsed'>): boolean {
  return !a.parsed.policies.some((p) => p.directives.some((d) => d.values.some((v) => v.kind === 'keyword' && v.value === "'strict-dynamic'")));
}

/**
 * Where a finding is, as the reports name it (`script-src 'unsafe-inline'`): empty for one about the whole policy
 * (`check-failed`), which then has no place to show.
 */
export function findingPlace(f: Pick<SecurityFinding, 'directive' | 'value'>): string {
  return f.directive ? [f.directive, f.value].filter(Boolean).join(' ') : '';
}

/** Our explanation of a finding, or the evaluator's English one for a kind we don't know yet. */
export function findingText(t: Translate, f: SecurityFinding): string {
  const key = `findings.${findingKey(f)}`;
  return t.has(key) ? t(key, { directive: f.directive, value: f.value ?? '' }) : f.description;
}

/** A finding as "Things to check" says it: in plain words for everyone, as the security review says it otherwise. */
export function riskText(t: Translate, f: SecurityFinding, audience: Audience): string {
  const key = `risks.${findingKey(f)}`;
  return audience === 'simple' && t.has(key) ? t(key, { directive: f.directive, value: f.value ?? '' }) : findingText(t, f);
}

/**
 * When picked tools ask for the flagged value: which ones, and whether a nonce would remove the risk for those that
 * support it ("Your tools need it: Google Tag Manager. A nonce removes this risk and works with Google Tag Manager.").
 */
export function toolNote(t: Translate, f: SecurityFinding, a: Pick<Analysis, 'vendors' | 'origin'>): string | undefined {
  const tools = toolsNeeding(f, a.vendors, a.origin);
  if (tools.length === 0) return undefined;
  const list = (names: string[]) => new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(names);
  const withNonce = tools.filter((v) => v.nonce?.supported);
  const needed = t('report.security.neededBy', { tools: list(tools.map((v) => v.name)) });
  return withNonce.length > 0 ? `${needed} ${t('report.security.nonceWay', { tools: list(withNonce.map((v) => v.name)) })}` : needed;
}

const SYNTAX = new Set(['unknown-directive', 'missing-semicolon', 'invalid-keyword']);

/**
 * A finding about how the policy is written (a directive's name, a missing semicolon, a keyword without quotes): our
 * parser's issues ("Things to check") already say it, in their own words. Only the full security review repeats it.
 */
export const isSyntaxFinding = (f: Pick<SecurityFinding, 'id'>) => SYNTAX.has(f.id);

/**
 * The findings "Things to check" lists, high first, once per kind of risk (two policies with the same weakness are
 * one thing to fix): high and medium ones, except possible medium ones ('self' or a host that might serve risky
 * files), which only the security review lists, unless the value is one shown as risky ('unsafe-eval').
 */
export function risksToCheck(findings: SecurityFinding[]): SecurityFinding[] {
  const seen = new Set<string>();
  const shown = (f: SecurityFinding) =>
    f.level === 'high' || (f.level === 'medium' && !SYNTAX.has(f.id) && (!f.maybe || (f.value ?? '').startsWith("'unsafe-")));
  return findings
    .filter((f) => {
      const key = `${findingKey(f)}|${f.directive}|${f.value ?? ''}`;
      if (!shown(f) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'high' ? -1 : 1));
}

function line(f: SecurityFinding, t: Translate, multiplePolicies: boolean, a: Analysis): string {
  const level = t(`report.security.level.${f.level}`) + (f.maybe ? ` (${t('report.security.maybe')})` : '');
  const where = findingPlace(f);
  const policy = multiplePolicies
    ? ` [${t('analyzer.policy', { index: f.policyIndex + 1 })}${f.reportOnly ? `, ${t('analyzer.reportOnlyShort')}` : ''}]`
    : '';
  const note = toolNote(t, f, a);
  return `- **${level}**${where ? ` \`${where}\`` : ''}${policy}: ${findingText(t, f)}${note ? ` ${note}` : ''}`;
}

/** Markdown review: findings in the current policy and those the proposed change would add. */
/** Every analysed policy is report-only: nothing is blocked yet, and the reports say so first. */
export const allReportOnly = (a: Pick<Analysis, 'parsed'>) => a.parsed.policies.length > 0 && a.parsed.policies.every((p) => p.reportOnly);

export function securityReport(a: Analysis, t: Translate): string {
  const multiple = a.parsed.policies.length > 1;
  const out: string[] = [`## ${t('report.security.title')}`, '', summaryLine(t, a.findings), ''];
  if (allReportOnly(a)) out.push(`> ${t('report.reportOnly')}`, '');
  if (a.parsed.policies.filter((p) => !p.reportOnly).length > 1) out.push(`> ${t('report.security.multiplePolicies')}`, '');

  // What the policy has today first, then what the proposed change would add to it.
  out.push(`### ${t('report.security.current')}`, '');
  if (a.findings.length === 0) out.push(t('report.security.noFindings'));
  else out.push(...a.findings.map((f) => line(f, t, multiple, a)));

  if (a.vendors.length > 0) {
    out.push('', `### ${t('report.security.introduced')}`, '');
    if (a.introducedFindings.length === 0) out.push(t('report.security.noneIntroduced'));
    else out.push(...a.introducedFindings.map((f) => line(f, t, multiple, a)));
  }

  if (suggestsStrictPolicy(a)) out.push('', `> ${t('report.security.strictHint')}`);
  out.push('', `_${t('report.security.attribution')}_`);
  return out.join('\n');
}
