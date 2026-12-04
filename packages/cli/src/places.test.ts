import { describe, expect, it } from 'vitest';
import { translator } from '@csp-explained/core/i18n';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main } from './main.ts';

async function check(args: string[], files: Record<string, string>, lang = 'en') {
  const m = memoryIo({ files: Object.fromEntries(Object.entries(files).map(([name, text]) => [`/project/${name}`, text])), env: { LANG: lang } });
  const code = await main(['check', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

/** The core's wording: tested there, taken from there. */
const core = translator('en');

const NGINX = `server {
    server_name shop.example.com;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'" always;

    location /static/ {
        add_header Cache-Control "max-age=31536000";
    }

    location /admin/ {
        add_header Content-Security-Policy "default-src 'self';
            script-src 'self' 'unsafe-inline'" always;
    }
}
`;

describe('csp-explained check with a configuration file', () => {
  it('checks each part of the site with its own policy, and fails when one of them does', async () => {
    const { code, stdout, stderr } = await check(['--file', 'nginx.conf'], { 'nginx.conf': NGINX });
    expect(stderr).toBe('');
    expect(code).toBe(1);
    const sections = stdout.split('\n━━ ');
    expect(sections[0]).toBe('nginx.conf: nginx, 3 parts of the site\n');
    expect(sections.slice(1).map((s) => s.split('\n')[0])).toEqual([
      'server shop.example.com (line 1)',
      'server shop.example.com › location /static/ (line 5)',
      'server shop.example.com › location /admin/ (line 9)',
    ]);
    expect(sections[1]).toContain('0 high');
    expect(sections[2]).toContain(`! ${core('config.noPolicy')}`);
    expect(sections[2]).toContain(`! ${core('config.notes.not-inherited')}`);
    // Its value over two lines, read as one policy.
    expect(sections[3]).toContain("✗ High: script-src 'unsafe-inline'");
    expect(sections[3]).toMatch(/\n {6}'unsafe-inline' in script-src/);
    expect(stdout.trimEnd().split('\n').pop()).toBe('✗ Failed: 1 finding rated high or above.');
  });

  it('passes when every place passes; a place without a policy fails nothing by itself', async () => {
    const conf = NGINX.replace(/\n {4}location \/admin\/[\s\S]*?\n {4}\}\n/, '\n');
    const { code, stdout } = await check(['--file', 'nginx.conf'], { 'nginx.conf': conf });
    expect(code).toBe(0);
    expect(stdout).toContain('nginx.conf: nginx, 2 parts of the site');
    expect(stdout.trimEnd().split('\n').pop()).toMatch(/^✓ Passed/);
  });

  it('reads the other formats, from their names or what they say, the config file and a pipe', async () => {
    const headers = `/*\n  Content-Security-Policy: default-src 'self'\n/embed/*\n  Content-Security-Policy: frame-ancestors https://partner.example\n`;
    const { stdout } = await check(['--file', 'public/_headers'], { 'public/_headers': headers });
    expect(stdout).toContain('public/_headers: _headers (Netlify, Cloudflare Pages), 2 parts of the site');
    expect(stdout).toContain(core('config.notes.several-rules'));

    const m = memoryIo({ stdin: `Header always set Content-Security-Policy "default-src 'self'"\n` });
    expect(await main(['check'], m.io, yamlContent)).toBe(0);
    expect(m.stdout).toContain('-: Apache, 1 part of the site');
    expect(m.stdout).toContain('━━ The whole file (line 1)');

    const vercel = JSON.stringify({ headers: [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: "default-src 'self'" }] }] }, null, 2);
    const config = JSON.stringify({ file: 'vercel.json', tools: ['hotjar'] });
    const fromConfig = await check([], { 'vercel.json': vercel, 'csp-explained.json': config });
    expect(fromConfig.code).toBe(1);
    expect(fromConfig.stdout).toContain('━━ /(.*) (line 4)');
    expect(fromConfig.stdout).toContain('✗ Hotjar: blocked by this policy');
  });

  it("says so when the file sends no policy at all", async () => {
    const { code, stderr } = await check(['--file', 'nginx.conf'], { 'nginx.conf': 'server { add_header X-Frame-Options DENY; }\n' });
    expect(code).toBe(2);
    expect(stderr).toBe("nginx.conf (nginx) sends no Content-Security-Policy: there is nothing to check.\n");
  });

  it('writes Markdown and JSON with a section for each place', async () => {
    const markdown = await check(['--file', 'nginx.conf', '--format', 'markdown'], { 'nginx.conf': NGINX });
    expect(markdown.stdout).toContain('### `server shop.example.com › location /static/ (line 5)`');
    expect(markdown.stdout).toContain('#### Security review');

    const { stdout } = await check(['--file', 'nginx.conf', '--format', 'json'], { 'nginx.conf': NGINX });
    const json = JSON.parse(stdout);
    expect(json).toMatchObject({ version: 2, passed: false, config: { format: 'nginx', notes: [{ code: 'not-inherited', line: 6 }] } });
    expect(json.policies).toBeUndefined();
    expect(json.places.map((p: { scope: string[]; line: number; passed: boolean; policies: unknown[] }) => [p.scope.length, p.line, p.passed, p.policies.length])).toEqual([
      [1, 1, true, 1],
      [2, 5, true, 0],
      [2, 9, false, 1],
    ]);
    expect(json.places[2].findings.map((f: { id: string }) => f.id)).toContain('script-unsafe-inline');
  });

  it("points SARIF at each place's lines, and tells the places' results apart", async () => {
    const { stdout } = await check(['--file', 'nginx.conf', '--format', 'sarif'], { 'nginx.conf': NGINX });
    const { results } = JSON.parse(stdout).runs[0];
    const lines = results.map((r: { locations: { physicalLocation: { region: { startLine: number } } }[] }) => r.locations[0]!.physicalLocation.region.startLine);
    // The server's policy is on line 3; the /admin/ one, over two lines, starts on line 10.
    expect(new Set(lines)).toEqual(new Set([3, 10]));
    const unsafe = results.find((r: { ruleId: string }) => r.ruleId === 'finding/script-unsafe-inline');
    expect(unsafe.level).toBe('error');
    const fingerprints = results.map((r: { partialFingerprints: Record<string, string> }) => r.partialFingerprints['cspExplained/v1']);
    expect(new Set(fingerprints).size).toBe(fingerprints.length);
  });

  it('speaks French', async () => {
    const { stdout } = await check(['--file', 'nginx.conf', '--lang', 'fr'], { 'nginx.conf': NGINX });
    expect(stdout).toContain('nginx.conf : nginx, 3 parties du site');
    expect(stdout).toContain('location /static/ (ligne 5)');
    expect(stdout).toContain(translator('fr')('config.noPolicy'));
  });
});
