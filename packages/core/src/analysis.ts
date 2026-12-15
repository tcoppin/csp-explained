import { fieldValues, resolveVendor } from './catalogue/fields.ts';
import { requirementsOf } from './catalogue/requirements.ts';
import type { Feature, Vendor } from './catalogue/types.ts';
import { checkRequirements, probeFor, type RequirementResult, type RequirementVerdict } from './csp/compat.ts';
import type { ParseResult, PolicyOrigin } from './csp/model.ts';
import { classify, parse, parseSinglePolicy } from './csp/parser.ts';
import { expressionMatchesUrl } from './csp/matcher.ts';
import { buildPatches, type PolicyPatch } from './csp/patch.ts';
import { evaluateSecurity, type SecurityFinding } from './csp/security.ts';

/** Placeholder origin used for 'self' when the user didn't tell us their site. */
export const DEFAULT_ORIGIN = 'https://your-site.example';

export interface VendorSelection {
  vendor: Vendor;
  features: Feature[];
}

export interface VendorCheck extends VendorSelection {
  results: RequirementResult[];
  verdict: RequirementVerdict;
  /** A report-only policy would report something the tool loads, whatever the verdict. */
  reported: boolean;
}

export interface Analysis {
  parsed: ParseResult;
  origin: string;
  vendors: VendorCheck[];
  patches: PolicyPatch[];
  findings: SecurityFinding[];
  /** Findings that would only appear once the patches are applied. */
  introducedFindings: SecurityFinding[];
}

/**
 * The picked tools (vendor id → feature ids, and `field=value` tokens for addresses of the visitor's account), in the
 * catalogue's order, each with its account addresses filled in.
 */
export function selectionsOf(catalogue: Vendor[], picked: Record<string, string[]>): VendorSelection[] {
  return catalogue
    .filter((v) => v.id in picked)
    .map((v) => {
      const vendor = resolveVendor(v, fieldValues(picked[v.id]));
      return { vendor, features: vendor.features.filter((f) => picked[v.id]?.includes(f.id)) };
    });
}

const RANK: Record<RequirementVerdict, number> = { allowed: 0, reported: 1, 'needs-nonce': 2, blocked: 3 };

export function overallVerdict(results: RequirementResult[]): RequirementVerdict {
  return results.reduce<RequirementVerdict>((acc, r) => (RANK[r.verdict] > RANK[acc] ? r.verdict : acc), 'allowed');
}

/** Identifies a finding in a policy, to tell the findings a change introduces from those already there. */
export const sameFinding = (f: SecurityFinding) => `${f.policyIndex}|${f.id}|${f.directive}|${f.value ?? ''}`;

export function analyze(input: string, selections: VendorSelection[], origin = DEFAULT_ORIGIN): Analysis {
  const parsed = parse(input);
  const vendors = selections.map((s) => {
    const results = checkRequirements(parsed, s.features.flatMap(requirementsOf), origin);
    return { ...s, results, verdict: overallVerdict(results), reported: results.some((r) => r.reported) };
  });
  const patches = buildPatches(parsed, vendors.flatMap((v) => v.results), origin);
  const findings = evaluateSecurity(parsed);

  let introducedFindings: SecurityFinding[] = [];
  if (patches.length > 0) {
    // Each policy on its own: joining them with commas would split a <meta> policy that contains one.
    const patched = parsed.policies.map((p, i) => {
      const after = patches.find((x) => x.policyIndex === i)?.after;
      return after === undefined ? p : parseSinglePolicy(after, p.origin, p.reportOnly);
    });
    const before = new Set(findings.map(sameFinding));
    introducedFindings = evaluateSecurity({ policies: patched }).filter((f) => !before.has(sameFinding(f)));
  }

  return { parsed, origin, vendors, patches, findings, introducedFindings };
}

export interface PatchedPolicy {
  text: string;
  reportOnly: boolean;
  origin: PolicyOrigin;
  changed: boolean;
}

/**
 * A policy on one line: a line break in it separates values like a space, but a header can't hold one, and nginx or
 * Apache read it as the end of the line in their configuration.
 */
const oneLine = (policy: string) => policy.replace(/[ \t]*[\r\n]+\s*/g, ' ');

/** The patched version of every policy (unchanged ones included), in order, each on one line. */
export function patchedPolicies(a: Analysis): PatchedPolicy[] {
  return a.parsed.policies.map((p, i) => {
    const patch = a.patches.find((x) => x.policyIndex === i);
    return { text: oneLine(patch?.after ?? p.text), reportOnly: p.reportOnly, origin: p.origin, changed: patch !== undefined };
  });
}

/**
 * The picked tools that ask for the value a finding is about: the same value (`'unsafe-inline'`), or a host the
 * flagged one covers (`https://*.example.com` for a tool asking for `https://cdn.example.com`).
 */
export function toolsNeeding(f: SecurityFinding, vendors: VendorCheck[], origin: string): Vendor[] {
  if (!f.value) return [];
  const value = f.value.toLowerCase();
  const expr = classify(f.value, { start: 0, end: f.value.length });
  return vendors
    .filter((v) =>
      v.results.some(({ requirement: r }) => {
        if (r.source.toLowerCase() === value) return true;
        const probe = expr.kind === 'host' || expr.kind === 'scheme' ? probeFor(r, origin) : undefined;
        return probe !== undefined && expressionMatchesUrl(expr, probe, origin);
      }),
    )
    .map((v) => v.vendor);
}
