import { changedHandsOf } from './changed-hands.ts';
import type { ResourceType } from './directives.ts';
import { resolve } from './fallback.ts';
import { ignoredSources } from './matcher.ts';
import type { Directive, Policy, SourceExpression } from './model.ts';

/**
 * How a value of a policy reads at a glance: risky, skipped by browsers, broken, or only its kind (a keyword, a
 * host…). The site gives each one a colour and a spoken note.
 */
export type SourceTone = 'unsafe' | 'ignored' | 'invalid' | 'keyword' | 'host' | 'scheme' | 'nonce' | 'token';

/** The tone of a value on its own, wherever it is written. */
export function sourceTone(v: SourceExpression): SourceTone {
  switch (v.kind) {
    case 'keyword':
      // 'unsafe-allow-redirects' does nothing: its name alone doesn't make it a risk.
      return v.value.startsWith("'unsafe-") && v.value !== "'unsafe-allow-redirects'" ? 'unsafe' : 'keyword';
    case 'host':
      // A domain that served malicious code after a change of owner is a risk wherever it is allowed.
      return v.host?.host === '*' || changedHandsOf(v.raw) ? 'unsafe' : 'host';
    case 'scheme':
      return v.value === 'https:' || v.value === 'http:' ? 'unsafe' : 'scheme';
    case 'nonce':
    case 'hash':
      return 'nonce';
    case 'invalid':
      return 'invalid';
    default:
      return 'token';
  }
}

// The type whose rules decide which values of these directives browsers skip. default-src is left out: what it
// skips for scripts it still applies to images, fonts and the rest, so its values keep their own tone.
const SKIPPING_TYPE: Record<string, ResourceType> = {
  'script-src': 'script',
  'script-src-elem': 'script',
  'style-src': 'style',
  'style-src-elem': 'style',
};

/**
 * The values of `d` that current browsers skip: hosts, schemes and 'unsafe-inline' next to 'strict-dynamic', or
 * 'unsafe-inline' next to a nonce or a hash. Sites keep them for older browsers; they are no risk where ignored.
 */
export function skippedSources(d: Directive): SourceExpression[] {
  const type = SKIPPING_TYPE[d.name];
  return type && !d.duplicate ? ignoredSources(d, type) : [];
}

/** The tone of `v` within `d`: ignored when browsers skip it there, whatever its kind. */
export function sourceToneIn(d: Directive, v: SourceExpression): SourceTone {
  return skippedSources(d).includes(v) ? 'ignored' : sourceTone(v);
}

/** Why browsers skip a value. */
export interface SkipReason {
  /**
   * What makes them skip it: 'strict-dynamic' in the same directive, or a nonce or a hash, which make
   * 'unsafe-inline' ignored (the `findings.ignored.*` messages are named the same way).
   */
  because: 'strict-dynamic' | 'unsafe-inline';
  /** In default-src: skipped only for scripts (which use that rule), still used for everything else. */
  forScripts: boolean;
}

/**
 * Why current browsers skip `value` in `directive`, if they do. In default-src, only when it is the rule scripts
 * use: otherwise scripts have their own rule, and every other type still uses the value.
 */
export function skipReason(policy: Policy, directive: Directive, value: SourceExpression): SkipReason | undefined {
  const because = (d: Directive) =>
    d.values.some((v) => v.kind === 'keyword' && v.value === "'strict-dynamic'") ? ('strict-dynamic' as const) : ('unsafe-inline' as const);
  if (skippedSources(directive).includes(value)) {
    return { because: directive.name.startsWith('style') ? 'unsafe-inline' : because(directive), forScripts: false };
  }
  if (directive.name === 'default-src' && resolve(policy, 'script-src-elem').governing === directive && ignoredSources(directive, 'script').includes(value)) {
    return { because: because(directive), forScripts: true };
  }
  return undefined;
}
