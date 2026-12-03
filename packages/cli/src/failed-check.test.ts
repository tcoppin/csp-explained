import { describe, expect, it, vi } from 'vitest';
import { translator } from '@csp-explained/core/i18n';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main } from './main.ts';

// A check of Google's evaluator that crashes (see the core's security-failed-check.test.ts).
vi.mock('csp_evaluator/dist/evaluator.js', async (original) => {
  const real = await original<typeof import('csp_evaluator/dist/evaluator.js')>();
  return { ...real, DEFAULT_CHECKS: [...real.DEFAULT_CHECKS, () => { throw new TypeError('Invalid URL'); }] };
});

const POLICY = "default-src 'self'; script-src 'self' 'nonce-abcdefgh12345678' 'strict-dynamic'; object-src 'none'; base-uri 'none'";

describe('a check of the evaluator that crashes', () => {
  it("is said as a note that doesn't fail the check, with no place to name", async () => {
    const said = translator('en')('findings.check-failed');
    for (const format of ['text', 'markdown']) {
      const m = memoryIo();
      const code = await main(['check', POLICY, '--format', format], m.io, yamlContent);
      expect(code, format).toBe(0);
      expect(m.stdout, format).toContain(said);
      expect(m.stdout, format).not.toMatch(/: *\n|``/);
    }
  });
});
