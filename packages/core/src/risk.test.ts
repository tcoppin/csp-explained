import { describe, expect, it } from 'vitest';
import { analyze } from './analysis.ts';
import { compare } from './comparison.ts';
import { changeSummary } from './csp/diff.ts';
import type { SecurityFinding } from './csp/security.ts';
import { translator } from './i18n/translator.ts';
import { behaviourFindings, changeRisks, comparisonOverview, overviewSentences, riskOf } from './risk.ts';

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

describe('comparisonOverview', () => {
  const overview = (before: string, after: string) => comparisonOverview(compare(before, after, [], SELF));
  const en = translator('en');

  it('counts what the change fixes and adds, and says what may be blocked now', () => {
    const o = overview(
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; object-src 'none'; base-uri 'none'",
      "script-src 'nonce-r4nd0m' 'strict-dynamic'; object-src 'none'; base-uri 'none'",
    );
    expect(o.fixed).toEqual({ high: 1, medium: 0, possible: 2 });
    expect(o.introduced).toEqual({ high: 0, medium: 1, possible: 0 });
    expect(o.security).toBe('mixed');
    expect(o.heldBack).toEqual(expect.arrayContaining(['script', 'inline-script', 'inline-handler']));
    expect(overviewSentences(en, o)).toEqual([
      'This change fixes 1 high risk and 2 possible risks, but adds 1 medium risk.',
      expect.stringMatching(/^Some content allowed before may be blocked now: scripts, .*inline event handlers\. Check your pages still work\.$/),
    ]);
  });

  it('calls a change safer or riskier when it only goes one way', () => {
    const strict = "script-src 'self'; object-src 'none'; base-uri 'none'";
    const loose = "script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'";
    const safer = overview(loose, strict);
    expect(overviewSentences(en, safer)[0]).toBe('This change makes the policy safer: it fixes 1 high risk.');
    // 'unsafe-inline' leaving script-src stops inline code, not script files.
    expect(safer.heldBack).toEqual(['inline-script', 'inline-handler']);
    const riskier = overview(strict, loose);
    expect(overviewSentences(en, riskier)[0]).toBe('This change makes the policy riskier: it adds 1 high risk.');
    // Allowing more blocks nothing that loaded before.
    expect(riskier.heldBack).toEqual([]);
  });

  it('says when nothing changes for security, and leaves out what loads as before', () => {
    const o = overview("img-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'", "img-src 'self' https://cdn.example; script-src 'self'; object-src 'none'; base-uri 'none'");
    expect(overviewSentences(en, o)).toEqual(['This change neither fixes nor adds a security risk.']);
  });

  it('counts the tools the change breaks', () => {
    const o = comparisonOverview({ fixed: [], introduced: [], policies: [], vendors: [{ trend: 'worse' }, { trend: 'same' }] as never });
    expect(overviewSentences(en, o)).toEqual(['This change neither fixes nor adds a security risk.', 'It breaks one of the tools you picked.']);
  });

  it('writes French with its own plurals and lists', () => {
    const o = overview("script-src 'self' 'unsafe-inline' 'unsafe-eval'; object-src 'none'; base-uri 'none'", "script-src 'self'; object-src 'none'; base-uri 'none'");
    expect(overviewSentences(translator('fr'), o)[0]).toBe('Ce changement rend la politique plus sûre\u00a0: il corrige 1 risque élevé et 1 risque possible.');
  });
});
