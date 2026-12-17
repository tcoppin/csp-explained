import { comparisonOverview, overviewSentences, type Comparison } from '@csp-explained/core';
import { useT } from '../ui/i18n';

const TONE = { safer: 'ok', riskier: 'bad', mixed: 'warn', same: 'quiet' } as const;

/**
 * What the whole change comes to, before the detail: the risks it fixes and adds, then what to check. The words carry
 * the meaning; the border's colour repeats it.
 */
export function ChangeOverview({ comparison }: { comparison: Pick<Comparison, 'fixed' | 'introduced' | 'policies' | 'vendors'> }) {
  const t = useT();
  // Two policies the browser reads alike: the view below says so, and there is nothing to sum up.
  if (comparison.policies.every((p) => p.status === 'unchanged')) return null;
  const overview = comparisonOverview(comparison);
  const [first, ...rest] = overviewSentences(t, overview);
  return (
    <div class={`change-overview overview-${TONE[overview.security]}`}>
      <p class="overview-security">{first}</p>
      {rest.map((sentence) => (
        <p key={sentence}>{sentence}</p>
      ))}
    </div>
  );
}
