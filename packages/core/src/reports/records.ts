import { patchedPolicies, type Analysis, type VendorCheck } from '../analysis.ts';
import { placedOutcome, type BuiltPolicy, type PlacedOutcome, type PlacedRequirement } from '../build.ts';
import type { Comparison } from '../comparison.ts';
import { decidingDirective, reportingDirective, shownVerdict, type RequirementResult } from '../csp/compat.ts';
import { changeSummary } from '../csp/diff.ts';
import type { Audience, ParseIssue } from '../csp/model.ts';
import { distinctIssues, issueLevel, parse } from '../csp/parser.ts';
import type { SecurityFinding } from '../csp/security.ts';
import type { Translate } from '../i18n/translator.ts';
import { headerName, policyDiff } from './developer.ts';
import { issueText } from './issues.ts';
import { isSyntaxFinding, risksToCheck, riskText, toolNote } from './security.ts';

/**
 * The results as data, for scripts and assistants: what the core found (ids, levels, verdicts, as it names them) and,
 * beside each, the text in the chosen language and voice. Policies count from 1, as people do ("policy 2").
 * `failing`, when given, marks what fails the caller's own rule.
 */

/** The rule a requirement's line names: the one that would report it when it shows as reported, else the one that decided. */
export const toolDirective = (r: RequirementResult): string | undefined => (shownVerdict(r) === 'reported' ? reportingDirective(r) : decidingDirective(r));

/**
 * The findings this voice lists: plain risks for everyone, everything for security. Developers get all but notes
 * (except the one saying the review may be incomplete) and mistakes in how the policy is written, which "Things to
 * check" already says in its own words, unless one is in `failing`: the result names what failed.
 */
export function shownFindings(findings: SecurityFinding[], audience: Audience, failing: ReadonlySet<SecurityFinding> = new Set()): SecurityFinding[] {
  if (audience === 'simple') return risksToCheck(findings);
  return audience === 'security' ? findings : findings.filter((f) => (f.level !== 'info' || f.id === 'check-failed') && (!isSyntaxFinding(f) || failing.has(f)));
}

/** A tool's verdict in words. Allowed, but a report-only policy would report it: the reports will come, so it says so. */
export const toolVerdictText = (t: Translate, v: Pick<VendorCheck, 'verdict' | 'reported'>) => t(v.verdict === 'allowed' && v.reported ? 'report.verdict.allowedReported' : `report.verdict.${v.verdict}`);

/** How to pass the nonce on, when the tool needs it. */
export const toolNonceText = (t: Translate, v: VendorCheck): string | undefined => (v.verdict === 'needs-nonce' ? (v.vendor.nonce?.how ?? t('report.needsNonceNoHow')) : undefined);

/** A finding in this voice, with the picked tools that need the value it is about. */
export function findingWords(t: Translate, f: SecurityFinding, a: Pick<Analysis, 'vendors' | 'origin'>, audience: Audience): string {
  const note = toolNote(t, f, a);
  return riskText(t, f, audience) + (note ? ` ${note}` : '');
}

export interface Failing {
  tools: ReadonlySet<VendorCheck>;
  findings: ReadonlySet<SecurityFinding>;
}

/** One policy's check, or one part of a site's. */
export function checkRecord(a: Analysis, t: Translate, audience: Audience, failing?: Failing) {
  const finding = (f: SecurityFinding) => ({
    id: f.id,
    level: f.level,
    maybe: f.maybe,
    policy: f.policyIndex + 1,
    reportOnly: f.reportOnly,
    directive: f.directive,
    value: f.value ?? null,
    ...(failing && { failing: failing.findings.has(f) }),
    text: findingWords(t, f, a, audience),
  });
  return {
    policies: a.parsed.policies.map((p, index) => ({ index: index + 1, origin: p.origin, reportOnly: p.reportOnly, header: headerName(p.reportOnly), text: p.text })),
    tools: a.vendors.map((v) => ({
      id: v.vendor.id,
      name: v.vendor.name,
      features: v.features.map((f) => f.id),
      // As people should see it: allowed but reported by a report-only policy is 'reported'.
      verdict: shownVerdict(v),
      ...(failing && { failing: failing.tools.has(v) }),
      text: toolVerdictText(t, v),
      requirements: v.results.map((r) => ({
        type: r.requirement.type,
        source: r.requirement.source,
        verdict: shownVerdict(r),
        directive: toolDirective(r) ?? null,
      })),
      nonce: toolNonceText(t, v) ?? null,
    })),
    issues: a.parsed.issues.map((i) => ({ code: i.code, level: issueLevel(i), policy: i.policyIndex + 1, directive: i.directive ?? null, value: i.value ?? null, text: issueText(t, i) })),
    findings: a.findings.map(finding),
    change:
      a.patches.length > 0
        ? {
            diff: policyDiff(a),
            policies: patchedPolicies(a).map((p, index) => ({ index: index + 1, header: headerName(p.reportOnly), text: p.text, changed: p.changed })),
            introducedFindings: a.introducedFindings.map(finding),
          }
        : null,
  };
}

