import { describe, expect, it } from 'vitest';
import { call, connect } from '../testing.ts';

const POLICY = "default-src 'self'; script-src 'self' 'unsafe-inline'";

describe('explain_policy', () => {
  it('writes each report, in each language', async () => {
    const client = await connect();
    for (const language of ['en', 'fr']) {
      const reports = await Promise.all(['simple', 'developer', 'security'].map((audience) => call(client, 'explain_policy', { policy: POLICY, tools: [{ id: 'hotjar' }], audience, language })));
      for (const report of reports) expect(report).toMatch(/hotjar/i);
      expect(new Set(reports).size).toBe(3);
    }
  });

  it('gives the code for a server', async () => {
    expect(await call(await connect(), 'explain_policy', { policy: POLICY, tools: [{ id: 'hotjar' }], deploy: 'nginx' })).toContain('add_header Content-Security-Policy');
  });

  it('says mistakes in how the policy is written beside the report', async () => {
    expect(await call(await connect(), 'explain_policy', { policy: `${POLICY}; scrpt-src 'self'`, audience: 'security' })).toContain('scrpt-src');
  });

  it.each([
    [{ policy: POLICY }, /name them in tools or own_tools/],
    [{ policy: POLICY, audience: 'security', deploy: 'nginx' }, /audience "developer"/],
    [{ policy: POLICY, message: 'chat' }, /audience "simple"/],
    [{ policy: ';', audience: 'security' }, /no directive/],
  ])('says what to do about %j', async (args, message) => {
    await expect(call(await connect(), 'explain_policy', args)).rejects.toThrow(message);
  });
});
