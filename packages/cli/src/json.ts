import type { SecurityFinding } from '@csp-explained/core';
import { patchedPolicies } from '@csp-explained/core';
import { issueLevel, shownVerdict, type Audience } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { headerName, issueText } from '@csp-explained/core/reports';
import type { CheckResult } from './check.ts';
import { findingViewer, toolDirective, type CheckView } from './view.ts';

/**
 * The format's version. The JSON is an interface: renaming or removing a field, or changing what one means, is a
 * breaking change of the CLI and a new version here. Adding a field isn't.
 */
export const JSON_VERSION = 2;

/**
 * Everything `check` found, for scripts: the data (ids, levels, verdicts, as the core names them) and, beside it, the
 * text in the chosen language and voice. Every finding is there, whatever the voice; `text` follows the voice.
 */
export function jsonReport(result: CheckResult, view: CheckView, t: Translate, audience: Audience): string {
  const { analysis: a } = result;
  const say = findingViewer(result, t, audience);
  const failing = new Set(result.failing);
  const finding = (f: SecurityFinding) => ({
    id: f.id,
    level: f.level,
    maybe: f.maybe,
    policy: f.policyIndex,
    reportOnly: f.reportOnly,
    directive: f.directive,
    value: f.value ?? null,
    failing: failing.has(f),
    text: say(f).text,
  });
  const json = {
    version: JSON_VERSION,
    passed: result.passed,
    failOn: result.failOn,
    language: t.locale,
    audience,
    origin: a.origin,
    policies: a.parsed.policies.map((p, index) => ({ index, origin: p.origin, reportOnly: p.reportOnly, header: headerName(p.reportOnly), text: p.text })),
    tools: view.tools.map((tool) => ({
      id: tool.check.vendor.id,
      name: tool.check.vendor.name,
      features: tool.check.features.map((f) => f.id),
      // As people should see it: allowed but reported by a report-only policy is 'reported' (since version 2).
      verdict: shownVerdict(tool.check),
      failing: result.blocked.includes(tool.check),
      text: tool.verdict,
      requirements: tool.check.results.map((r) => ({
        type: r.requirement.type,
        source: r.requirement.source,
        verdict: shownVerdict(r),
        directive: toolDirective(r) ?? null,
      })),
      nonce: tool.nonce ?? null,
    })),
    issues: a.parsed.issues.map((i) => ({ code: i.code, level: issueLevel(i), policy: i.policyIndex, directive: i.directive ?? null, value: i.value ?? null, text: issueText(t, i) })),
    findings: a.findings.map(finding),
    change:
      a.patches.length > 0
        ? {
            diff: view.change?.diff ?? '',
            policies: patchedPolicies(a).map((p, index) => ({ index, header: headerName(p.reportOnly), text: p.text, changed: p.changed })),
            introducedFindings: a.introducedFindings.map(finding),
          }
        : null,
    result: view.result.text,
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}
