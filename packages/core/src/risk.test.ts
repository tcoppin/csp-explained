import { describe, expect, it } from 'vitest';
import { analyze } from './analysis.ts';
import { compare } from './comparison.ts';
import { changeSummary } from './csp/diff.ts';
import type { SecurityFinding } from './csp/security.ts';
import { behaviourFindings, changeRisks, riskOf } from './risk.ts';

const SELF = 'https://shop.example.com';

const finding = (level: SecurityFinding['level'], maybe = false): SecurityFinding => ({
  id: 'x',
  level,
  maybe,
  directive: 'script-src',
  description: '',
  policyIndex: 0,
  reportOnly: false,
});

describe('riskOf', () => {
  it('takes the worst sure finding, and calls unsure ones possible', () => {
    expect(riskOf([finding('medium'), finding('high')])).toBe('high');
    expect(riskOf([finding('high', true), finding('medium')])).toBe('medium');
    expect(riskOf([finding('high', true)])).toBe('possible');
  });

  it('gives no tag to stricter set-ups and notes', () => {
    expect(riskOf([finding('low'), finding('info')])).toBeUndefined();
    expect(riskOf([])).toBeUndefined();
  });
});

describe('behaviourFindings', () => {
  const tags = (input: string) => {
    const a = analyze(input, [], SELF);
    const policy = a.parsed.policies[0];
    return Object.fromEntries((['inline-script', 'inline-handler', 'eval', 'inline-style'] as const).map((type) => [type, riskOf(behaviourFindings(a.findings, policy, 0, type, SELF))]));
  };

  it('finds the review\'s findings about what allows inline code and eval', () => {
    expect(tags("script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; object-src 'none'")).toEqual({
      'inline-script': 'high',
      'inline-handler': 'high',
      eval: 'possible',
      'inline-style': undefined,
    });
  });

  it('follows the rule that decides, here default-src', () => {
    expect(tags("default-src 'self' 'unsafe-inline'")['inline-script']).toBe('high');
  });

  it('says nothing about what is blocked', () => {
    expect(tags("script-src 'self'; object-src 'none'")).toEqual({ 'inline-script': undefined, 'inline-handler': undefined, eval: undefined, 'inline-style': undefined });
  });

  it('only reads the findings of the policy shown', () => {
    const a = analyze("Content-Security-Policy: script-src 'self'\nContent-Security-Policy: script-src 'unsafe-inline'", [], SELF);
    expect(behaviourFindings(a.findings, a.parsed.policies[0], 0, 'inline-script', SELF)).toEqual([]);
    expect(behaviourFindings(a.findings, a.parsed.policies[1], 1, 'inline-script', SELF).map((f) => f.id)).toEqual(['script-unsafe-inline']);
  });
});

describe('changeRisks', () => {
  const risks = (before: string, after: string) => {
    const c = compare(before, after, [], SELF);
    const pair = c.policies[0]!;
    const loads = changeSummary(pair).loads;
    const found = changeRisks(c, pair, loads.map((l) => l.change));
    // Kinds of content that change alike share a row: look each one up by any of them.
    return new Map(loads.flatMap((l, i) => l.types.map((type) => [type, found[i]!] as const)));
  };

  it('puts a fixed finding beside the source that went, and a new one beside the nonce that came', () => {
    const r = risks("script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'", "script-src 'nonce-r4nd0m' 'strict-dynamic'; object-src 'none'; base-uri 'none'");
    const scripts = r.get('script')!;
    expect(riskOf(scripts.fixed["'unsafe-inline'"]!)).toBe('high');
    expect(riskOf(scripts.fixed["'self'"]!)).toBe('possible');
    expect(riskOf(scripts.nonce)).toBe('medium');
  });

  it('shows a source\'s finding once, on the first change that lists it', () => {
    const r = risks("script-src 'self'; object-src 'none'; base-uri 'none'", "script-src 'nonce-r4nd0m1234567890' 'strict-dynamic'; object-src 'none'; base-uri 'none'");
    expect(r.get('script')!.fixed["'self'"]).toHaveLength(1);
    expect(r.get('worker')!.fixed).toEqual({});
  });

  it('puts a new finding beside the source that brought it', () => {
    const r = risks("script-src 'self'; object-src 'none'; base-uri 'none'", "script-src 'self' https://cdn.jsdelivr.net; object-src 'none'; base-uri 'none'");
    expect(riskOf(r.get('script')!.introduced['https://cdn.jsdelivr.net']!)).toBe('high');
  });

  it('for inline code, says what was fixed and that pages relying on it may break', () => {
    const r = risks("script-src 'self' 'unsafe-inline'; object-src 'none'", "script-src 'self'; object-src 'none'");
    const handlers = r.get('inline-handler')!;
    expect(riskOf(handlers.verdictFixed)).toBe('high');
    expect(handlers.verdictIntroduced).toEqual([]);
    expect(handlers.mayBreak).toBe(true);
  });

  it('for inline code newly allowed, says what it brings and that nothing breaks', () => {
    const r = risks("script-src 'self'; object-src 'none'", "script-src 'self' 'unsafe-inline'; object-src 'none'");
    const inline = r.get('inline-script')!;
    expect(riskOf(inline.verdictIntroduced)).toBe('high');
    expect(inline.mayBreak).toBe(false);
  });
});
