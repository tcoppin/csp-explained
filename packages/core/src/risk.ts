import { trendOf, type Comparison } from './comparison.ts';
import type { ResourceType } from './csp/directives.ts';
import { changeSummary, type EffectiveChange, type PolicyDiff } from './csp/diff.ts';
import { checkResource } from './csp/matcher.ts';
import type { Policy } from './csp/model.ts';
import { classify } from './csp/parser.ts';
import type { SecurityFinding } from './csp/security.ts';
import type { Translate } from './i18n/translator.ts';

/**
 * What a policy allows or blocks is a fact, and the site shows it as one. Whether that is risky comes from the
 * security review: these functions say which findings belong beside which fact, so a risk is only ever shown where
 * the review found one.
 */

/** How a group of findings reads as one tag: the worst sure finding, or `possible` when the review isn't sure. */
export type FindingRisk = 'high' | 'medium' | 'possible';

/** The tag for a group of findings, if any: low findings (stricter set-ups) and notes get none. */
export function riskOf(findings: SecurityFinding[]): FindingRisk | undefined {
  const counted = findings.filter((f) => f.level === 'high' || f.level === 'medium');
  if (counted.some((f) => f.level === 'high' && !f.maybe)) return 'high';
  if (counted.some((f) => f.level === 'medium' && !f.maybe)) return 'medium';
  return counted.length > 0 ? 'possible' : undefined;
}

/** The findings of one policy about the value that lets the page do `type` (run inline code, eval…), if it may. */
export function behaviourFindings(findings: SecurityFinding[], policy: Policy | undefined, policyIndex: number | undefined, type: ResourceType, origin: string): SecurityFinding[] {
  if (!policy) return [];
  const r = checkResource(policy, type, undefined, origin);
  if (r.verdict !== 'allowed' || !r.directive || !r.matchedBy) return [];
  const { directive, matchedBy } = r;
  return findings.filter((f) => f.policyIndex === policyIndex && f.directive === directive.name && f.value === matchedBy.raw);
}

export interface ChangeRisk {
  /** By source as written: findings of the before policy that went with a removed source. */
  fixed: Record<string, SecurityFinding[]>;
  /** By source as written: findings of the after policy that come with an added source. */
  introduced: Record<string, SecurityFinding[]>;
  /** Findings about a nonce the after policy brings (too short, reused…). */
  nonce: SecurityFinding[];
  /** Inline code or eval: findings about what allowed it before and no longer does, and about what allows it now. */
  verdictFixed: SecurityFinding[];
  verdictIntroduced: SecurityFinding[];
  /** What the page could do before is held back now: pages that rely on it should be checked. */
  mayBreak: boolean;
}

/**
 * The findings each change fixes or brings, in the order given (the order the changes are shown). A source's finding
 * goes with the first change that lists it: `'self'` leaving script-src is one finding, even when workers follow
 * script-src too.
 */
export function changeRisks(comparison: Pick<Comparison, 'fixed' | 'introduced' | 'origin'>, pair: PolicyDiff, changes: EffectiveChange[]): ChangeRisk[] {
  const shown = new Set<SecurityFinding>();
  const take = (list: SecurityFinding[], policyIndex: number | undefined, directive: string | undefined, value: (v: string) => boolean) => {
    const found = list.filter((f) => !shown.has(f) && f.policyIndex === policyIndex && f.directive === directive && f.value !== undefined && value(f.value));
    found.forEach((f) => shown.add(f));
    return found;
  };
  return changes.map((change) => {
    const risk: ChangeRisk = { fixed: {}, introduced: {}, nonce: [], verdictFixed: [], verdictIntroduced: [], mayBreak: false };
    if (change.kind === 'verdict') {
      risk.verdictFixed = behaviourFindings(comparison.fixed, pair.before, pair.beforeIndex, change.type, comparison.origin);
      risk.verdictIntroduced = behaviourFindings(comparison.introduced, pair.after, pair.afterIndex, change.type, comparison.origin);
      risk.mayBreak = trendOf(change.verdictBefore, change.verdictAfter) === 'worse';
      return risk;
    }
    for (const raw of [...change.removed, ...(change.hashesRemoved ?? [])]) {
      const found = take(comparison.fixed, pair.beforeIndex, change.before, (v) => v === raw);
      if (found.length > 0) risk.fixed[raw] = found;
    }
    for (const raw of [...change.added, ...(change.hashesAdded ?? [])]) {
      const found = take(comparison.introduced, pair.afterIndex, change.after, (v) => v === raw);
      if (found.length > 0) risk.introduced[raw] = found;
    }
    if (change.nonce === 'added') risk.nonce = take(comparison.introduced, pair.afterIndex, change.after, (v) => v.startsWith("'nonce-"));
    return risk;
  });
}

