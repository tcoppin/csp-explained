import { describe, expect, it } from 'vitest';
import { analyze, selectionsOf } from '@csp-explained/core';
import { yamlContent } from '../../scripts/content.ts';
import { call, connect } from '../testing.ts';

const STRICT = "default-src 'self'; script-src 'self' 'nonce-abcdefgh12345678' 'strict-dynamic'; object-src 'none'; base-uri 'none'";

describe('check_policy', () => {
  it('says what blocks a tool, and gives the policy that lets it work', async () => {
    const client = await connect();
    const { parts } = await call(client, 'check_policy', { policy: "default-src 'self'", tools: [{ id: 'hotjar' }] });
    expect(parts).toHaveLength(1);
    const [tool] = parts[0].check.tools;
    expect(tool).toMatchObject({ id: 'hotjar', verdict: 'blocked' });
    expect(tool.not_allowed).toContainEqual({ type: 'script', source: 'https://static.hotjar.com', verdict: 'blocked', directive: 'default-src' });
    const fixed = parts[0].check.change.policies[0].policy;
    const after = await call(client, 'check_policy', { policy: fixed, tools: [{ id: 'hotjar' }] });
    expect(after.parts[0].check.tools[0]).toMatchObject({ verdict: 'allowed', not_allowed: [] });
    expect(after.parts[0].check.change).toBeUndefined();
  });

  it('decides as the core does', async () => {
    const { vendors } = await yamlContent('en');
    const a = analyze(STRICT, selectionsOf(vendors, { hotjar: ['tracking'] }));
    const { check } = (await call(await connect(), 'check_policy', { policy: STRICT, tools: [{ id: 'hotjar', features: ['tracking'] }], audience: 'security' })).parts[0];
    expect(check.tools[0].verdict).toBe(a.vendors[0]!.verdict);
    expect(check.findings.map((f: { level: string }) => f.level)).toEqual(a.findings.map((f) => f.level));
  });

  it('checks tools the catalogue does not know', async () => {
    const { parts } = await call(await connect(), 'check_policy', { policy: "script-src 'self'", own_tools: [{ name: 'Our CDN', needs: { script: ['https://cdn.example.net'] } }] });
    expect(parts[0].check.tools[0]).toMatchObject({ name: 'Our CDN', verdict: 'blocked' });
  });

  it("checks each part of a server's configuration on its own", async () => {
    const policy = `server {
  add_header Content-Security-Policy "script-src 'self'";
  location /a/ {
    add_header X-Test 1;
  }
}`;
    const { parts } = await call(await connect(), 'check_policy', { policy, filename: 'nginx.conf' });
    expect(parts.map((p: { check?: object }) => p.check !== undefined)).toEqual([true, false]);
    expect(parts[1].where).toContain('location /a/');
    expect(parts[1].notes.length).toBeGreaterThan(0);
  });

  it('explains in French, in plain words', async () => {
    const { parts } = await call(await connect(), 'check_policy', { policy: "script-src 'unsafe-inline'", tools: [{ id: 'hotjar' }], audience: 'simple', language: 'fr' });
    expect(parts[0].check.tools[0].text).toContain('politique');
  });

  it.each([
    [{ policy: ' ; ' }, /no directive/],
    [{ policy: '<html><head></head></html>' }, /no Content-Security-Policy <meta>/],
    [{ policy: 'HTTP/2 200\nserver: x' }, /doesn't send one/],
    [{ policy: `Refused to load the script 'https://a.example/x.js' because it violates the following Content Security Policy directive: "script-src 'self'".` }, /explain_violations/],
    [{ policy: "script-src 'self'", origin: 'shop' }, /origin/],
    [{ policy: "script-src 'self'", tools: [{ id: 'hotjar', features: ['nope'] }] }, /Its features: tracking/],
    [{ policy: "script-src 'self'", tools: [{ id: 'hotjar', fields: { a: 'b' } }] }, /Its fields: none/],
    [{ policy: "script-src 'self'", own_tools: [{ name: 'X', needs: { script: ['self'] } }] }, /browsers don't understand self/],
  ])('says what to do about %j', async (args, message) => {
    await expect(call(await connect(), 'check_policy', args)).rejects.toThrow(message);
  });
});
