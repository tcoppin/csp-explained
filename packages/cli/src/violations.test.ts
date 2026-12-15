import { describe, expect, it } from 'vitest';
import { translator } from '@csp-explained/core/i18n';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main } from './main.ts';

async function violations(args: string[], options?: Parameters<typeof memoryIo>[0]) {
  const m = memoryIo(options);
  const code = await main(['violations', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

/** The core's wording: tested there, taken from there. */
const core = translator('en');

// As each browser writes them (the core's tests read many more).
const CHROME_HOTJAR = `Refused to load the script 'https://static.hotjar.com/c/hotjar-123.js?sv=6' because it violates the following Content Security Policy directive: "script-src 'self'". Note that 'script-src-elem' was not explicitly set, so 'script-src' is used as a fallback.`;
const CHROME_INLINE = `Executing inline script violates the following Content Security Policy directive 'script-src 'self' 'nonce-n0nce''. Either the 'unsafe-inline' keyword, a hash ('sha256-+8XQnhHQWnHaF/HSXaiQd7BngX+tkgoz78JBKQfBTRg='), or a nonce ('nonce-...') is required to enable inline execution. The action has been blocked.`;
const SAFARI_INLINE = `Refused to execute a script because its hash, its nonce, or 'unsafe-inline' does not appear in the script-src directive of the Content Security Policy.`;
const EXTENSION = `Loading the script 'chrome-extension://abcdefghijklmnop/content.js' violates the following Content Security Policy directive: "script-src 'self'". The action has been blocked.`;
const FIREFOX_REPORTED = `Content-Security-Policy: The page’s settings observed the loading of a resource (img-src) at https://img.blocked.test/p.gif because it violates the following directive: “default-src 'self'”. A CSP report is being sent.`;
const EVAL = `Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script: "script-src 'self'". The action has been blocked.`;


// Violation reports as a collector exports them (CSV, with dates and browsers): the core's tests read every format.
const REPORT_ONLY = "default-src 'self'; script-src 'self'; report-uri /csp";
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const row = (date: string, blocked: string, page: string, ua = CHROME_UA) => `${date},${blocked},script-src-elem,${page},"${REPORT_ONLY}",report,"${ua}"`;
const REPORTS = [
  'Date,Blocked URI,Effective Directive,Document URI,Original Policy,Disposition,User Agent',
  row('2026-11-01T10:00:00Z', 'https://static.hotjar.com/c/hotjar-1.js', 'https://shop.example/checkout'),
  row('2026-11-02T10:00:00Z', 'https://static.hotjar.com/c/hotjar-1.js', 'https://shop.example/'),
  row('2026-11-10T10:00:00Z', 'https://cdn.shop-assets.net/app.js', 'https://shop.example/'),
  row('2026-11-12T10:00:00Z', 'chrome-extension://abcdefghijklmnop/content.js', 'https://shop.example/'),
  row('2026-11-14T10:00:00Z', 'https://other.test/x.js', 'https://shop.example/', BOT_UA),
].join('\n');

describe('csp-explained violations', () => {
  it('names the tool behind a blocked address, gives the line that allows it, and fails', async () => {
    const { code, stdout, stderr } = await violations([CHROME_HOTJAR], { env: {} });
    expect(code).toBe(1);
    expect(stderr).toBe('');
    expect(stdout).toContain('✗ A script from static.hotjar.com\n    Blocked by script-src.');
    // The site's page about the tool, as an address a terminal can open.
    expect(stdout).toContain('This address is used by Hotjar (https://csp-explained.com/vendors/hotjar)');
    expect(stdout).toContain(`${core('violations.lines.replace', { directive: 'script-src' })}:\n    script-src 'self' https://static.hotjar.com\n`);
    expect(stdout).toMatch(/✗ Failed: 1 thing from your site was blocked or reported\.\n$/);
  });

  it('adds the hash the browser gave, and without one says where to get it, with the quicker way and its cost', async () => {
    const hashed = await violations([CHROME_INLINE]);
    expect(hashed.stdout).toContain("script-src 'self' 'nonce-REPLACE_PER_PAGE' 'sha256-+8XQnhHQWnHaF/HSXaiQd7BngX+tkgoz78JBKQfBTRg='");
    expect(hashed.stdout).not.toContain(core('violations.weaker.show'));

    const safari = await violations([SAFARI_INLINE]);
    expect(safari.code).toBe(1);
    expect(safari.stdout).toContain('Chrome and Firefox write it in their message');
    expect(safari.stdout).toContain(`${core('violations.weaker.show')}: 'unsafe-inline' in script-src lets every script`);
    expect(safari.stdout).toContain("Add 'unsafe-inline' to your script-src rule.");
    // The quicker way is never in the lines to copy.
    expect(safari.stdout).not.toContain(core('violations.lines.title'));
  });

  it("passes when nothing blocked is the site's doing", async () => {
    const { code, stdout } = await violations([EXTENSION]);
    expect(code).toBe(0);
    expect(stdout).toContain('✓ A browser extension\n    abcdefghijklmnop is a browser extension');
    expect(stdout).toContain('✓ Passed: nothing from your site was blocked');
  });

  it('reads several messages from a file or a pipe, each once, a report-only one as reported', async () => {
    const text = [EXTENSION, FIREFOX_REPORTED, EVAL, CHROME_HOTJAR, CHROME_HOTJAR].join('\n');
    const piped = await violations([], { stdin: text });
    const file = await violations(['--file', 'console.txt'], { files: { '/project/console.txt': text } });
    expect(file).toEqual(piped);
    expect(piped.code).toBe(1);
    expect(piped.stdout).toContain('! An image from img.blocked.test\n    Not blocked: your report-only policy reported it under default-src.');
    expect(piped.stdout).toContain(`${core('violations.lines.addReportOnly')}:\n    img-src 'self' https://img.blocked.test`);
    expect(piped.stdout).toContain('Blocked by script-src. Seen 2 times.');
    expect(piped.stdout).toContain("    If you accept that, replace your script-src rule with:\n      script-src 'self' 'unsafe-eval'");
    expect(piped.stdout).toContain('✗ Failed: 3 things from your site were blocked or reported.');
  });

  it('writes Markdown with whole links, and JSON with the data beside the text', async () => {
    const md = await violations([CHROME_HOTJAR, '--format', 'markdown']);
    expect(md.code).toBe(1);
    expect(md.stdout).toMatch(/^## What the browser blocked\n\n\*\*✗ Failed: 1 thing/);
    expect(md.stdout).toContain('[Hotjar](https://csp-explained.com/vendors/hotjar)');
    expect(md.stdout).toContain("```\nscript-src 'self' https://static.hotjar.com\n```");
    expect(md.stdout).toMatch(/<sub>Explained with csp-explained [^\n]+ CC BY 4\.0[^\n]*<\/sub>\n$/);

    const json = await violations([[EXTENSION, CHROME_HOTJAR].join('\n'), '--format', 'json']);
    expect(json.code).toBe(1);
    const data = JSON.parse(json.stdout);
    expect(data).toMatchObject({ version: 1, passed: false, language: 'en' });
    expect(data.items.map((i: { case: string; site: boolean }) => [i.case, i.site])).toEqual([
      ['extension', false],
      ['address', true],
    ]);
    expect(data.items[1]).toMatchObject({
      type: 'script',
      host: 'static.hotjar.com',
      directive: 'script-src',
      tools: [{ id: 'hotjar', source: expect.any(String) }],
      fix: { add: ['https://static.hotjar.com'], directive: 'script-src', inLines: true },
      what: 'A script from static.hotjar.com',
    });
    expect(data.lines).toEqual([{ directive: 'script-src', created: false, reportOnly: false, line: "script-src 'self' https://static.hotjar.com" }]);
    expect(data.policies).toEqual([{ before: "script-src 'self'", after: "script-src 'self' https://static.hotjar.com", reportOnly: false }]);
  });

  it('speaks French, links included', async () => {
    const { stdout } = await violations([CHROME_HOTJAR, '--lang', 'fr']);
    expect(stdout).toContain('✗ Un script de static.hotjar.com');
    expect(stdout).toContain('(https://csp-explained.com/fr/vendors/hotjar)');
    expect(stdout).toContain('Remplacez votre règle script-src par :');
    expect(stdout).toContain('✗ Échec : 1 élément de votre site a été bloqué ou signalé.');
  });

  it.each([
    ['nothing given', [], {}, 'No messages to explain.'],
    ['empty piped input', [], { stdin: ' \n' }, 'No messages to explain.'],
    ['text and a file', ['x', '--file', 'a.txt'], {}, 'Give the messages once'],
    ['a missing file', ['--file', 'nope.txt'], {}, 'There is no file nope.txt.'],
    ['a policy', ["default-src 'self'"], {}, 'This is a policy, not a message from the browser console: check it with csp-explained check.'],
    ['some other text', ['hello'], {}, 'There is no Content-Security-Policy message in this text.'],
    ['SARIF', [CHROME_HOTJAR, '--format', 'sarif'], {}, '--format can\'t be "sarif". Choices: text, json, markdown.'],
    ['an option of check', [CHROME_HOTJAR, '--tool', 'hotjar'], {}, "Unknown option '--tool'"],
  ])('stops with code 2 on %s, saying why on stderr', async (_, args, options, message) => {
    const { code, stdout, stderr } = await violations(args, options);
    expect(code).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toContain(message);
  });

  it('has its own help, with what --file and --format mean for it', async () => {
    const { stdout } = await violations(['--help']);
    expect(stdout).toContain('Usage: csp-explained violations [messages] [options]');
    expect(stdout).toMatch(/-f, --file <path> +Read the messages from this file/);
    expect(stdout).toContain('--format <text|json|markdown>');
  });
});

describe('csp-explained violations, with violation reports', () => {
  const files = { '/project/reports.csv': REPORTS };

  it('ranks the problems, says whether the report-only policy can be enforced, and sets apart what the site didn’t cause', async () => {
    const { code, stdout, stderr } = await violations(['--file', 'reports.csv'], { files });
    expect(code).toBe(1);
    expect(stderr).toBe('');
    expect(stdout).toContain('Received ');
    expect(stdout).toContain(`${core('reportsReader.enforce.title')}\n  Not yet.`);
    expect(stdout).toContain(core('reportsReader.problems', { count: 2 }));
    // The tool, its counts, and its line under the policy that sent the reports.
    expect(stdout).toContain('Then: A script from static.hotjar.com\n    Not blocked: your report-only policy reported it under script-src.');
    expect(stdout).toContain('    2 reports on 2 pages from Chrome. First on ');
    expect(stdout).toContain("In your report-only policy, replace your script-src rule with:\n    script-src 'self' https://static.hotjar.com\n");
    // An address no tool uses stays out of the lines, with how to say it is the site's.
    expect(stdout).toContain(core('reportsReader.unknown', { host: 'cdn.shop-assets.net' }).replace(/`/g, ''));
    expect(stdout).toContain('add --own shop-assets.net');
    expect(stdout).not.toContain('https://cdn.shop-assets.net\n');
    expect(stdout).toContain(`${core('reportsReader.noiseTitle', { count: 2 })}\n  - Browser extensions (1 report): abcdefghijklmnop.\n  - Bots (1 report): A script from other.test.`);
    expect(stdout).toMatch(/✗ Failed: 2 problems from your site in these reports\.\n$/);
  });

  it('counts the domains given with --own as the site’s', async () => {
    const { stdout } = await violations(['--file', 'reports.csv', '--own', 'https://shop-assets.net', '--own', 'SHOP-ASSETS.NET'], { files });
    expect(stdout).not.toContain('add --own');
    expect(stdout).toContain('https://static.hotjar.com https://cdn.shop-assets.net');
  });

  it('reads only the reports since a day, and passes when none left is the site’s', async () => {
    const { code, stdout } = await violations(['--file', 'reports.csv', '--since', '2026-11-11'], { files });
    expect(code).toBe(0);
    expect(stdout).toContain(core('reportsReader.since.left', { count: 3 }));
    expect(stdout).not.toContain('hotjar');
    expect(stdout).toMatch(/✓ Passed: nothing in these reports that comes from your site is left to change\.\n$/);
  });

  it('gives the reports reader’s own JSON, and Markdown', async () => {
    const json = await violations(['--file', 'reports.csv', '--format', 'json', '--lang', 'fr'], { files });
    const data = JSON.parse(json.stdout);
    expect(data).toMatchObject({ version: 1, input: 'reports', passed: false, language: 'fr', source: 'reports.csv', reports: { read: 5 } });
    expect(data.problems.map((p: { status: string; host?: string }) => [p.status, p.host])).toEqual([
      ['high', 'cdn.shop-assets.net'],
      ['medium', 'static.hotjar.com'],
      ['set-apart', 'abcdefghijklmnop'],
      ['set-apart', 'other.test'],
    ]);
    expect(data.readiness).toEqual([expect.objectContaining({ policy: 1, verdict: 'not-yet' })]);

    const md = await violations(['--file', 'reports.csv', '--format', 'markdown'], { files });
    expect(md.stdout).toMatch(/^## What the 5 reports say\n\n\*\*✗ Failed: 2 problems/);
    expect(md.stdout).toContain('[Hotjar](https://csp-explained.com/vendors/hotjar)');
  });

  it.each([
    ['a domain that isn’t one', ['--own', 'not a domain'], '"not a domain" isn\'t a domain.'],
    ['a day that doesn’t exist', ['--since', '2026-02-31'], '"2026-02-31" isn\'t a day.'],
  ])('stops with code 2 on %s', async (_, args, message) => {
    const { code, stderr } = await violations(['--file', 'reports.csv', ...args], { files });
    expect(code).toBe(2);
    expect(stderr).toContain(message);
  });

  it('refuses the reports’ options for console messages, rather than ignore them', async () => {
    const { code, stderr } = await violations([CHROME_HOTJAR, '--since', '2026-11-11']);
    expect(code).toBe(2);
    expect(stderr).toContain('--own and --since are for violation reports');
  });
});
