import type { Csp } from 'csp_evaluator/dist/csp.js';
import { CspEvaluator, DEFAULT_CHECKS } from 'csp_evaluator/dist/evaluator.js';
import { Finding, Severity, Type } from 'csp_evaluator/dist/finding.js';
import { CspParser } from 'csp_evaluator/dist/parser.js';
import { changedHandsOf } from './changed-hands.ts';
import { directiveInfo, KEYWORDS } from './directives.ts';
import { resolve } from './fallback.ts';
import { invalidIdnLabel } from './idn.ts';
import type { ParseResult, Policy } from './model.ts';
import { parseHostSource } from './parser.ts';

/**
 * Security findings come from Google's CSP Evaluator (Apache-2.0), which encodes
 * years of research on allowlist bypasses. We only map its output to our own levels.
 */

export type Level = 'high' | 'medium' | 'low' | 'info';

export interface SecurityFinding {
  /** Stable id, e.g. `script-unsafe-inline`; used to look up plain-language copy. */
  id: string;
  level: Level;
  /** True when the evaluator is unsure (e.g. "possible bypass"). */
  maybe: boolean;
  /** Empty for a finding about the whole policy (`check-failed`). */
  directive: string;
  value?: string;
  /** The evaluator's own description, in English; shown only when we have no message for the finding (`findingKey`). */
  description: string;
  policyIndex: number;
  reportOnly: boolean;
}

const LEVELS: Record<Severity, Level> = {
  [Severity.HIGH]: 'high',
  [Severity.HIGH_MAYBE]: 'high',
  [Severity.MEDIUM]: 'medium',
  [Severity.MEDIUM_MAYBE]: 'medium',
  [Severity.SYNTAX]: 'medium',
  [Severity.STRICT_CSP]: 'low',
  [Severity.INFO]: 'info',
  [Severity.NONE]: 'info',
};

const ORDER: Record<Level, number> = { high: 0, medium: 1, low: 2, info: 3 };

/**
 * Public CDNs that serve every package published on npm, as their own pages say (unpkg, jsDelivr, esm.sh, Skypack,
 * JSPM: see their catalogue entries). Anyone can publish a package, so allowing the whole host lets an attacker load
 * code of their own. The evaluator knows jsDelivr as a bypass but not the others; we say the same thing about all.
 */
const OPEN_CDNS = ['unpkg.com', 'cdn.jsdelivr.net', 'esm.sh', 'cdn.skypack.dev', 'ga.jspm.io'];

/**
 * Does a source allow a whole open CDN (`https://unpkg.com`, `unpkg.com`, `https://*.jsdelivr.net`), rather than one
 * package's address (`https://unpkg.com/vue@3/`)?
 */
export function allowsOpenCdn(value: string | undefined): boolean {
  const parts = value === undefined ? undefined : parseHostSource(value);
  if (!parts || (parts.path !== undefined && parts.path !== '/')) return false;
  const host = parts.host;
  return OPEN_CDNS.some((cdn) => host === cdn || (host.startsWith('*.') && cdn.endsWith(host.slice(1))));
}

const idOf = (type: Type) => (Type[type] ?? String(type)).toLowerCase().replace(/_/g, '-');

/**
 * Rebuilds the policy without the values our parser found invalid (we report those ourselves), nor the hosts this
 * runtime's `new URL()` can't read: some of the evaluator's checks pass every value to it, and one that throws loses
 * the check's findings for every other value. Runtimes don't read hosts alike (Node rejects `xn--a.example`, Chromium
 * and WebKit accept it), so without this a policy could have findings in a browser and none in Node. The parser says
 * what is wrong with such a host (`invalid-idn`).
 */
function sanitized(policy: Policy): string {
  return policy.directives
    .filter((d) => !d.duplicate)
    .map((d) => [d.name, ...d.values.filter((v) => v.kind !== 'invalid' && (v.kind !== 'host' || readable(v.raw))).map((v) => v.raw)].join(' '))
    .join('; ');
}

