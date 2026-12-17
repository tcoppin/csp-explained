import { riskOf, type SecurityFinding } from '@csp-explained/core';
import { useT } from '../ui/i18n';
import './risk-tag.css';

/**
 * What the policy allows is shown as a plain fact; this tag says when the security review found a risk in it. Only
 * findings make one: a fact the review says nothing about stays plain. `has`: the policy has the risk; `fixes` and
 * `adds`: a change removes or brings it.
 */
export function RiskTag({ findings, kind }: { findings: SecurityFinding[]; kind: 'has' | 'fixes' | 'adds' }) {
  const t = useT();
  const risk = riskOf(findings);
  if (!risk) return null;
  const tone = kind === 'fixes' ? 'ok' : risk === 'high' ? 'bad' : 'warn';
  return <span class={`risk-tag risk-${tone}`}>{t(`riskTag.${kind}.${risk}`)}</span>;
}

/** A change holds back something the page could do: pages that rely on it should be checked. */
export function MayBreakTag() {
  const t = useT();
  return <span class="risk-tag risk-warn">{t('riskTag.mayBreak')}</span>;
}
