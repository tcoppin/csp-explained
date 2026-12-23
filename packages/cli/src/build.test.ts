import { describe, expect, it } from 'vitest';
import { baselinePolicy, buildPolicy, NONCE_PLACEHOLDER } from '@csp-explained/core';
import { hashSource } from '@csp-explained/core/csp';
import { translator } from '@csp-explained/core/i18n';
import { cliTranslator } from './i18n.ts';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main } from './main.ts';

async function build(args: string[], options: Parameters<typeof memoryIo>[0] = {}) {
  const m = memoryIo(options);
  const code = await main(['build', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

/** The core's wording: tested there, taken from there. */
const core = translator('en');
const cli = cliTranslator('en');

const SELF = 'https://shop.example';
const HELLO = "alert('Hello, world.');";
const HELLO_HASH = "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='";

describe('csp-explained build', () => {
  it('writes the policy alone on stdout, from the strict start, and what each tool needs on stderr', async () => {
    const { code, stdout, stderr } = await build(['--tool', 'stripe', '--origin', SELF]);
    expect(code).toBe(0);
    expect(stdout).toBe(`${baselinePolicy('allowlist')}; script-src 'self' https://js.stripe.com https://*.js.stripe.com; frame-src 'self' https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com; connect-src 'self' https://api.stripe.com\n`);
    expect(stderr).toContain(`✓ Stripe.js\n    - ${core('resources.script')} https://js.stripe.com https://*.js.stripe.com: ${core('build.outcome.added', { directive: 'script-src' })}`);
    expect(stderr).toContain(cli('cli.build.live'));
    expect(stderr).toContain(`✓ ${cli('cli.build.result.passed', { level: 'high' })}`);
  });

  it('colours its notes when stderr is a terminal, whatever stdout is', async () => {
    // build > policy.txt: the notes stay on the terminal, in colour; the file gets the policy alone.
    const toFile = await build(['--tool', 'stripe'], { colour: false, errColour: true });
    expect(toFile.stderr).toContain('\x1b[');
    expect(toFile.stdout).not.toContain('\x1b[');
    // build 2> notes.txt: no colour codes in the file.
    expect((await build(['--tool', 'stripe'], { colour: true, errColour: false })).stderr).not.toContain('\x1b[');
  });

  it('says why each value is there in everyone\'s words with --audience simple', async () => {
    const { stderr } = await build(['--need', 'data-images', '--audience', 'simple']);
    expect(stderr).toContain(`✓ ${core('build.site.you')}\n    - ${core('resources.img')} data:: ${core('build.site.needs.data-images.label')}`);
  });

  it('asks for something to build when nothing is asked for', async () => {
    const { code, stdout, stderr } = await build([]);
    expect(code).toBe(0);
    expect(stdout).toBe(`${baselinePolicy('allowlist')}\n`);
    expect(stderr).toContain(cli('cli.build.nothingAsked'));
    expect(stderr).toContain(cli('cli.build.noFindings'));
  });

  it('starts from the nonce, with the fallback for older browsers, and says to replace the placeholder', async () => {
    const { code, stdout, stderr } = await build(['--start', 'nonce', '--older-browsers', '--tool', 'stripe']);
    expect(code).toBe(0);
    expect(stdout).toContain(`script-src ${NONCE_PLACEHOLDER} 'strict-dynamic' 'unsafe-inline' https:;`);
    expect(stderr).toContain(core('build.review.nonceTitle'));
    expect(stderr).toContain(`! Stripe.js\n    - ${core('resources.script')} https://js.stripe.com https://*.js.stripe.com: ${core('build.outcome.needs-nonce')}`);
    // A start of addresses has no 'strict-dynamic' to fall back from.
    const older = await build(['--older-browsers']);
    expect(older.code).toBe(2);
    expect(older.stderr).toBe(`${cli('cli.errors.build.olderBrowsers')}\n`);
  });

  it('fails when the additions bring a finding at --fail-on, and passes with never', async () => {
    const { code, stderr } = await build(['--need', 'inline-scripts,eval']);
    expect(code).toBe(1);
    expect(stderr).toContain(`✗ ${core('report.security.level.high')}: script-src 'unsafe-inline'`);
    expect(stderr).toContain(`✗ ${cli('cli.result.failed', { reasons: cli('cli.build.result.introduced', { count: 1, level: 'high' }) })}`);
    const never = await build(['--need', 'inline-scripts', '--fail-on', 'never']);
    expect(never.code).toBe(0);
    expect(never.stderr.endsWith('\nNothing fails with --fail-on never.\n\n')).toBe(true);
  });

  it("fails on what can't be allowed, like event handlers under the nonce, which only their hashes can allow", async () => {
    const { code, stderr } = await build(['--start', 'nonce', '--need', 'inline-handlers']);
    expect(code).toBe(1);
    expect(stderr).toContain(`✗ ${core('build.site.you')}\n    - ${core('resources.inline-handler')} 'unsafe-inline': ${core('build.outcome.blocked')}`);
    expect(stderr).toContain(`✗ ${cli('cli.result.failed', { reasons: cli('cli.build.result.blocked', { count: 1, tools: core('build.site.you') }) })}`);
    expect((await build(['--start', 'nonce', '--hash', `inline-handlers=${HELLO_HASH}`])).code).toBe(0);
  });

  it('builds on the policy given, as check reads it, and counts the findings it already had', async () => {
    const policy = "default-src 'self'; script-src 'self' 'unsafe-inline'";
    const expected = buildPolicy(policy, []).text;
    for (const [args, options] of [
      [[policy], {}],
      [['--file', 'headers.txt'], { files: { '/project/headers.txt': `Content-Security-Policy: ${policy}\n` } }],
      [['-'], { stdin: policy }],
    ] as const) {
      const { code, stdout, stderr } = await build([...args], options);
      expect(code).toBe(0);
      expect(stdout).toBe(`${expected}\n`);
      expect(stderr).toContain(cli('cli.build.remaining', { count: 2 }));
    }
    // What is piped in only counts when asked for: a start needs no input, which a program may leave open.
    expect((await build([], { stdin: policy })).stdout).toBe(`${buildPolicy(baselinePolicy('allowlist', false), []).text}\n`);
    const nothing = await build(['-'], { stdin: '' });
    expect(nothing.code).toBe(2);
    expect(nothing.stderr).toBe(`${cli('cli.errors.build.stdin')}\n`);
    const twice = await build([policy, '--start', 'nonce']);
    expect(twice.code).toBe(2);
    expect(twice.stderr).toBe(`${cli('cli.errors.build.twoStarts')}\n`);
  });

  it("builds on a page's policy, for that page's origin", async () => {
    const pages = { 'https://shop.example/': { headers: [['content-security-policy', "default-src 'self'"]] as [string, string][] } };
    const { code, stdout } = await build(['--url', 'https://shop.example/', '--format', 'json', '--tool', 'stripe'], { pages });
    expect(code).toBe(0);
    const json = JSON.parse(stdout);
    expect(json.origin).toBe(SELF);
    expect(json.start).toEqual({ kind: 'policy', source: { kind: 'url', url: 'https://shop.example/', final: 'https://shop.example/', status: 200 } });
    // What is noticed about the page goes with the notes, in text before what each one needs.
    const moved = { 'https://shop.example/old': { url: 'https://shop.example/', headers: [['content-security-policy', "default-src 'self'"]] as [string, string][] } };
    const text = await build(['--url', 'https://shop.example/old'], { pages: moved });
    const note = cli('report.page.redirected', { url: 'https://shop.example/old', final: 'https://shop.example/' });
    expect(text.stderr.startsWith(`  ${note}\n`)).toBe(true);
    expect(JSON.parse((await build(['--url', 'https://shop.example/old', '--format', 'json'], { pages: moved })).stdout).notes).toEqual([note]);
  });

  it("says the mistakes kept from the policy it builds on, as check does", async () => {
    const { code, stdout, stderr } = await build(["default-src 'self'; scritp-src https://a.example; img-src self", '--format', 'json']);
    expect(code).toBe(0);
    const json = JSON.parse(stdout);
    expect(json.issues.map((i: { code: string }) => i.code)).toEqual(['unknown-directive', 'missing-quotes']);
    expect(json.issues[0]).toMatchObject({ level: 'check', directive: 'scritp-src', value: null });
    expect(stderr).toBe('');
    const text = await build(["default-src 'self'; scritp-src https://a.example"]);
    expect(text.stderr).toContain(`${core('issues.title')}\n\n! ${cli('report.label', { label: core('issues.level.check'), text: json.issues[0].text })}`);
    // The strict starts have none.
    expect((await build(['--start', 'nonce'])).stderr).not.toContain(core('issues.title'));
  });

  it("builds on a server's configuration that sets one policy, and refuses one that sets several", async () => {
    const one = 'server {\n  add_header Content-Security-Policy "default-src \'self\'" always;\n}\n';
    const { code, stdout, stderr } = await build(['--file', 'shop.conf'], { files: { '/project/shop.conf': one } });
    expect(code).toBe(0);
    expect(stdout).toBe(`${buildPolicy("default-src 'self'", []).text}\n`);
    expect(stderr).toContain('shop.conf');
    const several = `server {\n  add_header Content-Security-Policy "default-src 'self'" always;\n  location /admin/ {\n    add_header Content-Security-Policy "default-src 'none'" always;\n  }\n}\n`;
    const refused = await build(['--file', 'shop.conf'], { files: { '/project/shop.conf': several } });
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain('location /admin/');
  });

  it('lists inline code by hash with --hash, attributes beside their keyword', async () => {
    const { code, stdout } = await build(['--hash', `inline-scripts=${HELLO_HASH.slice(1, -1)}`, '--hash', `inline-handlers=${HELLO_HASH}`]);
    expect(code).toBe(0);
    expect(stdout).toContain(`script-src 'self' ${HELLO_HASH}`);
    expect(stdout).toContain(`script-src-attr 'unsafe-hashes' ${HELLO_HASH}`);
    expect(stdout).not.toContain("'unsafe-inline'");
    const need = await build(['--hash', `eval=${HELLO_HASH}`]);
    expect(need.code).toBe(2);
    expect(need.stderr).toContain('inline-scripts, inline-handlers, inline-styles, style-attributes');
    const hash = await build(['--hash', 'inline-scripts=md5-abc']);
    expect(hash.code).toBe(2);
    expect(hash.stderr).toBe(`${cli('cli.errors.build.hash', { spec: 'inline-scripts=md5-abc' })}\n`);
    // A hash cut short would match no code.
    const short = await build(['--hash', 'inline-scripts=sha256-abc']);
    expect(short.code).toBe(2);
    expect(short.stderr).toBe(`${cli('cli.errors.build.hashLength', { spec: 'inline-scripts=sha256-abc' })}\n`);
  });

  it("hashes a page's inline code with --html, and says what it left out", async () => {
    const page = [
      '<!doctype html><html><head>',
      `<style>body { margin: 0 }</style>`,
      `<script>${HELLO}</script>`,
      '<script src="https://cdn.example.com/lib.js" integrity="sha384-abc"></script>',
      '<script src="/app.js"></script>',
      '</head><body>',
      `<button onclick="${HELLO}" style="color: red">Hi</button>`,
      '<a href="javascript:void(0)">Nothing</a>',
      '</body></html>',
    ].join('\n');
    const { code, stdout, stderr } = await build(['--html', 'index.html', '--html', 'empty.html'], { files: { '/project/index.html': page, '/project/empty.html': '<p>Hi</p>' } });
    expect(code).toBe(0);
    expect(stdout).toContain(`script-src 'self' ${HELLO_HASH} 'sha384-abc'`);
    expect(stdout).toContain(`style-src 'self' ${await hashSource('body { margin: 0 }')}`);
    expect(stdout).toContain(`script-src-attr 'unsafe-hashes' ${HELLO_HASH}`);
    expect(stdout).toContain(`style-src-attr 'unsafe-hashes' ${await hashSource('color: red')}`);
    expect(stderr).toContain(cli('cli.build.html.hashes', { file: 'index.html', count: 5 }));
    expect(stderr).toContain(core('hashes.skipped.external'));
    expect(stderr).toContain(core('hashes.skipped.javascript-link'));
    expect(stderr).toContain(core('hashes.external'));
    expect(stderr).toContain(cli('cli.build.html.none', { file: 'empty.html' }));
    const script = await build(['--html', 'app.js'], { files: { '/project/app.js': HELLO } });
    expect(script.code).toBe(2);
    expect(script.stderr).toBe(`${cli('cli.errors.build.notHtml', { file: 'app.js' })}\n`);
  });

  it('hashes the inline code of every page in a folder, each hash once', async () => {
    const files = {
      '/project/dist/index.html': `<script>${HELLO}</script>`,
      '/project/dist/shop/checkout.html': `<script>${HELLO}</script><style>body { margin: 0 }</style>`,
      '/project/dist/shop/app.js': 'not a page',
      '/project/dist/node_modules/pkg/demo.html': '<script>left out</script>',
      '/project/empty/readme.txt': 'no pages',
    };
    const { code, stdout, stderr } = await build(['--html', 'dist', '--format', 'json'], { files });
    expect(code).toBe(0);
    const json = JSON.parse(stdout);
    expect(json.html).toEqual([{ file: 'dist', pages: 2, hashes: [{ kind: 'script', source: HELLO_HASH }, { kind: 'style', source: await hashSource('body { margin: 0 }') }], left: {} }]);
    expect(json.policy).not.toContain(await hashSource('left out'));
    expect(stderr).toBe('');
    const text = await build(['--html', 'dist/'], { files });
    expect(text.stderr).toContain(cli('cli.build.html.folder', { folder: 'dist/', count: 2, pages: cli('cli.build.html.pages', { count: 2 }) }));
    const empty = await build(['--html', 'empty'], { files });
    expect(empty.code).toBe(2);
    expect(empty.stderr).toBe(`${cli('cli.errors.build.noPages', { folder: 'empty' })}\n`);
  });

  it("adds the config file's own tools, and refuses what browsers wouldn't understand", async () => {
    const config = (ownTools: unknown) => ({ files: { '/project/csp-explained.json': JSON.stringify({ ownTools }) } });
    const { code, stdout, stderr } = await build([], config([{ name: 'Our CDN', needs: { img: ['https://cdn.shop.example'], font: ['https://cdn.shop.example'] } }]));
    expect(code).toBe(0);
    expect(stdout).toContain("img-src 'self' https://cdn.shop.example");
    expect(stdout).toContain("font-src 'self' https://cdn.shop.example");
    expect(stderr).toContain('✓ Our CDN');
    const type = await build([], config([{ name: 'Our CDN', needs: { eval: ["'unsafe-eval'"] } }]));
    expect(type.code).toBe(2);
    expect(type.stderr).toContain(cli('cli.errors.build.ownType', { tool: 'Our CDN', type: 'eval', types: 'script, style, img, font, connect, frame, media, worker, form' }));
    const source = await build([], config([{ name: 'Our CDN', needs: { img: ['self', 'https://cdn.shop.example'] } }]));
    expect(source.code).toBe(2);
    expect(source.stderr).toContain(cli('cli.errors.build.ownSource', { tool: 'Our CDN', values: 'self' }));
    const shape = await build([], config([{ needs: {} }]));
    expect(shape.code).toBe(2);
    expect(shape.stderr).toBe(`${cli('cli.errors.config.ownTools', { path: 'csp-explained.json' })}\n`);
  });

  it('writes where the policy goes with --deploy, and what a <meta> tag can\'t carry on stderr', async () => {
    const nginx = await build(['--tool', 'stripe', '--deploy', 'nginx']);
    expect(nginx.stdout).toMatch(/^add_header Content-Security-Policy "default-src 'self';.* always;\n$/);
    const meta = await build(['--deploy', 'meta']);
    expect(meta.stdout).toMatch(/^<meta http-equiv="Content-Security-Policy" content="default-src 'self';/);
    expect(meta.stdout).not.toContain('frame-ancestors');
    expect(meta.stderr).toContain(`${core('report.developer.metaHeaders')}:\n    Content-Security-Policy: frame-ancestors 'self'`);
  });

  it('writes everything as Markdown, the policy first', async () => {
    const { code, stdout, stderr } = await build(['--tool', 'stripe', '--format', 'markdown']);
    expect(code).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toMatch(new RegExp(`^## ${cli('cli.build.title')}\\n\\n\\*\\*✓ `));
    expect(stdout.indexOf(`${cli('cli.build.policy')}:\n\n\`\`\`\n${baselinePolicy('allowlist')}`)).toBeLessThan(stdout.indexOf(cli('cli.build.added')));
  });

  it('gives scripts the policy, who asked for each value and what became of it', async () => {
    const { code, stdout } = await build(['--tool', 'stripe', '--need', 'inline-scripts', '--format', 'json', '--origin', SELF]);
    expect(code).toBe(1);
    const json = JSON.parse(stdout);
    expect(json).toMatchObject({ version: 1, passed: false, failOn: 'high', language: 'en', audience: 'developer', origin: SELF, start: { kind: 'allowlist', olderBrowsers: false } });
    expect(json.policy).toContain("script-src 'self' 'unsafe-inline' https://js.stripe.com");
    // 'self' was copied from default-src when script-src was written: nobody asked for it.
    expect(json.changes).toContainEqual({ directive: 'script-src', added: ["'unsafe-inline'", 'https://js.stripe.com', 'https://*.js.stripe.com'] });
    expect(json.requirements).toContainEqual({
      by: { kind: 'site', id: 'site', name: core('build.site.you') },
      type: 'inline-script',
      source: "'unsafe-inline'",
      outcome: { kind: 'added', directive: 'script-src' },
      text: core('build.outcome.added', { directive: 'script-src' }),
      reason: core('build.site.needs.inline-scripts.label'),
    });
    const unsafe = json.findings.find((f: { id: string }) => f.id === 'script-unsafe-inline');
    expect(unsafe).toEqual({ id: 'script-unsafe-inline', level: 'high', directive: 'script-src', value: "'unsafe-inline'", new: true, fails: true, text: expect.stringContaining("'unsafe-inline' in script-src") });
    expect(json.issues).toEqual([]);
  });

  it('refuses needs and starts it doesn\'t know', async () => {
    const need = await build(['--need', 'inline-everything']);
    expect(need.code).toBe(2);
    expect(need.stderr).toBe(`${cli('cli.errors.choice', { option: '--need', value: 'inline-everything', choices: 'inline-scripts, inline-handlers, eval, inline-styles, style-attributes, data-images' })}\n`);
    expect((await build(['--start', 'strict'])).code).toBe(2);
  });
});
