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
  it("says what the change does to the tools the catalogue doesn't know, in ownTools", async () => {
    const files = { '/project/csp-explained.json': JSON.stringify({ ownTools: [{ name: 'Our CDN', needs: { img: ['https://cdn.shop.example'] } }] }) };
    const { code, stdout } = await compare([`${BEFORE}; img-src https://cdn.shop.example`, BEFORE], { files });
    expect(code).toBe(1);
    expect(stdout).toContain(`Our CDN: ${cli('report.verdict.blocked')}`);
  });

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

  it('starts with what the whole change comes to, as the site does', async () => {
    const { stdout } = await compare([BEFORE, AFTER]);
    const first = stdout.indexOf(core('compare.overview.riskier', { added: `${core('compare.overview.risk.high', { count: 1 })} and ${core('compare.overview.risk.possible', { count: 1 })}` }));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(stdout.indexOf(cli('cli.compare.changes')));
    // Allowing more holds nothing back: no sentence about checking pages.
    expect(stdout).not.toContain(core('compare.overview.heldBack', { types: '' }).split(':')[0]!);
    // Nothing changes, nothing to sum up.
    expect((await compare([BEFORE, BEFORE])).stdout).not.toContain(core('compare.overview.same'));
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
    expect(stdout).toContain(`✗ Hotjar: ${cli('report.verdict.blocked')}\n    ${core('compare.tools.was', { verdict: cli('report.verdict.allowed') })}`);
    expect(stdout).toContain(`${core('resources.connect')} https://*.hotjar.com: ${cli('report.verdict.blocked')}`);
    expect(stdout).toContain(cli('cli.compare.result.worse', { count: 1, tools: 'Hotjar' }));
    const never = await compare([allowed, without, '-t', 'hotjar', '--fail-on', 'never']);
    expect(never.code).toBe(0);
    // Nothing was checked: said as check says it, without the mark of a check that passed.
    expect(never.stdout.endsWith('\nNothing fails with --fail-on never.\n')).toBe(true);
    const markdown = await compare([allowed, without, '-t', 'hotjar', '--fail-on', 'never', '--format', 'markdown']);
    expect(markdown.stdout).toContain('\n**Nothing fails with --fail-on never.**\n');
    // The other way round, the change lets the tool work: nothing fails, even at the strictest level.
    const better = await compare([without, allowed, '-t', 'hotjar', '--fail-on', 'low']);
    expect(better.code).toBe(0);
    expect(better.stdout).toContain(`✓ Hotjar: ${cli('report.verdict.allowed')}\n    ${core('compare.tools.was', { verdict: cli('report.verdict.blocked') })}`);
  });

  it('reads each side from a file, a page or a pipe', async () => {
    const files = { '/project/prod.txt': `content-security-policy: ${BEFORE}\n`, '/project/staging.html': `<html><head><meta http-equiv="Content-Security-Policy" content="${AFTER}"></head></html>` };
    const pages = { 'https://staging.shop.example/': { headers: [['content-type', 'text/html'], ['content-security-policy', AFTER]] as [string, string][], html: '<html><head></head></html>' } };
    const fromFiles = await compare(['prod.txt', 'staging.html', '--format', 'json'], { files });
    expect(fromFiles.code).toBe(1);
    const json = JSON.parse(fromFiles.stdout) as { before: object; after: object; passed: boolean; findings: { introduced: { id: string; fails: boolean }[] } };
    expect(json).toMatchObject({ before: { kind: 'file', path: 'prod.txt' }, after: { kind: 'file', path: 'staging.html' }, passed: false });
    expect(json.findings.introduced.some((f) => f.id === 'script-unsafe-inline' && f.fails)).toBe(true);

    const fromPage = await compare(['-', 'https://staging.shop.example', '--format', 'json'], { stdin: BEFORE, pages });
    expect(JSON.parse(fromPage.stdout)).toMatchObject({ before: { kind: 'stdin' }, after: { kind: 'url', final: 'https://staging.shop.example/' }, origin: 'https://staging.shop.example' });
  });

  it("compares the same part of the site in two server configurations, and each part with a policy", async () => {
    const nginx = (server: string, admin: string, extra = '') =>
      `server {\n  add_header Content-Security-Policy "${server}" always;\n  location /admin/ {\n    add_header Content-Security-Policy "${admin}" always;\n  }\n${extra}}\n`;
    const files = {
      '/project/old.conf': nginx(BEFORE, BEFORE, `  location /legacy/ {\n    add_header Content-Security-Policy "${BEFORE}" always;\n  }\n`),
      '/project/new.conf': nginx(BEFORE, AFTER),
    };
    const { code, stdout } = await compare(['old.conf', 'new.conf'], { files });
    expect(code).toBe(1);
    const parts = stdout.split('\n━━ ');
    expect(parts[0]).toBe(`  ${cli('cli.compare.before')}: ${cli('config.title', { file: 'old.conf', format: 'nginx', count: 3 })}\n  ${cli('cli.compare.after')}: ${cli('config.title', { file: 'new.conf', format: 'nginx', count: 2 })}\n`);
    expect(parts[1]).toMatch(/^server \(line 1\)\n/);
    expect(parts[1]).toContain(core('compare.changes.nothing'));
    expect(parts[2]).toMatch(/^server › location \/admin\/ \(line 3\)\n/);
    expect(parts[2]).toContain("✗ High: script-src 'unsafe-inline'");
    // A part the after file no longer has: its policy is gone.
    expect(parts[3]).toContain(cli('cli.compare.only.before'));
    expect(parts[3]).toContain(core('compare.notice.removed'));

    const json = JSON.parse((await compare(['old.conf', 'new.conf', '--format', 'json'], { files })).stdout) as { parts: { where: string; only?: string; findings: { introduced: unknown[] } }[] };
    expect(json.parts.map((p) => [p.where, p.only, p.findings.introduced.length > 0])).toEqual([
      ['server (line 1)', undefined, false],
      ['server › location /admin/ (line 3)', undefined, true],
      ['server › location /legacy/ (line 6)', 'before', false],
    ]);

    // A policy against each part of a configuration: production's headers against the new file.
    const mixed = await compare(['-', 'new.conf'], { files, stdin: `content-security-policy: ${BEFORE}` });
    expect(mixed.code).toBe(1);
    expect(mixed.stdout.split('\n━━ ')).toHaveLength(3);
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
