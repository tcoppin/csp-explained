import { describe, expect, it } from 'vitest';
import { memoryIo } from './io.ts';
import { main, VERSION } from './main.ts';

async function run(args: string[], options?: Parameters<typeof memoryIo>[0]) {
  const m = memoryIo(options);
  const code = await main(args, m.io);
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
