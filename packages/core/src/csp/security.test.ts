import { describe, expect, it } from 'vitest';
import { parse } from './parser.ts';
import { allowsOpenCdn, evaluateSecurity, findingKey } from './security.ts';

describe('evaluateSecurity', () => {
  it("flags 'unsafe-inline' in script-src as high", () => {
    const findings = evaluateSecurity(parse("script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'"));
    expect(findings[0]).toMatchObject({ id: 'script-unsafe-inline', level: 'high', directive: 'script-src' });
  });

  it('returns findings for every policy, keeping report-only information', () => {
    const findings = evaluateSecurity(parse("Content-Security-Policy-Report-Only: script-src *"));
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.reportOnly)).toBe(true);
  });

  it("doesn't call the fallbacks of a strict policy risky: browsers that know 'strict-dynamic' skip them", () => {
    const findings = evaluateSecurity(
      parse("script-src 'nonce-r4nd0mR4nd0mR4nd0m' 'strict-dynamic' https: 'unsafe-inline'; object-src 'none'; base-uri 'none'"),
    );
    expect(findings.filter((f) => f.level === 'high' || f.level === 'medium')).toEqual([]);
  });

  it('ignores values our parser found invalid', () => {
    const findings = evaluateSecurity(parse("script-src 'self' 'sha256-…'; object-src 'none'; base-uri 'none'"));
    expect(findings.some((f) => f.value === "'sha256-…'")).toBe(false);
  });

  it("doesn't flag CSP Level 3 keywords the evaluator doesn't know yet", () => {
    const findings = evaluateSecurity(
      parse("script-src 'nonce-r4nd0mR4nd0mR4nd0m' 'strict-dynamic' 'trusted-types-eval' 'report-sha256'; object-src 'none'; base-uri 'none'"),
    );
    expect(findings.filter((f) => f.id === 'invalid-keyword')).toEqual([]);
  });

  it("doesn't call directives the evaluator doesn't know yet unknown", () => {
    const findings = evaluateSecurity(parse("script-src 'self'; object-src 'none'; base-uri 'none'; fenced-frame-src https:"));
    expect(findings.filter((f) => f.id === 'unknown-directive')).toEqual([]);
  });

  it('still flags keywords written without quotes', () => {
    const findings = evaluateSecurity(parse("script-src self; object-src 'none'; base-uri 'none'"));
    expect(findings.some((f) => f.id === 'invalid-keyword')).toBe(true);
  });

  it('reports each finding once, though the evaluator raises some once per kind of script', () => {
    const findings = evaluateSecurity(parse("script-src 'strict-dynamic' https:; object-src 'none'; base-uri 'none'"));
    expect(findings.filter((f) => f.id === 'ignored' && f.value === 'https:')).toHaveLength(1);
  });

  it('sorts by level', () => {
    const findings = evaluateSecurity(parse("script-src 'unsafe-inline' https:"));
    const order = { high: 0, medium: 1, low: 2, info: 3 };
    const levels = findings.map((f) => order[f.level]);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });
});

