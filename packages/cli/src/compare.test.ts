import { describe, expect, it } from 'vitest';
import { translator } from '@csp-explained/core/i18n';
import { cliTranslator } from './i18n.ts';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main } from './main.ts';

async function compare(args: string[], options: Parameters<typeof memoryIo>[0] = {}) {
  const m = memoryIo(options);
  const code = await main(['compare', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

/** The core's wording: tested there, taken from there. */
const core = translator('en');
const cli = cliTranslator('en');

const BEFORE = "default-src 'self'; script-src 'self' 'nonce-r4nd0mR4nd0mR4nd0m'; object-src 'none'; base-uri 'none'";
/** Hotjar's scripts allowed, with 'unsafe-inline': a high finding. */
const AFTER = "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.hotjar.com; object-src 'none'; base-uri 'none'";
/** A safe change: images from a CDN, framing forbidden. */
const SAFE = `${BEFORE}; img-src 'self' https://cdn.shop.example; frame-ancestors 'none'`;

describe('csp-explained compare', () => {
  it('says what changes for each kind of content, and fails on a finding the change adds', async () => {
    const { code, stdout, stderr } = await compare([BEFORE, AFTER]);
    expect(stderr).toBe('');
    expect(code).toBe(1);
    expect(stdout).toContain(`${core('resources.script')}: ${core('compare.changes.newlyAllowed')} 'unsafe-inline' https://static.hotjar.com. ${core('compare.changes.nonce.removed')}`);
    expect(stdout).toContain(`${core('compare.security.introduced')}\n\n✗ ${core('report.security.level.high')}: script-src 'unsafe-inline'`);
    expect(stdout).toContain(`✗ ${cli('cli.result.failed', { reasons: cli('cli.compare.result.introduced', { count: 1, level: 'high' }) })}`);
  });

  it('passes a change that adds no risk, and says which rule decides from then on', async () => {
    const { code, stdout } = await compare([BEFORE, SAFE]);
    expect(code).toBe(0);
    expect(stdout).toContain(`${core('resources.img')}: ${core('compare.changes.newlyAllowed')} https://cdn.shop.example (${core('compare.changes.decidedBy', { after: 'img-src', before: 'default-src' })})`);
    expect(stdout).toContain(`${core('compare.changes.other')}\n  - frame-ancestors: ${core('compare.changes.ruleAdded')} 'none'`);
    expect(stdout).toContain(core('compare.security.noneIntroduced'));
    expect(stdout).toContain(`✓ ${cli('cli.compare.result.passed', { level: 'high' })}`);
    // For everyone, without the rules' names.
    expect((await compare([BEFORE, SAFE, '--audience', 'simple'])).stdout).not.toContain('decided by');
  });

  it('says when nothing changes', async () => {
    const { code, stdout } = await compare([BEFORE, `${BEFORE.replaceAll('; ', ';  ')}`]);
    expect(code).toBe(0);
    expect(stdout).toContain(core('compare.changes.nothing'));
    expect(stdout).toContain(core('compare.notice.nonceSame'));
  });

  it('fails when the change holds back one of your tools, and says what changed for it', async () => {
    const allowed = "default-src 'self'; script-src 'self' https://static.hotjar.com https://script.hotjar.com 'unsafe-inline'; connect-src 'self' https://*.hotjar.com https://*.hotjar.io wss://*.hotjar.com; img-src 'self' https://*.hotjar.com; font-src 'self' https://script.hotjar.com; style-src 'self' https://static.hotjar.com https://script.hotjar.com 'unsafe-inline'";
    const without = allowed.replace("connect-src 'self' https://*.hotjar.com https://*.hotjar.io wss://*.hotjar.com", "connect-src 'self'");
    const { code, stdout } = await compare([allowed, without, '--tool', 'hotjar']);
    expect(code).toBe(1);
    expect(stdout).toContain(`✗ Hotjar: ${cli('cli.verdict.blocked')}\n    ${core('compare.tools.was', { verdict: cli('cli.verdict.allowed') })}`);
    expect(stdout).toContain(`${core('resources.connect')} https://*.hotjar.com: ${cli('cli.verdict.blocked')}`);
    expect(stdout).toContain(cli('cli.compare.result.worse', { count: 1, tools: 'Hotjar' }));
    expect((await compare([allowed, without, '-t', 'hotjar', '--fail-on', 'never'])).code).toBe(0);
    // The other way round, the change lets the tool work: nothing fails, even at the strictest level.
    const better = await compare([without, allowed, '-t', 'hotjar', '--fail-on', 'low']);
    expect(better.code).toBe(0);
    expect(better.stdout).toContain(`✓ Hotjar: ${cli('cli.verdict.allowed')}\n    ${core('compare.tools.was', { verdict: cli('cli.verdict.blocked') })}`);
  });

  it('reads each side from a file, a page, a pipe or a server configuration', async () => {
    const files = { '/project/prod.txt': `content-security-policy: ${BEFORE}\n`, '/project/site.conf': `server {\n  add_header Content-Security-Policy "${AFTER}" always;\n}\n` };
    const pages = { 'https://staging.shop.example/': { headers: [['content-type', 'text/html'], ['content-security-policy', AFTER]] as [string, string][], html: '<html><head></head></html>' } };
    const fromFiles = await compare(['prod.txt', 'site.conf', '--format', 'json'], { files });
    expect(fromFiles.code).toBe(1);
    const json = JSON.parse(fromFiles.stdout) as { before: object; after: object; passed: boolean; findings: { introduced: { id: string; fails: boolean }[] } };
    expect(json).toMatchObject({ before: { kind: 'file', path: 'prod.txt' }, after: { kind: 'file', path: 'site.conf' }, passed: false });
    expect(json.findings.introduced.some((f) => f.id === 'script-unsafe-inline' && f.fails)).toBe(true);

    const fromPage = await compare(['-', 'https://staging.shop.example', '--format', 'json'], { stdin: BEFORE, pages });
    expect(JSON.parse(fromPage.stdout)).toMatchObject({ before: { kind: 'stdin' }, after: { kind: 'url', final: 'https://staging.shop.example/' }, origin: 'https://staging.shop.example' });
  });

  it('writes Markdown and JSON, in French too', async () => {
    const markdown = await compare([BEFORE, AFTER, '--format', 'markdown']);
    expect(markdown.stdout).toMatch(new RegExp(`^## ${cli('cli.compare.title')}\n\n\\*\\*✗ `));
    expect(markdown.stdout).toContain("`'unsafe-inline'` `https://static.hotjar.com`");
    const json = JSON.parse((await compare([BEFORE, SAFE, '--format', 'json'])).stdout) as { version: number; policies: { directives: { name: string; status: string }[] }[] };
    expect(json.version).toBe(1);
    expect(json.policies[0]!.directives).toContainEqual({ name: 'frame-ancestors', status: 'added', added: ["'none'"], removed: [] });
    const fr = await compare([BEFORE, AFTER, '--lang', 'fr']);
    expect(fr.stdout).toContain(translator('fr')('compare.security.introduced'));
    expect(fr.stdout).toContain(cliTranslator('fr')('cli.compare.result.introduced', { count: 1, level: 'élevé' }));
  });

  it("refuses what it can't compare", async () => {
    const usage = async (args: string[], message: string, options?: Parameters<typeof memoryIo>[0]) => {
      const { code, stdout, stderr } = await compare(args, options);
      expect([code, stdout, stderr]).toEqual([2, '', `${message}\n`]);
    };
    await usage([BEFORE], cli('cli.errors.usage', { detail: cli('cli.errors.compare.two', { count: 1 }), command: ' compare' }));
    await usage(['-', '-'], cli('cli.errors.compare.stdinTwice'));
    await usage(['-', AFTER], `${cli('cli.compare.before')}: ${cli('cli.errors.compare.stdin')}`);
    await usage(['prod.txt', AFTER], `${cli('cli.compare.before')}: ${cli('cli.errors.noFile', { path: 'prod.txt' })}`);
    await usage([BEFORE, 'Refused to load the script because it violates the following Content Security Policy directive: "script-src \'self\'"'], `${cli('cli.compare.after')}: ${cli('cli.errors.violation', { directive: 'script-src' })}`);
    await usage([BEFORE, AFTER, '--format', 'sarif'], cli('cli.errors.choice', { option: '--format', value: 'sarif', choices: 'text, json, markdown' }));
    await usage([BEFORE, AFTER, '--origin', 'shop'], cli('cli.errors.origin', { origin: 'shop' }));
  });
});
