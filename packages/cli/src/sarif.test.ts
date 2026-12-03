import { describe, expect, it } from 'vitest';
import { yamlContent } from '../scripts/content.ts';
import { memoryIo } from './io.ts';
import { main, VERSION } from './main.ts';

async function check(args: string[], options?: Parameters<typeof memoryIo>[0]) {
  const m = memoryIo(options);
  const code = await main(['check', ...args], m.io, yamlContent);
  return { code, stdout: m.stdout, stderr: m.stderr };
}

interface Region {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}
interface Result {
  ruleId: string;
  ruleIndex: number;
  level: string;
  message: { text: string };
  locations: { physicalLocation: { artifactLocation: { uri: string }; region: Region } }[];
  partialFingerprints: Record<string, string>;
}

const FILE = [
  '# Sent by the CDN',
  "Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' self; object-src 'none'; base-uri 'none'",
  "Content-Security-Policy-Report-Only: default-src 'self'; img-src *",
  '',
].join('\n');

async function sarif(args: string[] = [], file = FILE) {
  const run = await check(['--file', 'config/headers.txt', '--format', 'sarif', ...args], { files: { '/project/config/headers.txt': file } });
  return { ...run, sarif: JSON.parse(run.stdout) as { version: string; $schema: string; runs: { tool: { driver: { name: string; version: string; rules: { id: string; shortDescription: { text: string } }[] } }; results: Result[] }[] } };
}

/** The text a region covers in the file. */
const at = (file: string, r: Region) => {
  const lines = file.split('\n');
  expect(r.endLine).toBe(r.startLine);
  return lines[r.startLine - 1]!.slice(r.startColumn - 1, r.endColumn - 1);
};

describe('--format sarif', () => {
  it('is SARIF 2.1.0, with what code scanning requires', async () => {
    const { code, sarif: s } = await sarif(['--tool', 'hotjar']);
    expect(code).toBe(1);
    expect(s.version).toBe('2.1.0');
    expect(s.$schema).toBe('https://json.schemastore.org/sarif-2.1.0.json');
    const [run] = s.runs;
    expect(run!.tool.driver).toMatchObject({ name: 'csp-explained', version: VERSION });
    const ids = run!.tool.driver.rules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const result of run!.results) {
      expect(ids[result.ruleIndex]).toBe(result.ruleId);
      expect(['error', 'warning', 'note']).toContain(result.level);
      expect(result.message.text.length).toBeGreaterThan(10);
      expect(result.locations[0]!.physicalLocation.artifactLocation.uri).toBe('config/headers.txt');
      expect(Object.values(result.partialFingerprints)[0]).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it('points at the value, the directive, or the policy, in the right line', async () => {
    const { sarif: s } = await sarif(['--tool', 'hotjar']);
    const results = s.runs[0]!.results;
    const place = (ruleId: string) => at(FILE, results.find((r) => r.ruleId === ruleId)!.locations[0]!.physicalLocation.region);
    expect(place('finding/script-unsafe-inline')).toBe("'unsafe-inline'");
    expect(place('issue/missing-quotes')).toBe('self');
    expect(place('tool/blocked')).toBe("script-src 'self' 'unsafe-inline' self");
    // The report-only policy, on the third line.
    const third = results.filter((r) => r.locations[0]!.physicalLocation.region.startLine === 3).map((r) => at(FILE, r.locations[0]!.physicalLocation.region));
    expect(third).toEqual(["'self'"]);
  });

  it('makes what fails the check an error, and the rest warnings or notes', async () => {
    const levels = (s: Awaited<ReturnType<typeof sarif>>['sarif']) => Object.fromEntries(s.runs[0]!.results.map((r) => [r.ruleId, r.level]));
    const strict = levels((await sarif(['--tool', 'hotjar'])).sarif);
    expect(strict['tool/blocked']).toBe('error');
    expect(strict['finding/script-unsafe-inline']).toBe('error');
    expect(strict['issue/missing-quotes']).toBe('warning');
    const never = levels((await sarif(['--tool', 'hotjar', '--fail-on', 'never'])).sarif);
    expect(never['tool/blocked']).toBe('warning');
    expect(never['finding/script-unsafe-inline']).toBe('warning');
  });

  it("doesn't repeat the evaluator's syntax findings, which the parser's issues already show", async () => {
    const ids = (await sarif()).sarif.runs[0]!.results.map((r) => r.ruleId);
    expect(ids).toContain('issue/missing-quotes');
    expect(ids).not.toContain('finding/invalid-keyword');
  });

  it('keeps the same fingerprints when lines move', async () => {
    const prints = (s: Awaited<ReturnType<typeof sarif>>['sarif']) => s.runs[0]!.results.map((r) => r.partialFingerprints['cspExplained/v1']);
    const before = prints((await sarif(['--tool', 'hotjar'])).sarif);
    const after = prints((await sarif(['--tool', 'hotjar'], `\n\n${FILE}`)).sarif);
    expect(after).toEqual(before);
  });

  it('links each rule to its page on the site, in the language asked for', async () => {
    const { stdout } = await sarif(['--tool', 'hotjar', '--lang', 'fr']);
    expect(stdout).toContain('"helpUri": "https://csp-explained.com/fr/directives/script-src"');
    expect(stdout).toContain('"helpUri": "https://csp-explained.com/fr/vendors/hotjar"');
  });

  it('warns about a tool the enforced policy allows but the report-only one would report, at the reporting rule', async () => {
    const file = "Content-Security-Policy: default-src * 'unsafe-inline' 'unsafe-eval' data: blob: wss:\nContent-Security-Policy-Report-Only: default-src 'self'\n";
    const { sarif: s } = await sarif(['--tool', 'hotjar', '--fail-on', 'never'], file);
    const tool = s.runs[0]!.results.find((r) => r.ruleId.startsWith('tool/'))!;
    expect(tool).toMatchObject({ ruleId: 'tool/reported', level: 'warning' });
    const region = tool.locations![0]!.physicalLocation.region;
    expect(region.startLine).toBe(2);
    expect(at(file, region)).toBe("default-src 'self'");
  });

  it('needs the policy in a file', async () => {
    const { code, stdout, stderr } = await check(["script-src 'self'", '--format', 'sarif']);
    expect([code, stdout]).toEqual([2, '']);
    expect(stderr).toContain('SARIF points at the policy in its file');
  });
});