/** What a comparison comes to, in one look: the risks it fixes and adds, and what to check it doesn't break. */
export interface ComparisonOverview {
  /** Counted as the tags count them: each finding once, notes and stricter set-ups left out. */
  fixed: Record<FindingRisk, number>;
  introduced: Record<FindingRisk, number>;
  /** `safer`: fixes risks and adds none; `riskier`: the other way round; `mixed`: both; `same`: neither. */
  security: 'safer' | 'riskier' | 'mixed' | 'same';
  /** Kinds of content (in the order the changes are shown) that may be blocked now where they weren't. */
  heldBack: ResourceType[];
  /** How many of the picked tools the change holds back. */
  toolsWorse: number;
}

const count = (findings: SecurityFinding[]): Record<FindingRisk, number> => {
  const counts = { high: 0, medium: 0, possible: 0 };
  for (const f of findings) {
    const risk = riskOf([f]);
    if (risk) counts[risk]++;
  }
  return counts;
};

const any = (counts: Record<FindingRisk, number>) => counts.high + counts.medium + counts.possible > 0;

/** Can content that loaded or ran before be blocked after this change? */
function holdsBack(change: EffectiveChange): boolean {
  if (change.kind === 'verdict') return trendOf(change.verdictBefore, change.verdictAfter) === 'worse';
  // Restricted where it wasn't, or with fewer places to load from: what came from them stops loading. Keywords about
  // inline code or eval ('unsafe-inline'…) decide no load by address: the inline rows say what they change.
  return change.after !== undefined && (!change.before || change.removed.some(loadsFrom) || (change.hashesRemoved?.length ?? 0) > 0);
}

function loadsFrom(raw: string): boolean {
  const v = classify(raw, { start: 0, end: raw.length });
  return v.kind === 'host' || v.kind === 'scheme' || (v.kind === 'keyword' && (v.value === "'self'" || v.value === "'strict-dynamic'"));
}

export function comparisonOverview(comparison: Pick<Comparison, 'fixed' | 'introduced' | 'policies' | 'vendors'>): ComparisonOverview {
  const fixed = count(comparison.fixed);
  const introduced = count(comparison.introduced);
  const security = any(fixed) ? (any(introduced) ? 'mixed' : 'safer') : any(introduced) ? 'riskier' : 'same';
  const heldBack = [...new Set(comparison.policies.flatMap((pair) => changeSummary(pair).loads.filter(({ change }) => holdsBack(change)).flatMap(({ types }) => types)))];
  return { fixed, introduced, security, heldBack, toolsWorse: comparison.vendors.filter((v) => v.trend === 'worse').length };
}

/** "A, B and C" in the message's language. */
const list = (t: Translate, items: string[]) => new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(items);

/** The overview in plain words, one sentence each: the risks first, then what to check. */
export function overviewSentences(t: Translate, overview: ComparisonOverview): string[] {
  const risks = (counts: Record<FindingRisk, number>) =>
    list(
      t,
      (['high', 'medium', 'possible'] as const).filter((r) => counts[r] > 0).map((r) => t(`compare.overview.risk.${r}`, { count: counts[r] })),
    );
  const sentences = [t(`compare.overview.${overview.security}`, { fixed: risks(overview.fixed), added: risks(overview.introduced) })];
  if (overview.heldBack.length > 0) {
    // Labels start with a capital where they stand alone: in a sentence, they don't.
    const types = overview.heldBack.map((type) => t(`resources.${type}`)).map((label) => label.charAt(0).toLocaleLowerCase(t.locale) + label.slice(1));
    sentences.push(t('compare.overview.heldBack', { types: list(t, types) }));
  }
  if (overview.toolsWorse > 0) sentences.push(t('compare.overview.toolsWorse', { count: overview.toolsWorse }));
  return sentences;
}