describe('several policies', () => {
  const missing = (input: string) =>
    evaluateSecurity(parse(input))
      .filter((f) => f.id === 'missing-directives')
      .map((f) => `${f.policyIndex} ${f.directive}`)
      .sort();

  it("doesn't count a rule as missing from one policy when another policy of the same kind sets it", () => {
    // Our own site: the header sets what a <meta> tag can't, the tag sets the rest. Scripts are restricted.
    const site = `Content-Security-Policy: frame-ancestors 'none'
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;
    expect(missing(site)).toEqual([]);
    // Alone, the header's policy leaves them open.
    expect(missing("Content-Security-Policy: frame-ancestors 'none'")).toEqual(['0 object-src', '0 script-src']);
    // Another policy's default-src covers them too.
    expect(missing("Content-Security-Policy: frame-ancestors 'none', default-src 'self'")).toEqual([]);
  });

  it('keeps them when the only policy that sets the rule is report-only: it blocks nothing', () => {
    const input = "Content-Security-Policy: frame-ancestors 'none'\nContent-Security-Policy-Report-Only: script-src 'self'; object-src 'none'; base-uri 'none'";
    expect(missing(input)).toEqual(['0 object-src', '0 script-src']);
    // Two report-only policies cover each other.
    expect(missing(input.replace('Content-Security-Policy:', 'Content-Security-Policy-Report-Only:'))).toEqual([]);
  });
});

describe('CDNs anyone can publish to', () => {
  const bypass = (policy: string) => evaluateSecurity(parse(policy)).filter((f) => f.id === 'script-allowlist-bypass' && f.value !== "'self'");

  it('flags all of unpkg as a sure, high bypass, though the evaluator only suspects it', () => {
    const [f] = bypass("script-src 'self' https://unpkg.com; object-src 'none'");
    expect(f).toMatchObject({ level: 'high', maybe: false, value: 'https://unpkg.com' });
    expect(findingKey(f!)).toBe('script-allowlist-bypass.open-cdn');
  });

  it('says the same about jsDelivr, which the evaluator already knows', () => {
    const [f] = bypass("script-src https://cdn.jsdelivr.net; object-src 'none'");
    expect(f).toMatchObject({ level: 'high', maybe: false });
    expect(findingKey(f!)).toBe('script-allowlist-bypass.open-cdn');
  });

  it('also catches them through default-src', () => {
    expect(bypass("default-src 'self' unpkg.com")[0]).toMatchObject({ directive: 'default-src', level: 'high' });
  });

  it("leaves one package's address to the usual check", () => {
    const [f] = bypass("script-src https://unpkg.com/vue@3/; object-src 'none'");
    expect(f).toMatchObject({ level: 'medium', maybe: true });
    expect(findingKey(f!)).toBe('script-allowlist-bypass.unverified');
  });

  it('knows a whole CDN from one of its packages', () => {
    for (const v of ['https://unpkg.com', 'unpkg.com', 'https://unpkg.com/', 'https://cdn.jsdelivr.net', 'https://*.jsdelivr.net', 'https://esm.sh', 'https://cdn.skypack.dev', 'https://ga.jspm.io']) expect(allowsOpenCdn(v), v).toBe(true);
    for (const v of ['https://unpkg.com/vue@3/', 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/', 'https://cdnjs.cloudflare.com', 'https://unpkg.com.evil.example', 'https://ga.jspm.io/npm:lit@3.3.0/', "'self'", undefined]) {
      expect(allowsOpenCdn(v), String(v)).toBe(false);
    }
  });
});

describe('domains that changed hands', () => {
  const policy = "script-src 'self' https://cdn.polyfill.io; img-src polyfill.io; object-src 'none'; base-uri 'none'";

  it('flags polyfill.io as high where it runs code, medium elsewhere', () => {
    const findings = evaluateSecurity(parse(policy)).filter((f) => f.id === 'changed-hands');
    expect(findings).toEqual([
      expect.objectContaining({ directive: 'script-src', value: 'https://cdn.polyfill.io', level: 'high', maybe: false }),
      expect.objectContaining({ directive: 'img-src', value: 'polyfill.io', level: 'medium', maybe: false }),
    ]);
    expect(findingKey(findings[0]!)).toBe('changed-hands.polyfill-io');
  });

  it("replaces the evaluator's 'no known bypass' on that value", () => {
    const findings = evaluateSecurity(parse(policy));
    expect(findings.filter((f) => f.value === 'https://cdn.polyfill.io').map((f) => f.id)).toEqual(['changed-hands']);
  });

  it('still warns when the address ends with a query, which browsers ignore', () => {
    const polyfill = 'https://polyfill.io/v3/polyfill.min.js?features=fetch';
    const about = evaluateSecurity(parse(`script-src ${polyfill}; object-src 'none'; base-uri 'none'`)).filter((f) => f.value === polyfill);
    expect(about.map((f) => [f.id, f.level])).toEqual([['changed-hands', 'high']]);
    expect(allowsOpenCdn('https://unpkg.com/?x')).toBe(true);
    expect(allowsOpenCdn('https://unpkg.com/vue@3/?x')).toBe(false);
  });

  it("leaves Cloudflare's copy alone", () => {
    const findings = evaluateSecurity(parse("script-src 'self' https://cdnjs.cloudflare.com/polyfill/; object-src 'none'; base-uri 'none'"));
    expect(findings.some((f) => f.id === 'changed-hands')).toBe(false);
  });
});

describe('values the evaluator cannot read', () => {
  it("cost only themselves: the other values' findings stay (Node's new URL rejects xn--a.example, browsers don't)", () => {
    const findings = evaluateSecurity(parse("script-src 'self' https://www.google.com https://xn--a.example; object-src 'none'; base-uri 'none'"));
    expect(findings.filter((f) => f.id === 'script-allowlist-bypass').map((f) => [f.value, f.level])).toEqual([
      ['https://www.google.com', 'high'],
      ["'self'", 'medium'],
    ]);
  });

  it('leave out a label that is not valid punycode in every runtime, and keep valid ones', () => {
    const about = (value: string) => evaluateSecurity(parse(`script-src ${value}; object-src 'none'; base-uri 'none'`)).filter((f) => f.value === value);
    for (const value of ['https://xn--a.example', 'https://xn--zz.example', 'https://xn--']) expect(about(value), value).toEqual([]);
    for (const value of ['https://xn--bcher-kva.example', 'https://xn--mnchen-3ya.de', 'https://xn--ls8h.example']) expect(about(value), value).not.toEqual([]);
  });
});
