import { describe, expect, it } from 'vitest';
import { LOCALES } from '@csp-explained/core/i18n';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main } from './main.ts';

async function tools(args: string[], options?: Parameters<typeof memoryIo>[0]) {
  const m = memoryIo(options);
  const code = await main(['tools', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

describe('csp-explained tools', () => {
  it('lists every tool by category, with the credit the catalogue asks for', async () => {
    const { vendors } = await yamlContent('en');
    const { code, stdout } = await tools([]);
    expect(code).toBe(0);
    for (const v of vendors) expect(stdout).toMatch(new RegExp(`^  ${v.id} +${v.name.replace(/[()]/g, '\\$&')}$`, 'm'));
    expect(stdout).toMatch(/^Tag management$/m);
    expect(stdout).toContain('Vendor catalogue from CSP Explained (https://csp-explained.com), CC BY 4.0');
  });

  it('finds tools by name, initials or category', async () => {
    expect((await tools(['ga4'])).stdout).toContain('google-analytics');
    const analytics = (await tools(['analytics'])).stdout;
    expect(analytics).toContain('matomo');
    expect(analytics).not.toContain('stripe');
  });

  it('shows one tool in full: what to write after --tool, and where it comes from', async () => {
    const { code, stdout } = await tools(['google-ads']);
    expect(code).toBe(0);
    expect(stdout).toContain('Google Ads (google-ads)');
    expect(stdout).toContain('    conversions (preselected): ');
    expect(stdout).toContain('    country-domain=…: ');
    expect(stdout).toContain('csp-explained check --tool google-ads:conversions,country-domain=google.fr');
    expect(stdout).toContain('Sources: https://developers.google.com/tag-platform/security/guides/csp');
    expect(stdout).toContain('Page: https://csp-explained.com/vendors/google-ads');
  });

  it('says what it can\'t find, with close tools', async () => {
    const { code, stdout, stderr } = await tools(['hotjr']);
    expect([code, stdout]).toEqual([2, '']);
    expect(stderr).toContain('Did you mean: hotjar (Hotjar)?');
    expect((await tools(['google', 'ads'])).code).toBe(2);
  });

  it.each(LOCALES)('has every text it needs, for every tool (%s)', async (locale) => {
    const { vendors } = await yamlContent(locale);
    for (const v of [undefined, ...vendors.map((x) => x.id)]) {
      const { stdout, stderr } = await tools([...(v ? [v] : []), '--lang', locale]);
      expect(stderr).toBe('');
      expect(stdout).not.toMatch(/(^|\s)(cli|categories)\.[a-z]|\{\w+\}/m);
    }
  });
});
