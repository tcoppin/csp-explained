import { describe, expect, it } from 'vitest';
import { call, connect } from '../testing.ts';

describe('compare_policies', () => {
  it('says what a change does, the risks it brings and what it does to tools', async () => {
    const { parts } = await call(await connect(), 'compare_policies', {
      before: "default-src 'self' https://static.hotjar.com",
      after: "default-src 'self' https://static.hotjar.com; script-src 'self' 'unsafe-inline'",
      tools: [{ id: 'hotjar' }],
    });
    expect(parts).toHaveLength(1);
    expect(parts[0].summary.length).toBeGreaterThan(0);
    expect(parts[0].changes[0].effects.join(' ')).toContain("'unsafe-inline'");
    expect(parts[0].new_findings.map((f: { value?: string }) => f.value)).toContain("'unsafe-inline'");
    const moved = parts[0].tools[0].moved;
    expect(moved).toContainEqual({ type: 'script', source: 'https://static.hotjar.com', before: 'allowed', after: 'blocked' });
  });

  it('finds nothing in a policy written another way', async () => {
    const { parts } = await call(await connect(), 'compare_policies', { before: "script-src 'self'; img-src *", after: "img-src *;  script-src 'self'" });
    expect(parts[0]).toMatchObject({ summary: [], new_findings: [], fixed_findings: [] });
  });

  it('says which side has no policy', async () => {
    const client = await connect();
    await expect(call(client, 'compare_policies', { before: ';', after: "img-src 'self'" })).rejects.toThrow(/before: there is no directive/);
    await expect(call(client, 'compare_policies', { before: "img-src 'self'", after: ';' })).rejects.toThrow(/after: there is no directive/);
  });

  it('compares a configuration part by part', async () => {
    const conf = (extra: string) => `server {\n  add_header Content-Security-Policy "script-src 'self'${extra}";\n}`;
    const { parts } = await call(await connect(), 'compare_policies', { before: conf(''), after: conf(" 'unsafe-eval'"), filename: 'nginx.conf' });
    expect(parts[0].new_findings.map((f: { value?: string }) => f.value)).toContain("'unsafe-eval'");
  });
});
