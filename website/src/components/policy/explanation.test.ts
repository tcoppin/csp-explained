import { describe, expect, it } from 'vitest';
import { translatorFor } from '../../i18n';
import { parse } from '@csp-explained/core/csp';
import { skippedText } from './Explanation';

// Which values are skipped, and why, is the core's (`skipReason`, csp/tone.test.ts); here, how the explanation says it.
describe('skippedText', () => {
  const t = translatorFor({ currentLocale: 'en' });
  const at = (text: string, directive: string, value: string) => {
    const policy = parse(text).policies[0]!;
    const d = policy.directives.find((x) => x.name === directive)!;
    return skippedText(t, policy, d, d.values.find((v) => v.raw === value)!);
  };

  it('says the reason in the directive itself', () => {
    expect(at("script-src 'nonce-abc123' 'strict-dynamic' https:", 'script-src', 'https:')).toBe(
      t('findings.ignored.strict-dynamic', { directive: 'script-src', value: 'https:' }),
    );
    expect(at("script-src 'self' 'unsafe-inline'", 'script-src', "'unsafe-inline'")).toBeUndefined();
  });

  it('in default-src, says it is for scripts only', () => {
    const reason = t('findings.ignored.strict-dynamic', { directive: 'default-src', value: 'https:' });
    expect(at("default-src 'nonce-abc123' 'strict-dynamic' https:", 'default-src', 'https:')).toBe(t('explanation.skippedForScripts', { reason }));
  });
});
