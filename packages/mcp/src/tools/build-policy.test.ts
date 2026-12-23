import { describe, expect, it } from 'vitest';
import { call, connect } from '../testing.ts';

describe('build_policy', () => {
  it("builds a policy the tools work with, as check_policy says", async () => {
    const client = await connect();
    const tools = [{ id: 'hotjar' }, { id: 'stripe' }];
    const built = await call(client, 'build_policy', { tools });
    expect(built.needs.map((n: { for: string }) => n.for)).toEqual(expect.arrayContaining(['Hotjar', expect.stringContaining('Stripe')]));
    const { parts } = await call(client, 'check_policy', { policy: built.policy, tools });
    expect(parts[0].check.tools.map((t: { verdict: string }) => t.verdict)).toEqual(['allowed', 'allowed']);
  });

  it('starts from the current policy and keeps what it has', async () => {
    const built = await call(await connect(), 'build_policy', { policy: "script-src 'self' https://keep.example", own_tools: [{ name: 'Ours', needs: { script: ['https://cdn.example.net'] } }] });
    expect(built.policy).toMatch(/https:\/\/keep\.example.*https:\/\/cdn\.example\.net/);
    expect(built.needs).toContainEqual(expect.objectContaining({ for: 'Ours', type: 'script', outcome: 'added' }));
  });

  it('gives the code for a server, and says to replace the nonce', async () => {
    const built = await call(await connect(), 'build_policy', { start: 'nonce', deploy: 'nginx' });
    expect(built.policy).toContain("'strict-dynamic'");
    expect(built.code).toContain('add_header');
    expect(built.notes.length).toBeGreaterThan(1);
  });

  it('allows inline code by hash, from a page or from a hash', async () => {
    const client = await connect();
    const fromPage = await call(client, 'build_policy', { html: ['<html><head><script>alert(1)</script></head></html>'] });
    const hash = /'(sha256-[^']+)'/.exec(fromPage.policy)![1]!;
    expect(fromPage.policy).not.toContain("'unsafe-inline'");
    expect((await call(client, 'build_policy', { hashes: [{ need: 'inline-scripts', hash }] })).policy).toContain(hash);
  });

  it.each([
    [{ policy: "script-src 'self'", start: 'nonce' }, /not both/],
    [{ older_browsers: true }, /goes with start "nonce"/],
    [{ hashes: [{ need: 'inline-scripts', hash: 'sha256-abc' }] }, /too short/],
    [{ html: ['alert(1)'] }, /isn't HTML/],
    [{ policy: ';' }, /no directive/],
  ])('says what to do about %j', async (args, message) => {
    await expect(call(await connect(), 'build_policy', args)).rejects.toThrow(message);
  });
});
