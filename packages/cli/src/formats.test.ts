import { describe, expect, it } from 'vitest';
import { translator } from '@csp-explained/core/i18n';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { JSON_VERSION } from './json.ts';
import { main, VERSION } from './main.ts';

const core = translator('en');

async function check(args: string[], options?: Parameters<typeof memoryIo>[0]) {
  const m = memoryIo(options);
  const code = await main(['check', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

const OPEN = "default-src 'self'; script-src 'self' 'unsafe-inline' self";

describe('--format json', () => {
  it('gives the data and the text, with the same exit code', async () => {
    const { code, stdout } = await check([OPEN, '--tool', 'hotjar', '--format', 'json', '--origin', 'https://shop.example']);
    expect(code).toBe(1);
    const json = JSON.parse(stdout);
    expect(json).toMatchObject({ version: JSON_VERSION, passed: false, failOn: 'high', language: 'en', audience: 'developer', origin: 'https://shop.example' });
    expect(json.policies).toEqual([{ index: 0, origin: 'raw', reportOnly: false, header: 'Content-Security-Policy', text: OPEN }]);
    const [hotjar] = json.tools;
    expect(hotjar).toMatchObject({ id: 'hotjar', name: 'Hotjar', features: ['tracking'], verdict: 'blocked', failing: true, text: 'blocked by this policy', nonce: null });
    expect(hotjar.requirements).toContainEqual({ type: 'script', source: 'https://static.hotjar.com', verdict: 'blocked', directive: 'script-src' });
    expect(hotjar.requirements).toContainEqual({ type: 'inline-style', source: "'unsafe-inline'", verdict: 'blocked', directive: 'default-src' });
    expect(json.issues).toContainEqual(expect.objectContaining({ code: 'missing-quotes', level: 'check', directive: 'script-src', value: 'self' }));
    expect(json.findings).toContainEqual(expect.objectContaining({ id: 'script-unsafe-inline', level: 'high', failing: true, policy: 0, directive: 'script-src', value: "'unsafe-inline'" }));
    expect(json.change.diff).toContain('+ connect-src');
    expect(json.change.policies[0]).toMatchObject({ index: 0, header: 'Content-Security-Policy', changed: true });
    expect(json.change.introducedFindings.length).toBeGreaterThan(0);
    expect(json.result).toBe('Failed: 1 tool blocked (Hotjar) and 1 finding rated high or above.');
  });

  it('lists every finding whatever the voice, and words them in that voice', async () => {
    const developer = JSON.parse((await check([OPEN, '--format', 'json'])).stdout);
    const simple = JSON.parse((await check([OPEN, '--format', 'json', '--audience', 'simple'])).stdout);
    expect(simple.findings.map((f: { id: string }) => f.id)).toEqual(developer.findings.map((f: { id: string }) => f.id));
    expect(simple.findings[0].text).not.toBe(developer.findings[0].text);
  });

  it('names the rule that allowed a requirement, or none when nothing restricts it', async () => {
    const json = JSON.parse((await check(["script-src 'self' https://static.hotjar.com", '--tool', 'hotjar', '--format', 'json'])).stdout);
    const requirements = json.tools[0].requirements;
    expect(requirements).toContainEqual({ type: 'script', source: 'https://static.hotjar.com', verdict: 'allowed', directive: 'script-src' });
    expect(requirements).toContainEqual({ type: 'img', source: 'https://static.hotjar.com', verdict: 'allowed', directive: null });
  });

  it('is empty on stdout when the command stops, which says why on stderr', async () => {
    const { code, stdout, stderr } = await check(['--format', 'json']);
    expect([code, stdout]).toEqual([2, '']);
    expect(stderr).toContain('No policy to check');
  });
});

describe('--format markdown', () => {
  it('has the same parts as the terminal, with addresses as code and the result first', async () => {
    const { code, stdout } = await check([OPEN, '--tool', 'hotjar', '--format', 'markdown'], { colour: true });
    expect(code).toBe(1);
    expect(stdout).not.toContain('\x1b[');
    expect(stdout.split('\n').slice(0, 3)).toEqual(['## Content-Security-Policy check', '', '**✗ Failed: 1 tool blocked (Hotjar) and 1 finding rated high or above.**']);
    expect(stdout).toContain('- ✗ **Hotjar**: blocked by this policy');
    expect(stdout).toContain(`  - ${core('resources.connect')} \`https://*.hotjar.com\`: blocked by \`default-src\``);
    expect(stdout).toContain("- ✗ **High** `script-src 'unsafe-inline'`:");
    expect(stdout).toContain('```diff\n- script-src');
    expect(stdout).toContain(`<sub>Checked with csp-explained ${VERSION}`);
  });

  it('escapes what Markdown would read as formatting outside code', async () => {
    const { stdout } = await check(["script-src 'self' https://*.example.com; object-src 'none'; base-uri 'none'", '--format', 'markdown']);
    const prose = stdout.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    expect(prose.replace(/\\[*_<>[\]]/g, '').replace(/<\/?sub>/g, '').replace(/\*\*/g, '')).not.toMatch(/[*_<>]/);
  });

  it('can be set in the config file', async () => {
    const { stdout } = await check([OPEN], { files: { '/project/csp-explained.json': '{ "format": "markdown", "lang": "fr" }' } });
    expect(stdout).toContain('## Vérification de la Content-Security-Policy');
  });
});
