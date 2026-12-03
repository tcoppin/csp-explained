import { describe, expect, it, vi } from 'vitest';
import { analyze } from '../analysis.ts';
import { LOCALES, translator } from '../i18n/translator.ts';
import { findingPlace, securityReport } from '../reports/security.ts';
import { parse } from './parser.ts';
import { evaluateSecurity } from './security.ts';

// A check of the evaluator that crashes on something we didn't foresee, as one did on `xn--a.example` in Node.
vi.mock('csp_evaluator/dist/evaluator.js', async (original) => {
  const real = await original<typeof import('csp_evaluator/dist/evaluator.js')>();
  return { ...real, DEFAULT_CHECKS: [...real.DEFAULT_CHECKS, () => { throw new TypeError('Invalid URL'); }] };
});

const POLICY = "script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'";

describe('a check of the evaluator that crashes', () => {
  it("keeps the other checks' findings, and says once per policy that some may be missing", () => {
    const findings = evaluateSecurity(parse(`Content-Security-Policy: ${POLICY}\nContent-Security-Policy-Report-Only: img-src 'self'`));
    expect(findings.some((f) => f.id === 'script-unsafe-inline')).toBe(true);
    expect(findings.filter((f) => f.id === 'check-failed').map((f) => [f.level, f.policyIndex, f.directive])).toEqual([
      ['info', 0, ''],
      ['info', 1, ''],
    ]);
  });

  it('has no place to name, unlike a finding about one value', () => {
    const findings = evaluateSecurity(parse(POLICY));
    expect(findings.filter((f) => f.id === 'check-failed').map(findingPlace)).toEqual(['']);
    expect(findings.filter((f) => f.id === 'script-unsafe-inline').map(findingPlace)).toEqual(["script-src 'unsafe-inline'"]);
  });

  it('is said in the security review, in each language, without an empty place', () => {
    for (const locale of LOCALES) {
      const t = translator(locale);
      const report = securityReport(analyze(POLICY, []), t);
      expect(report).toContain(t('findings.check-failed'));
      expect(report).not.toContain('``');
    }
  });
});
