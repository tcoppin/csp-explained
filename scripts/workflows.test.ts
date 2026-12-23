import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = join(import.meta.dirname, '..', '.github', 'workflows');
const workflows = readdirSync(DIR).map((file) => ({ file, text: readFileSync(join(DIR, file), 'utf8') }));
const names = workflows.map((w) => /^name: (.+)$/m.exec(w.text)?.[1]);

describe('the workflows', () => {
  it('start after workflows that exist, under the names they have', () => {
    const after = workflows.flatMap((w) => [...w.text.matchAll(/^ {4}workflows: \[(.+)\]$/gm)].flatMap((m) => m[1]!.split(',').map((n) => ({ file: w.file, name: n.trim() }))));
    expect(after.map((a) => a.file).sort()).toEqual(['deploy.yml', 'publish-cli.yml', 'publish-core.yml', 'publish-mcp.yml']);
    expect(after.filter((a) => !names.includes(a.name))).toEqual([]);
  });

  it('install and build only in jobs that can write nothing: a dependency would run with what they hold', () => {
    const jobs = workflows.flatMap(({ file, text }) =>
      text
        .slice(text.indexOf('\njobs:\n'))
        .split(/\n(?= {2}[\w-]+:\n)/)
        .slice(1)
        .map((job) => ({ job: `${file} › ${/^ {2}([\w-]+):/.exec(job)![1]}`, text: job })),
    );
    const powerful = jobs.filter(({ text }) => /^ {4}environment:|^ {6}(contents|id-token|packages|pull-requests|actions): write/m.test(text));
    expect(powerful.map((j) => j.job)).toEqual(expect.arrayContaining(['deploy.yml › deploy', 'deploy.yml › release', 'publish-core.yml › publish']));
    expect(powerful.filter(({ text }) => /\b(yarn|npm|npx) (install|build|tsx|run|ci)\b|run: yarn\b/.test(text)).map((j) => j.job)).toEqual([]);
  });

  it('upload the whole build, hidden folders too (.well-known)', () => {
    const text = workflows.find((w) => w.file === 'deploy.yml')!.text;
    expect(text).toMatch(/path: website\/dist\n\s+include-hidden-files: true/);
    expect(text).toContain('website/dist/.well-known');
  });

  it('publish each package with its own name, file and tag', () => {
    for (const [file, name, tarball, tag] of [
      ['publish-core.yml', '@csp-explained/core', 'core.tgz', 'core-v'],
      ['publish-cli.yml', '@csp-explained/cli', 'cli.tgz', 'cli-v'],
      ['publish-mcp.yml', '@csp-explained/mcp', 'mcp.tgz', 'mcp-v'],
    ] as const) {
      const text = workflows.find((w) => w.file === file)!.text;
      expect(text).toContain(`node scripts/publish-package.ts ${name} ${tarball} "$VERSION"`);
      expect(text).toContain(`TAG: ${tag}\${{ needs.version.outputs.version }}`);
      expect(text).toContain('environment: npm');
    }
  });

  it.each(['cli', 'mcp'])('publish the %s package with the core of its own version, once that core is released from the same commit', (name) => {
    const text = workflows.find((w) => w.file === `publish-${name}.yml`)!.text;
    expect(text).toContain('workflows: [Publish core]');
    expect(text).toContain(`scripts/release.ts next-${name} notes.md`);
    expect(text).toContain(`working-directory: packages/${name}\n`);
    expect(text).toContain('npm pkg set "version=$VERSION" "dependencies.@csp-explained/core=$VERSION"');
    expect(text).toContain('git tag --points-at HEAD --list "core-v$version"');
    expect(text).toContain(`yarn ${name}:check --out ${name}.tgz --core npm`);
    // npm reviews a new version for a few minutes before it serves it.
    expect(text.indexOf('yarn tsx scripts/wait-for-package.ts @csp-explained/core "$VERSION"')).toBeGreaterThan(-1);
    expect(text.indexOf('wait-for-package.ts')).toBeLessThan(text.indexOf(`yarn ${name}:check --out`));
  });
});
