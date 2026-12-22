import { describe, expect, it } from 'vitest';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main, VERSION } from './main.ts';

async function run(args: string[], options?: Parameters<typeof memoryIo>[0]) {
  const m = memoryIo(options);
  // The catalogue from its YAML, as the other tests read it: the packaged one only exists once the core is built.
  const code = await main(args, m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

describe('the CLI', () => {
  it('shows its help, in the language asked for', async () => {
    const en = await run(['--help']);
    expect(en.code).toBe(0);
    expect(en.stdout).toContain('Usage: csp-explained');
    expect(en.stdout).toContain('--lang <en|fr>');
    const fr = await run(['--help', '--lang', 'fr']);
    expect(fr.stdout).toContain('Utilisation');
    // The site's page about the command, in the same language (website/tests/e2e/guides.spec.ts opens both).
    expect(en.stdout).toContain('Documentation: https://csp-explained.com/cli\n');
    expect(fr.stdout).toContain('Documentation : https://csp-explained.com/fr/cli\n');
  });

  it("takes the system's language when we have it, English otherwise", async () => {
    expect((await run(['--help'], { env: { LANG: 'fr_CA.UTF-8' } })).stdout).toContain('Utilisation');
    expect((await run(['--help'], { env: { LANG: 'de_DE.UTF-8' } })).stdout).toContain('Usage');
    expect((await run(['--help'], { env: { LANG: 'en_US.UTF-8', LC_ALL: 'fr_FR.UTF-8' } })).stdout).toContain('Utilisation');
    expect((await run(['--help', '--lang', 'en'], { env: { LANG: 'fr_FR.UTF-8' } })).stdout).toContain('Usage');
  });

  it('shows its version, with the credit the catalogue asks for', async () => {
    const { code, stdout } = await run(['--version']);
    expect(code).toBe(0);
    expect(stdout).toBe(`csp-explained ${VERSION}\nVendor catalogue from CSP Explained (https://csp-explained.com), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)\n`);
  });

  it('takes the options every command has before the command too', async () => {
    const policy = "default-src 'self'";
    const after = await run(['check', policy, '--lang', 'fr']);
    for (const args of [['--lang', 'fr', 'check', policy], ['--lang=fr', 'check', policy]]) {
      const before = await run(args);
      expect(before.code).toBe(after.code);
      expect(before.stdout).toBe(after.stdout);
    }
    expect((await run(['--help', 'build'])).stdout).toContain('Usage: csp-explained build');
    // Another option first: no command, said as for any option the CLI doesn't take there.
    expect((await run(['--format', 'json', 'check', policy])).stderr).toContain("Unknown option '--format'");
  });

  it.each([
    ['no command', [], 'Usage: csp-explained'],
    ['an unknown command', ['nothing-like-this'], 'There is no "nothing-like-this" command'],
    ['an unknown option', ['--nope'], "Unknown option '--nope'"],
    ['an unknown language', ['--help', '--lang', 'de'], 'There is no "de" language'],
  ])('stops with code 2 on %s, saying why on stderr', async (_, args, message) => {
    const { code, stdout, stderr } = await run(args);
    expect(code).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toContain(message);
  });
});

describe('what the CLI writes from a policy, a page or reports', () => {
  // Policies, pages and reports come from anyone: a report is sent by any visitor's browser, or by anyone at all.
  const report = (body: Record<string, string>) =>
    JSON.stringify([{ type: 'csp-violation', age: 1, url: 'https://shop.example.com/', user_agent: 'Mozilla/5.0 Chrome/120', body: { documentURL: 'https://shop.example.com/', effectiveDirective: 'script-src-elem', originalPolicy: "script-src 'self'", disposition: 'enforce', ...body } }]);
  const commands = (out: string) => out.split('\n').filter((l) => /^\s*::/.test(l) || l.includes('##['));

  it('never writes control characters: no title, link or screen cleared in the terminal, no text written backwards', async () => {
    const policy = await run(['check', "script-src 'self' evil\x1b]0;owned\x07.com\r; foo-src x\x1b[2J \u202egnp.live"]);
    const reports = await run(['violations', '--file', 'r.json'], { files: { '/project/r.json': report({ blockedURL: 'https://evil.example/x', sample: '\x1b]8;;https://evil.example\x07click\x1b]8;;\x07' }) } });
    for (const { stdout, stderr } of [policy, reports]) expect(stdout + stderr).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/);
    // What the text said is still there, to read and search for.
    expect(policy.stdout).toContain('owned.com');
    expect(reports.stdout).toContain('click');
  });

  it('keeps its own colours, and only those: nothing that hides text', async () => {
    const { stdout } = await run(['check', "script-src 'self' \x1b[8mhidden \x1b[30;40mblack"], { colour: true });
    expect(stdout).toContain('\x1b[31m');
    expect(stdout).not.toMatch(/\x1b\[(8|30;40)m/);
    expect(stdout).toContain('hidden');
  });

  it("never starts a line GitHub Actions would run as a command", async () => {
    const policy = await run(['check', "script-src 'self'\n::error title=pwned::injected\n  ::add-mask::x\nimg-src ##[warning]v1"]);
    const reports = await run(['violations', '--file', 'r.json'], {
      files: { '/project/r.json': report({ documentURL: 'https://shop.example.com/\n::error::doc', blockedURL: 'https://evil.example/x', sample: '\n::stop-commands::token' }) },
    });
    for (const { stdout, stderr } of [policy, reports]) expect(commands(stdout + stderr)).toEqual([]);
    expect(policy.stdout + policy.stderr).toContain('injected');
  });
});
