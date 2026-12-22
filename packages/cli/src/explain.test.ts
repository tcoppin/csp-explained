import { describe, expect, it } from 'vitest';
import { analyze, selectionsOf } from '@csp-explained/core';
import { translator } from '@csp-explained/core/i18n';
import { developerReport, itRequest, securityReport } from '@csp-explained/core/reports';
import { cliTranslator } from './i18n.ts';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main } from './main.ts';
import { pickTools } from './selection.ts';

async function explain(args: string[], options: Parameters<typeof memoryIo>[0] = {}) {
  const m = memoryIo(options);
  const code = await main(['explain', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

/** The core's wording: tested there, taken from there. */
const core = translator('en');
const cli = cliTranslator('en');

const POLICY = "default-src 'self'; script-src 'self'; object-src 'none'";

/** The analysis the site would make of this policy with these tools (all their features). */
async function analysis(policy: string, tools: string[], origin?: string, locale: 'en' | 'fr' = 'en') {
  const { vendors } = await yamlContent(locale);
  const picked = pickTools(vendors, tools);
  if ('error' in picked) throw new Error(picked.error.code);
  return analyze(policy, selectionsOf(vendors, picked.picked), origin);
}

describe('csp-explained explain', () => {
  it("writes the reports for the tools the catalogue doesn't know too, in ownTools", async () => {
    const files = { '/project/csp-explained.json': JSON.stringify({ ownTools: [{ name: 'Our CDN', needs: { img: ['https://cdn.shop.example'] } }] }) };
    const { code, stdout } = await explain([POLICY, '--audience', 'simple'], { files });
    expect(code).toBe(0);
    expect(stdout).toContain('Our CDN');
    expect(stdout).toContain('https://cdn.shop.example');
  });

  it('writes the developer report by default: the change to make, as the site words it', async () => {
    const { code, stdout, stderr } = await explain([POLICY, '--tool', 'hotjar']);
    expect(code).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toBe(`${developerReport(await analysis(POLICY, ['hotjar']), core)}\n`);
    expect(stdout).toContain('+ connect-src');
    expect(stdout).not.toContain(core('report.developer.deploy'));
  });

  it('says where to set the policy with --deploy', async () => {
    const { code, stdout } = await explain([POLICY, '-t', 'hotjar', '--deploy', 'netlify']);
    expect(code).toBe(0);
    expect(stdout).toBe(`${developerReport(await analysis(POLICY, ['hotjar']), core, 'netlify')}\n`);
    expect(stdout).toContain(`${core('report.developer.targets.netlify')}: ${core('report.developer.targetCaptions.netlify')}\n\n\`\`\`\n/*\n  Content-Security-Policy: default-src 'self'`);
  });

  it('writes the message to IT, in each format and language, naming the site given with --origin', async () => {
    const email = await explain([POLICY, '-t', 'hotjar', '--audience', 'simple', '--origin', 'https://shop.example']);
    expect(email.code).toBe(0);
    const a = await analysis(POLICY, ['hotjar'], 'https://shop.example');
    expect(email.stdout).toBe(`${itRequest(a, core, { format: 'email', site: 'https://shop.example', toolUrl: 'https://csp-explained.com/' })}\n`);
    expect(email.stdout).toContain('https://shop.example');

    const chat = await explain([POLICY, '-t', 'hotjar', '--audience', 'simple', '--message', 'chat']);
    expect(chat.stdout).toBe(`${itRequest(await analysis(POLICY, ['hotjar']), core, { format: 'chat', toolUrl: 'https://csp-explained.com/' })}\n`);

    const fr = await explain([POLICY, '-t', 'hotjar', '--audience', 'simple', '--message', 'ticket', '--lang', 'fr']);
    const t = translator('fr');
    expect(fr.stdout).toBe(`${itRequest(await analysis(POLICY, ['hotjar'], undefined, 'fr'), t, { format: 'ticket', toolUrl: 'https://csp-explained.com/fr/' })}\n`);
    expect(fr.stdout).toContain(t('report.simple.ourSite'));
  });

  it('writes the security review, which needs no tool', async () => {
    const { code, stdout } = await explain([POLICY, '--audience', 'security']);
    expect(code).toBe(0);
    expect(stdout).toBe(`${securityReport(await analysis(POLICY, []), core)}\n`);
    // With tools, it adds what their change would bring.
    const tools = await explain([POLICY, '--audience', 'security', '-t', 'hotjar']);
    expect(tools.stdout).toContain(core('report.security.introduced'));
  });

  it("doesn't fail on a policy that blocks a tool: check is what fails", async () => {
    const { code, stdout } = await explain([POLICY, '-t', 'hotjar', '--audience', 'security']);
    expect(code).toBe(0);
    expect(stdout).toContain('script-src');
  });

  it('reads the policy from a file, from a pipe, and from the config file', async () => {
    const headers = `HTTP/2 200\ncontent-security-policy: ${POLICY}\n`;
    const expected = `${developerReport(await analysis(headers, ['hotjar']), core)}\n`;
    expect((await explain(['--file', 'headers.txt', '-t', 'hotjar'], { files: { '/project/headers.txt': headers } })).stdout).toBe(expected);
    expect((await explain(['-t', 'hotjar'], { stdin: headers })).stdout).toBe(expected);
    const files = { '/project/csp-explained.json': JSON.stringify({ file: 'headers.txt', tools: ['hotjar'], audience: 'security', failOn: 'never', format: 'sarif' }), '/project/headers.txt': headers };
    const configured = await explain([], { files });
    expect(configured.code).toBe(0);
    expect(configured.stdout).toBe(`${securityReport(await analysis(headers, ['hotjar']), core)}\n`);
    // What is given on the command line wins.
    expect((await explain(['--audience', 'developer'], { files })).stdout).toBe(expected);
  });

  it("writes a report for each part of a server's configuration, under the name check gives it", async () => {
    const two = `server {\n    add_header Content-Security-Policy "${POLICY}" always;\n    location /admin/ {\n        add_header X-Frame-Options DENY;\n    }\n    location /api/ {\n        add_header Content-Security-Policy "default-src 'none'" always;\n    }\n}\n`;
    const { code, stdout, stderr } = await explain(['--file', 'site.conf', '-t', 'hotjar', '--deploy', 'nginx'], { files: { '/project/site.conf': two } });
    expect([code, stderr]).toEqual([0, '']);
    const parts = stdout.split('\n━━ ');
    expect(parts[0]).toBe(`${cli('cli.config.title', { file: 'site.conf', format: 'nginx', count: 3 })}\n`);
    expect(parts[1]).toMatch(/^server \(line 1\)\n/);
    expect(parts[1]).toContain('+ connect-src');
    // nginx drops the server's policy where a location adds its own headers: that part sends none.
    expect(parts[2]).toContain('location /admin/');
    expect(parts[2]).toContain(core('config.notes.not-inherited'));
    expect(parts[2]).toContain(core('config.noPolicy'));
    expect(parts[3]).toContain('location /api/');
    expect(parts[3]).toContain('add_header Content-Security-Policy "default-src');
  });

  it('says what is wrong in how the policy is written on stderr, leaving the report alone on stdout', async () => {
    const typo = "default-src 'self'; scirpt-src 'self'";
    const { code, stdout, stderr } = await explain([typo, '-t', 'hotjar']);
    expect(code).toBe(0);
    expect(stdout).toBe(`${developerReport(await analysis(typo, ['hotjar']), core)}\n`);
    expect(stderr).toMatch(new RegExp(`^${core('issues.title')}\\n  ! ${core('issues.level.check')}: .*scirpt-src`));
  });

  it("refuses what it can't write", async () => {
    const usage = async (args: string[], message: string, options?: Parameters<typeof memoryIo>[0]) => {
      const { code, stdout, stderr } = await explain(args, options);
      expect([code, stdout, stderr]).toEqual([2, '', `${message}\n`]);
    };
    await usage([POLICY], cli('cli.errors.explain.noTools'));
    await usage([POLICY, '--audience', 'simple'], cli('cli.errors.explain.noTools'));
    await usage(['-t', 'hotjar'], cli('cli.errors.explain.none'));
    await usage([POLICY, '-t', 'hotjar', '--message', 'chat'], cli('cli.errors.explain.message'));
    await usage([POLICY, '-t', 'hotjar', '--audience', 'security', '--deploy', 'nginx'], cli('cli.errors.explain.deploy'));
    await usage([POLICY, '-t', 'hotjar', '--deploy', 'iis'], cli('cli.errors.choice', { option: '--deploy', value: 'iis', choices: 'nginx, apache, cloudfront, netlify, vercel, express, meta' }));
    await usage([POLICY, '-t', 'hotjar', '--audience', 'simple', '--message', 'fax'], cli('cli.errors.choice', { option: '--message', value: 'fax', choices: 'email, chat, ticket' }));
    await usage([POLICY, '-t', 'hotjar', '--origin', 'shop'], cli('cli.errors.origin', { origin: 'shop' }));
    await usage([POLICY, '-t', 'zzqxv'], cli('cli.errors.tool.unknownAlone', { tool: 'zzqxv' }));
    await usage([POLICY, '-t', 'hotjar', '--file', 'p.txt'], cli('cli.errors.twoPolicies'));
    // Headers without a policy, as from curl -sI: there is nothing to explain.
    await usage(['HTTP/2 200\ncontent-type: text/html', '-t', 'hotjar'], cli('cli.errors.noPolicyFound'));
  });
});
