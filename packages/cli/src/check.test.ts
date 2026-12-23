import { describe, expect, it } from 'vitest';
import { LOCALES, translator } from '@csp-explained/core/i18n';
import { yamlContent } from '../scripts/content.ts';
import { AUDIENCES } from './check.ts';
import { memoryIo } from './io.ts';
import { cliTranslator } from './i18n.ts';
import { main } from './main.ts';
import { pickTools } from './selection.ts';

async function check(args: string[], options?: Parameters<typeof memoryIo>[0]) {
  const m = memoryIo(options);
  const code = await main(['check', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

/** The core's wording: tested there, taken from there. */
const core = translator('en');

const STRICT = "default-src 'self'; script-src 'self' 'nonce-abcdefgh12345678' 'strict-dynamic'; object-src 'none'; base-uri 'none'";
const OPEN = "default-src 'self'; script-src 'self' 'unsafe-inline'";

describe('csp-explained check', () => {
  it('says when the HTML it was given has no policy, instead of checking the HTML as one', async () => {
    const html = '<!doctype html>\n<html><head><title>Shop</title></head><body></body></html>';
    const { code, stdout, stderr } = await check(['--file', 'index.html'], { files: { '/project/index.html': html } });
    expect(code).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toContain(cliTranslator('en')('cli.errors.noPolicyHtml'));
  });

  it('fails on a blocked tool, says which and why, and gives the change that makes it work', async () => {
    const { code, stdout, stderr } = await check([STRICT, '--tool', 'hotjar'], { env: {} });
    expect(code).toBe(1);
    expect(stderr).toBe('');
    expect(stdout).toContain('✗ Hotjar: blocked by this policy');
    expect(stdout).toContain(`${core('resources.connect')} https://*.hotjar.com: blocked by default-src`);
    expect(stdout).toContain('+ connect-src');
    expect(stdout).toContain("Content-Security-Policy: default-src 'self'");
    expect(stdout).toContain('✗ Failed: 1 tool blocked (Hotjar).');
  });

  it('passes when the tools work and no finding is high', async () => {
    const policy = `${STRICT}; connect-src 'self' https://api.stripe.com; frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com`;
    const { code, stdout } = await check([policy, '--tool', 'stripe:stripe-js', '--origin', 'https://shop.example']);
    expect(stdout).toContain('Stripe.js:');
    expect(stdout).not.toContain('blocked by this policy');
    expect(stdout).toContain('✓ Passed');
    expect(code).toBe(0);
  });

  it('fails on high findings by default, and at the level --fail-on asks for', async () => {
    expect((await check([OPEN])).code).toBe(1);
    expect((await check([OPEN])).stdout).toContain('1 finding rated high or above');
    const medium = "default-src 'self'; script-src 'self' 'unsafe-eval'; object-src 'none'; base-uri 'none'";
    expect((await check([medium])).code).toBe(0);
    expect((await check([medium, '--fail-on', 'medium'])).code).toBe(1);
    const never = await check([OPEN, '--tool', 'hotjar', '--fail-on', 'never']);
    expect(never.code).toBe(0);
    expect(never.stdout).toContain('Nothing fails with --fail-on never.');
  });

  it("doesn't fail on a tool that only needs the page's nonce, or that a report-only policy would only report", async () => {
    const nonce = await check([`${STRICT}; img-src 'self' https://www.googletagmanager.com; connect-src 'self' https://www.googletagmanager.com https://www.google.com`, '--tool', 'google-tag-manager']);
    expect(nonce.stdout).toContain("Google Tag Manager: works only if your pages pass their nonce on to it");
    expect(nonce.code).toBe(0);
    const reported = await check([`Content-Security-Policy-Report-Only: ${STRICT}`, '--tool', 'hotjar']);
    expect(reported.stdout).toContain('Hotjar: would be reported, not blocked');
    expect(reported.stdout).toContain(core('report.reportOnly').split(':')[0]);
    expect(reported.code).toBe(0);
  });

  it('says a tool the enforced policy allows but a report-only policy would report, and names the reporting rule', async () => {
    const both = `Content-Security-Policy: default-src * 'unsafe-inline' 'unsafe-eval' data: blob: wss:\nContent-Security-Policy-Report-Only: ${STRICT}`;
    const text = await check([both, '--tool', 'hotjar', '--fail-on', 'never'], { env: {} });
    expect(text.code).toBe(0);
    expect(text.stdout).toContain('! Hotjar: works, but the report-only policy would still report it');
    expect(text.stdout).toContain(`${core('resources.connect')} https://*.hotjar.com: reported by default-src, not blocked`);

    const json = JSON.parse((await check([both, '--tool', 'hotjar', '--format', 'json'])).stdout);
    expect(json.version).toBe(3);
    expect(json.tools[0]).toMatchObject({ verdict: 'reported', failing: false });
    expect(json.tools[0].requirements.find((r: { source: string }) => r.source === 'https://*.hotjar.com')).toMatchObject({ verdict: 'reported', directive: 'default-src' });
  });

  it('reads the policy as text, from a file (headers or HTML too) or piped in', async () => {
    const files = { '/project/headers.txt': `HTTP/2 200\ncontent-security-policy: ${OPEN}\n`, '/project/page.html': `<meta http-equiv="Content-Security-Policy" content="${OPEN}">` };
    for (const args of [['--file', 'headers.txt'], ['-f', '/project/page.html'], []]) {
      const { stdout, code } = await check(args, { files, stdin: OPEN });
      expect(stdout, args.join(' ')).toContain("script-src 'unsafe-inline'");
      expect(code).toBe(1);
    }
  });

  it("says a mistake in how the policy is written once, under things to check; only the security review repeats it", async () => {
    const typo = "default-src 'self'; scritp-src https://a.example; object-src 'none'; base-uri 'none'";
    const developer = await check([typo]);
    expect(developer.stdout.match(/scritp-src/g)).toHaveLength(1);
    expect(developer.stdout).toContain('0 high, 1 medium');
    const security = await check([typo, '--audience', 'security']);
    expect(security.stdout.match(/scritp-src/g)!.length).toBeGreaterThan(1);
    // When it fails the check, the result names it, so it is listed too.
    const failing = await check([typo, '--fail-on', 'medium']);
    expect(failing.code).toBe(1);
    expect(failing.stdout).toContain('Medium: scritp-src');
  });

  it.each([
    ['no policy', [], 'No policy to check'],
    ['two policies', [OPEN, '--file', 'x.txt'], 'Give the policy once'],
    ['a missing file', ['--file', 'missing.txt'], 'There is no file missing.txt.'],
    ['an error message instead of the policy', [`Refused to load the script 'https://x.example/a.js' because it violates the following Content Security Policy directive: "script-src 'self'"`], 'This is an error message, not your policy'],
    ['text without a directive', ['  '], 'There is no directive in this text'],
    ['headers without a policy', ['HTTP/2 200\ncache-control: no-cache, private\nvary: accept, origin'], "the page doesn't send a policy"],
    ['a redirect without a policy', ['HTTP/2 301\nlocation: https://example.com/\naccept-ch: DPR, RTT'], 'add -L to follow redirects'],
    ['a tool we don\'t know, with close ones', [OPEN, '--tool', 'hotjr'], 'There is no "hotjr" tool. Did you mean: hotjar (Hotjar)?'],
    ['a feature the tool doesn\'t have', [OPEN, '--tool', 'hotjar:heatmapz'], 'Hotjar has no "heatmapz" feature. Its features: tracking.'],
    ['an address the tool doesn\'t ask for', [OPEN, '--tool', 'hotjar:tracking,site=1'], 'Hotjar has no "site" address to fill in'],
    ['an address it can\'t read', [OPEN, '--tool', 'kameleoon:sitecode=not a code!'], '"not a code!" isn\'t an address Kameleoon can use for sitecode'],
    ['a site address that isn\'t one', [OPEN, '--origin', 'shop'], '"shop" isn\'t a site address'],
    ['a level that doesn\'t exist', [OPEN, '--fail-on', 'critical'], '--fail-on can\'t be "critical". Choices: high, medium, low, never.'],
    ['an audience that doesn\'t exist', [OPEN, '--audience', 'boss'], '--audience can\'t be "boss"'],
  ])('stops with code 2 on %s', async (_, args, message) => {
    const { code, stdout, stderr } = await check(args);
    expect(stderr).toContain(message);
    expect(stdout).toBe('');
    expect(code).toBe(2);
  });

  it('speaks in the voice asked for', async () => {
    expect((await check([OPEN])).stdout).toContain(core('findings.script-unsafe-inline', { directive: 'script-src' }));
    expect((await check([OPEN, '--audience', 'simple'])).stdout).toContain(core('risks.script-unsafe-inline', { directive: 'script-src' }));
  });

  it('only colours a terminal, and says everything in words too', async () => {
    const plain = await check([STRICT, '--tool', 'hotjar']);
    const coloured = await check([STRICT, '--tool', 'hotjar'], { colour: true });
    expect(plain.stdout).not.toContain('\x1b[');
    expect(coloured.stdout).toContain('\x1b[31m');
    expect(coloured.stdout.replace(/\x1b\[\d+m/g, '')).toBe(plain.stdout);
  });

  it.each(LOCALES)('has every text it needs, for every tool and voice (%s)', async (locale) => {
    const { vendors } = await yamlContent(locale);
    const tools = vendors.flatMap((v) => ['--tool', `${v.id}:${v.features.map((f) => f.id).join(',')}`]);
    for (const policy of [OPEN, STRICT, `Content-Security-Policy-Report-Only: ${STRICT}`, `${OPEN}\nContent-Security-Policy-Report-Only: ${STRICT}; report-uri /r`]) {
      for (const [audience, format] of AUDIENCES.flatMap((a) => [[a, 'text'], [a, 'markdown']])) {
        const { stdout, stderr } = await check([policy, ...tools, '--audience', audience!, '--format', format!, '--lang', locale, '--origin', 'https://shop.example']);
        expect(stderr).toBe('');
        expect(stdout).not.toMatch(/(^|[\s(])(cli|report|issues|findings|risks|resources|analyzer)\.[a-z][\w-]*\.?[\w-]*(\s|$)|\{\w+\}|undefined/m);
      }
    }
  });
});

describe('--tool', () => {
  it('takes features and the addresses of your account, several hosts included', async () => {
    const { vendors } = await yamlContent('en');
    expect(pickTools(vendors, ['google-ads:conversions,country-domain=google.fr,google.de'])).toEqual({
      picked: { 'google-ads': ['conversions', `country-domain=${encodeURIComponent('google.fr,google.de')}`] },
    });
    expect(pickTools(vendors, ['kameleoon:sitecode=abc123def4'])).toEqual({
      picked: { kameleoon: [...vendors.find((v) => v.id === 'kameleoon')!.features.filter((f) => f.default).map((f) => f.id), 'sitecode=abc123def4'] },
    });
  });

  it("puts the site's preselected features in when none is named, and merges a tool named twice", async () => {
    const { vendors } = await yamlContent('en');
    const preselected = vendors.find((v) => v.id === 'google-ads')!.features.filter((f) => f.default).map((f) => f.id);
    expect(pickTools(vendors, ['google-ads'])).toEqual({ picked: { 'google-ads': preselected } });
    expect(pickTools(vendors, ['google-ads:floodlight', 'google-ads:conversions'])).toEqual({ picked: { 'google-ads': ['floodlight', 'conversions'] } });
  });
});

describe('csp-explained.json', () => {
  const config = (json: object) => ({ '/project/csp-explained.json': JSON.stringify(json) });

  it("checks the tools the catalogue doesn't know, in ownTools, like its own", async () => {
    const { code, stdout } = await check(["default-src 'self'"], { files: config({ ownTools: [{ name: 'Our CDN', needs: { img: ['https://cdn.shop.example'] } }] }) });
    expect(code).toBe(1);
    expect(stdout).toContain(`Our CDN: ${cliTranslator('en')('report.verdict.blocked')}`);
    expect(stdout).toContain("img-src 'self' https://cdn.shop.example");
    const invalid = await check(["default-src 'self'"], { files: config({ ownTools: [{ name: 'Our CDN', needs: { img: ['self'] } }] }) });
    expect(invalid.code).toBe(2);
  });

  it('gives the options, and the options given on the command line win', async () => {
    const files = { ...config({ file: 'csp/policy.txt', tools: ['hotjar'], lang: 'fr', failOn: 'never' }), '/project/csp/policy.txt': STRICT };
    const fromFile = await check([], { files });
    expect(fromFile.stdout).toContain('Hotjar : bloqué par cette politique');
    expect(fromFile.code).toBe(0);
    const overridden = await check([OPEN, '--tool', 'stripe', '--fail-on', 'high', '--lang', 'en'], { files });
    expect(overridden.stdout).toContain('Stripe.js: blocked by this policy');
    expect(overridden.stdout).not.toContain('Hotjar');
    expect(overridden.code).toBe(1);
  });

  it('reads its file relative to itself, and takes piped input before it, unless the input is empty', async () => {
    const files = { '/project/config/checks.json': JSON.stringify({ file: '../policy.txt' }), '/project/policy.txt': OPEN };
    expect((await check(['--config', 'config/checks.json'], { files })).stdout).toContain("script-src 'unsafe-inline'");
    expect((await check(['--config', 'config/checks.json'], { files, stdin: STRICT })).code).toBe(0);
    expect((await check(['--config', 'config/checks.json'], { files, stdin: '\n' })).code).toBe(1);
  });

  it.each([
    ['a --config file that is missing', ['--config', 'nope.json'], {}, 'There is no file nope.json.'],
    ['broken JSON', [], { '/project/csp-explained.json': '{ tools: [] }' }, "csp-explained.json isn't valid JSON"],
    ['a list instead of an object', [], { '/project/csp-explained.json': '[]' }, 'csp-explained.json should hold an object'],
    ['an option that doesn\'t exist', [], config({ fail_on: 'low' }), 'csp-explained.json has a "fail_on" option, which doesn\'t exist. Options: file, url, origin, failOn, audience, format, lang, tools, ownTools.'],
    ['a number for a text', [], config({ origin: 42 }), 'In csp-explained.json, "origin" should be text.'],
    ['tools as an object', [], config({ tools: { hotjar: ['tracking'] } }), '"tools" should be a list of tools written as for --tool'],
  ])('stops with code 2 on %s', async (_, args, files, message) => {
    const { code, stderr } = await check([OPEN, ...args], { files });
    expect(stderr).toContain(message);
    expect(code).toBe(2);
  });

  it('accepts a $schema key, for editors', async () => {
    expect((await check([STRICT], { files: config({ $schema: './schema.json', tools: [] }) })).code).toBe(0);
  });
});