/** What one policy's change does: kinds of content, directives, findings and tools. */
export function comparisonRecord(comparison: Comparison, t: Translate, audience: Audience, failing?: ReadonlySet<SecurityFinding>) {
  const finding = (f: SecurityFinding) => ({
    id: f.id,
    level: f.level,
    directive: f.directive,
    ...(f.value !== undefined && { value: f.value }),
    policy: f.policyIndex + 1,
    text: riskText(t, f, audience),
  });
  return {
    policies: comparison.policies.map((pair) => {
      const { notices } = changeSummary(pair);
      return {
        status: pair.status,
        ...(pair.beforeIndex !== undefined && { before: pair.beforeIndex + 1 }),
        ...(pair.afterIndex !== undefined && { after: pair.afterIndex + 1 }),
        reportOnly: Boolean((pair.after ?? pair.before)?.reportOnly),
        notices: notices.map((code) => ({ code, text: t(`compare.notice.${code}`) })),
        changes: pair.effective,
        directives: pair.directives
          .filter((d) => d.status !== 'unchanged')
          .map((d) => ({
            name: d.name,
            status: d.status,
            added: d.values.filter((v) => v.status === 'added').map((v) => v.raw),
            removed: d.values.filter((v) => v.status === 'removed').map((v) => v.raw),
          })),
      };
    }),
    findings: {
      introduced: comparison.introduced.map((f) => ({ ...finding(f), ...(failing && { fails: failing.has(f) }) })),
      fixed: comparison.fixed.map(finding),
      remaining: comparison.remaining.map(finding),
    },
    tools: comparison.vendors.map((v) => ({
      id: v.vendor.id,
      name: v.vendor.name,
      before: v.verdictBefore,
      after: v.verdictAfter,
      trend: v.trend,
      requirements: v.requirements
        .filter((r) => r.trend !== 'same')
        .map((r) => ({ type: r.after.requirement.type, source: r.after.requirement.source, before: r.before.verdict, after: r.after.verdict, trend: r.trend })),
    })),
  };
}

/** What became of a requirement, in words. */
export function outcomeText(t: Translate, outcome: PlacedOutcome): string {
  if (outcome.kind === 'added') return t('build.outcome.added', { directive: outcome.directive });
  if (outcome.kind === 'allowed') return t('build.outcome.allowed', { source: outcome.source });
  return t(`build.outcome.${outcome.kind}`);
}

/** Why a requirement is there, in everyone's words: the site's question, the tool's documentation, or who added it. */
export function reasonText(t: Translate, p: PlacedRequirement): string {
  if (p.by.kind === 'site') return t(`build.site.needs.${p.result.requirement.reason}.label`);
  if (p.by.kind === 'custom') return t('build.own.reason', { name: p.by.label });
  return p.result.requirement.reason;
}

/**
 * Mistakes in how a built policy is written, kept from the one it was built on (a typo in a directive's name). Not the
 * nonce's placeholder: the builder puts it there, and explains it itself.
 */
export const builtIssues = (built: Pick<BuiltPolicy, 'text'>, t: Translate): { issue: ParseIssue; text: string }[] =>
  distinctIssues(parse(built.text).issues)
    .filter((i) => issueLevel(i) === 'check' && i.code !== 'placeholder-nonce')
    .map((issue) => ({ issue, text: issueText(t, issue) }));

/** A built policy: its text, what was added, who asked for each value and what became of it, and the findings. */
export function buildRecord(built: BuiltPolicy, t: Translate, audience: Audience, failing?: ReadonlySet<SecurityFinding>) {
  return {
    policy: built.text,
    changes: built.changes.map((c) => ({ directive: c.directive, added: c.added, ...(c.removedNone && { removedNone: true }) })),
    requirements: built.requirements.map((p) => ({
      by: { kind: p.by.kind, id: p.by.id, name: p.by.label },
      type: p.result.requirement.type,
      source: p.result.requirement.source,
      outcome: placedOutcome(p),
      text: outcomeText(t, placedOutcome(p)),
      reason: reasonText(t, p),
    })),
    issues: builtIssues(built, t).map(({ issue, text }) => ({ code: issue.code, level: issueLevel(issue), directive: issue.directive ?? null, value: issue.value ?? null, text })),
    findings: built.findings.map((f) => ({
      id: f.id,
      level: f.level,
      directive: f.directive,
      ...(f.value !== undefined && { value: f.value }),
      new: built.introducedFindings.includes(f),
      ...(failing && { fails: failing.has(f) }),
      text: riskText(t, f, audience),
    })),
  };
}
