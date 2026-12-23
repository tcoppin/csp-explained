import { describe, expect, it } from 'vitest';
import { call, connect } from '../testing.ts';

const CONSOLE = `Refused to load the script 'https://static.hotjar.com/c/hotjar-1.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
const report = (over: Record<string, unknown>) =>
  JSON.stringify({
    'csp-report': {
      'document-uri': 'https://shop.example/cart',
      'violated-directive': 'script-src-elem',
      'effective-directive': 'script-src-elem',
      'original-policy': "script-src 'self' 'report-sample'; report-uri /csp",
      disposition: 'enforce',
      'blocked-uri': 'https://static.hotjar.com/c/hotjar-1.js',
      'status-code': 200,
      ...over,
    },
  });

describe('explain_violations', () => {
  it('explains a console message, with the line to change', async () => {
    const r = await call(await connect(), 'explain_violations', { text: CONSOLE });
    expect(r).toMatchObject({ source: 'console', items: [{ from_site: true, reported_only: false, tools: [{ id: 'hotjar' }] }] });
    expect(r.items[0].explanation.length).toBeGreaterThan(0);
    expect(r.lines[0]).toMatchObject({ action: 'replace', directive: 'script-src', line: expect.stringContaining('https://static.hotjar.com') });
  });

  it('reads reports: counts, unknown addresses, and extensions set apart', async () => {
    const text = [report({}), report({}), report({ 'blocked-uri': 'https://cdn-shop.net/x.js' }), report({ 'blocked-uri': 'chrome-extension', 'source-file': 'chrome-extension' })].join('\n');
    const client = await connect();
    const r = await call(client, 'explain_violations', { text });
    expect(r).toMatchObject({ source: 'reports', reports: { read: 4 }, set_apart: [{ reports: 1 }] });
    const about = (address: string, from: typeof r) => from.items.find((i: { address?: string }) => i.address?.includes(address));
    expect(about('hotjar', r)).toMatchObject({ times: 2, pages: ['/cart'] });
    expect(about('cdn-shop', r).unknown_address).toBe(true);
    expect(JSON.stringify(r.lines)).not.toContain('cdn-shop.net');

    const own = await call(client, 'explain_violations', { text, own_domains: ['cdn-shop.net'] });
    expect(about('cdn-shop', own).unknown_address).toBeUndefined();
    expect(JSON.stringify(own.lines)).toContain('cdn-shop.net');
  });

  it('gives samples of the blocked code only when asked', async () => {
    const text = report({ 'blocked-uri': 'inline', 'script-sample': 'var visitor = "Ada"' });
    const client = await connect();
    expect(JSON.stringify(await call(client, 'explain_violations', { text }))).not.toContain('Ada');
    expect((await call(client, 'explain_violations', { text, include_samples: true })).items[0].samples).toEqual(['var visitor = "Ada"']);
  });

  it.each([
    [{ text: "default-src 'self'" }, /check_policy/],
    [{ text: 'nothing here' }, /no Content-Security-Policy message/],
    [{ text: CONSOLE, own_domains: ['nope'] }, /isn't a domain/],
    [{ text: CONSOLE, since: '2026-02-30' }, /isn't a day/],
  ])('says what to do about %j', async (args, message) => {
    await expect(call(await connect(), 'explain_violations', args)).rejects.toThrow(message);
  });
});
