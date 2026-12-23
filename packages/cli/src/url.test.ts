import { describe, expect, it } from 'vitest';
import { cliTranslator } from './i18n.ts';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo, type Page } from './io.ts';
import { main } from './main.ts';

type Pages = Record<string, Partial<Page>>;

async function run(args: string[], pages: Pages, options: Parameters<typeof memoryIo>[0] = {}) {
  const m = memoryIo({ ...options, pages });
  const code = await main(args, m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

const cli = cliTranslator('en');

const HTML = 'text/html; charset=utf-8';
const page = (head: string) => `<!doctype html><html><head><title>Shop</title>${head}</head><body><p>Welcome</p></body></html>`;
const META = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;
/** A site whose header sets what a <meta> tag can't (frame-ancestors), and whose <meta> tag sets the rest. */
const SHOP: Pages = {
  'https://shop.example/': {
    headers: [
      ['content-type', HTML],
      ['content-security-policy', "frame-ancestors 'none'"],
    ],
    html: page(META),
  },
};

describe('--url', () => {
  it("reads a page's headers and the <meta> tags of its HTML together", async () => {
    const { code, stdout, stderr } = await run(['check', '--url', 'https://shop.example', '--tool', 'hotjar', '--format', 'json'], SHOP);
    expect(stderr).toBe('');
    expect(code).toBe(1);
    const json = JSON.parse(stdout) as { origin: string; page: object; policies: { origin: string }[]; tools: { verdict: string }[] };
    expect(json.page).toEqual({ url: 'https://shop.example', final: 'https://shop.example/', status: 200, ignoredMeta: 0 });
    // 'self' is the page's own origin.
    expect(json.origin).toBe('https://shop.example');
    expect(json.tools[0]!.verdict).toBe('blocked');
  });

  it("reads a <meta> tag alone, and keeps --origin when it's given", async () => {
    const pages: Pages = { 'https://shop.example/': { headers: [['content-type', HTML]], html: page(META) } };
    const { code, stdout } = await run(['check', '-u', 'https://shop.example', '--origin', 'https://www.shop.example', '--format', 'json'], pages);
    expect(code).toBe(0);
    expect((JSON.parse(stdout) as { origin: string }).origin).toBe('https://www.shop.example');
  });

  it('says when it followed a redirect, and reads the page it led to', async () => {
    const pages: Pages = { 'http://shop.example/': { ...SHOP['https://shop.example/'], url: 'https://www.shop.example/' } };
    const { code, stdout, stderr } = await run(['check', '--url', 'http://shop.example', '--format', 'json', '--fail-on', 'never'], pages);
    expect(code).toBe(0);
    expect(stderr).toBe(`${cli('report.page.redirected', { url: 'http://shop.example', final: 'https://www.shop.example/' })}\n`);
    expect((JSON.parse(stdout) as { origin: string }).origin).toBe('https://www.shop.example');
  });

  it('warns about an error page, and about <meta> tags outside the <head>', async () => {
    const pages: Pages = {
      'https://shop.example/gone': { status: 404, headers: [['content-type', HTML]], html: `<html><head>${META}</head><body>${META}</body></html>` },
    };
    const { code, stderr } = await run(['check', '--url', 'https://shop.example/gone'], pages);
    expect(code).toBe(0);
    expect(stderr).toBe(`${cli('report.page.status', { url: 'https://shop.example/gone', status: 404 })}\n${cli('report.page.ignoredMeta', { count: 1 })}\n`);
  });

  it('says when a page sends no policy, and where to look for one its JavaScript adds', async () => {
    const pages: Pages = { 'https://plain.example/': { headers: [['content-type', HTML]], html: page('') } };
    const { code, stdout, stderr } = await run(['check', '--url', 'https://plain.example'], pages);
    expect([code, stdout]).toEqual([2, '']);
    expect(stderr).toBe(`${cli('cli.errors.noPolicyUrl', { url: 'https://plain.example/' })}\n`);
    expect(stderr).toContain('https://csp-explained.com/find-my-csp');
    const fr = await run(['check', '--url', 'https://plain.example', '--lang', 'fr'], pages);
    expect(fr.stderr).toContain('https://csp-explained.com/fr/find-my-csp');
  });

  it("refuses what isn't a page's address, says why a page couldn't be read, and reads the policy once", async () => {
    expect(await run(['check', '--url', 'shop.example'], {})).toEqual({ code: 2, stdout: '', stderr: `${cli('cli.errors.url', { url: 'shop.example' })}\n` });
    expect(await run(['check', '--url', 'file:///etc/passwd'], {})).toEqual({ code: 2, stdout: '', stderr: `${cli('cli.errors.url', { url: 'file:///etc/passwd' })}\n` });
    const unknown = await run(['check', '--url', 'https://nowhere.example'], {});
    expect(unknown).toEqual({ code: 2, stdout: '', stderr: `${cli('cli.errors.fetch', { url: 'https://nowhere.example', detail: cli('cli.url.reasons.ENOTFOUND') })}\n` });
    expect((await run(['check', "default-src 'self'", '--url', 'https://shop.example'], SHOP)).stderr).toBe(`${cli('cli.errors.twoPolicies')}\n`);
    expect((await run(['check', '--file', 'p.txt', '--url', 'https://shop.example'], SHOP)).stderr).toBe(`${cli('cli.errors.twoPolicies')}\n`);
    // Code scanning points at a line in a file.
    expect((await run(['check', '--url', 'https://shop.example', '--format', 'sarif'], SHOP)).stderr).toBe(`${cli('cli.errors.sarifFile')}\n`);
  });

  it("reads the config file's url when nothing else is given", async () => {
    const files = { '/project/csp-explained.json': JSON.stringify({ url: 'https://shop.example', tools: ['hotjar'], failOn: 'never' }) };
    const read = await run(['check'], SHOP, { files });
    expect(read.code).toBe(0);
    expect(read.stdout).toContain('Hotjar');
    // A policy piped in wins.
    const piped = await run(['check', '--format', 'json'], SHOP, { files, stdin: "default-src 'self'" });
    expect(JSON.parse(piped.stdout)).not.toHaveProperty('page');
  });

  it('writes the reports of a page, the message to IT naming it', async () => {
    const message = await run(['explain', '--url', 'https://shop.example', '-t', 'hotjar', '--audience', 'simple'], SHOP);
    expect(message.code).toBe(0);
    expect(message.stdout).toContain('https://shop.example');
    const developer = await run(['explain', '--url', 'https://shop.example', '-t', 'hotjar', '--deploy', 'nginx'], SHOP);
    expect(developer.code).toBe(0);
    // The header's policy and the <meta> tag's, each changed or kept where it is.
    expect(developer.stdout).toContain('+ connect-src');
    expect(developer.stdout).toContain('<meta http-equiv="Content-Security-Policy"');
  });
});