/** Whether the evaluator can read the host of a value (as its `getHostname` does), the same in every runtime. */
function readable(value: string): boolean {
  const host = value.replace(/^\w[+\w.-]*:\/\//, '').replace(/^\/\//, '').replace(':*', '').replace('*', 'wildcard_placeholder');
  try {
    new URL(`https://${host}`);
  } catch {
    return false;
  }
  return invalidIdnLabel(/^[^/:?#]*/.exec(host)?.[0] ?? '') === undefined;
}

/**
 * Like CspEvaluator.evaluate(), but one failing check doesn't discard the others: the number that failed is returned
 * with the findings, so the review can say that some may be missing.
 */
function runChecks(csp: Csp): { findings: Finding[]; failed: number } {
  const evaluator = new CspEvaluator(csp);
  const findings: Finding[] = [];
  let failed = 0;
  const effective = csp.getEffectiveCsp(evaluator.version, findings);
  for (const check of DEFAULT_CHECKS) {
    try {
      findings.push(...check(effective));
    } catch {
      failed++;
    }
  }
  return { findings, failed };
}

/**
 * Which of our messages (`findings.*` in the i18n messages) explains a finding. Some evaluator types say
 * different things depending on the directive, the value or how sure it is, so those have one message each.
 */
export function findingKey(f: Pick<SecurityFinding, 'id' | 'directive' | 'value' | 'maybe'>): string {
  const value = f.value ?? '';
  switch (f.id) {
    case 'missing-directives':
      return `${f.id}.${f.directive}`;
    case 'script-allowlist-bypass':
      return `${f.id}.${value === "'self'" ? 'self' : allowsOpenCdn(value) ? 'open-cdn' : f.maybe ? 'unverified' : 'known'}`;
    case 'object-allowlist-bypass':
      return `${f.id}.${f.maybe ? 'restrict' : 'known'}`;
    case 'ip-source':
      return `${f.id}.${value.includes('127.0.0.1') ? 'localhost' : 'ip'}`;
    case 'src-http':
      return `${f.id}.${f.directive === 'report-uri' ? 'report' : 'resource'}`;
    case 'unknown-directive':
      return `${f.id}.${f.directive.endsWith(':') ? 'colon' : 'unknown'}`;
    case 'invalid-keyword':
      return `${f.id}.${value.startsWith("'") ? 'invalid' : 'quotes'}`;
    case 'changed-hands':
      return `${f.id}.${changedHandsOf(value)?.id ?? 'unknown'}`;
    case 'ignored':
      return `${f.id}.${value === "'unsafe-inline'" ? 'unsafe-inline' : 'strict-dynamic'}`;
    default:
      return f.id;
  }
}

/**
 * The evaluator's lists of keywords and directives stop before some CSP Level 3 additions ('trusted-types-eval',
 * 'report-sha256', fenced-frame-src…). Our parser knows them, so the evaluator's findings about them are outdated.
 */
function outdated(f: Finding): boolean {
  const id = idOf(f.type);
  if (id === 'invalid-keyword') return f.value !== undefined && KEYWORDS.has(f.value.toLowerCase());
  if (id === 'unknown-directive') return directiveInfo(f.directive) !== undefined;
  return false;
}

/** Where a source can make code run on the page: the scripts and workers it loads (and what falls back to them). */
const RUNS_CODE = new Set(['default-src', 'script-src', 'script-src-elem', 'worker-src', 'child-src']);

/**
 * Domains that served malicious code after a change of owner (`changed-hands.ts`): high where they can run code,
 * medium elsewhere (the new owner still decides what the page shows or sends).
 */
function changedHandsFindings(policy: Policy, policyIndex: number): SecurityFinding[] {
  return policy.directives
    .filter((d) => !d.duplicate && d.known)
    .flatMap((d) =>
      d.values
        .filter((v) => v.kind === 'host' && changedHandsOf(v.raw))
        .map((v) => ({
          id: 'changed-hands',
          level: RUNS_CODE.has(d.name) ? ('high' as const) : ('medium' as const),
          maybe: false,
          directive: d.name,
          value: v.raw,
          description: `${v.raw} changed owner and has served malicious code since. Remove it.`,
          policyIndex,
          reportOnly: policy.reportOnly,
        })),
    );
}

export function evaluateSecurity(parsed: Pick<ParseResult, 'policies'>): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  parsed.policies.forEach((policy, policyIndex) => {
    if (policy.directives.length === 0) return;
    const csp = new CspParser(sanitized(policy)).csp;
    // Some checks run once per kind of script (script-src-elem, script-src-attr…) and raise the same finding each time.
    const seen = new Set<string>();
    const changedHands = changedHandsFindings(policy, policyIndex);
    findings.push(...changedHands);
    // The evaluator would only call such a domain "no known bypass"; ours says what happened instead.
    const known = (f: Finding) => changedHands.some((c) => c.directive === f.directive && c.value === f.value);
    const checked = runChecks(csp);
    // A check that crashed on something we didn't foresee: say so, rather than let its findings go missing quietly.
    if (checked.failed > 0) {
      findings.push({
        id: 'check-failed',
        level: 'info',
        maybe: false,
        directive: '',
        description: `${checked.failed} of CSP Evaluator's checks couldn't run on this policy: some findings may be missing.`,
        policyIndex,
        reportOnly: policy.reportOnly,
      });
    }
    for (const f of checked.findings.filter((f) => !outdated(f) && !known(f))) {
      const key = `${f.type}|${f.directive}|${f.value ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const id = idOf(f.type);
      // A CDN anyone can publish to is a sure bypass, whether or not the evaluator's lists know it.
      const openCdn = id === 'script-allowlist-bypass' && allowsOpenCdn(f.value);
      findings.push({
        id,
        level: openCdn ? 'high' : (LEVELS[f.severity] ?? 'info'),
        maybe: !openCdn && (f.severity === Severity.HIGH_MAYBE || f.severity === Severity.MEDIUM_MAYBE),
        directive: f.directive,
        value: f.value,
        description: f.description,
        policyIndex,
        reportOnly: policy.reportOnly,
      });
    }
  });
  return findings.filter((f) => !coveredElsewhere(f, parsed.policies)).sort((a, b) => ORDER[a.level] - ORDER[b.level] || Number(a.maybe) - Number(b.maybe));
}

/**
 * A rule one policy lacks (no `script-src` and no `default-src`, no `base-uri`…) that another policy sets: the browser
 * enforces every policy, so the other one's rule restricts what this one leaves open. Enforced policies cover each
 * other, and so do report-only ones; a report-only rule covers nothing in an enforced policy. How strict the other
 * rule is, is that policy's own finding.
 */
function coveredElsewhere(f: SecurityFinding, policies: Policy[]): boolean {
  if (f.id !== 'missing-directives') return false;
  return policies.some((p, i) => i !== f.policyIndex && p.reportOnly === f.reportOnly && resolve(p, f.directive).governing !== undefined);
}
