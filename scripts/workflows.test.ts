import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = join(import.meta.dirname, '..', '.github', 'workflows');
const workflows = readdirSync(DIR).map((file) => ({ file, text: readFileSync(join(DIR, file), 'utf8') }));
const names = workflows.map((w) => /^name: (.+)$/m.exec(w.text)?.[1]);

describe('the workflows', () => {
  it('start after workflows that exist, under the names they have', () => {
    const after = workflows.flatMap((w) => [...w.text.matchAll(/^ {4}workflows: \[(.+)\]$/gm)].flatMap((m) => m[1]!.split(',').map((n) => ({ file: w.file, name: n.trim() }))));
    expect(after.map((a) => a.file).sort()).toEqual(['deploy.yml', 'publish-cli.yml', 'publish-core.yml']);
    expect(after.filter((a) => !names.includes(a.name))).toEqual([]);
  });

  it('publish each package with its own name, file and tag', () => {
    for (const [file, name, tarball, tag] of [
      ['publish-core.yml', '@csp-explained/core', 'core.tgz', 'core-v'],
      ['publish-cli.yml', '@csp-explained/cli', 'cli.tgz', 'cli-v'],
    ] as const) {
      const text = workflows.find((w) => w.file === file)!.text;
      expect(text).toContain(`node scripts/publish-package.ts ${name} ${tarball} "$VERSION"`);
      expect(text).toContain(`TAG: ${tag}\${{ needs.version.outputs.version }}`);
      expect(text).toContain('environment: npm');
    }
  });

  it('publish the CLI with the core of its own version, once that core is released from the same commit', () => {
    const text = workflows.find((w) => w.file === 'publish-cli.yml')!.text;
    expect(text).toContain('npm pkg set "version=$VERSION" "dependencies.@csp-explained/core=$VERSION"');
    expect(text).toContain('git tag --points-at HEAD --list "core-v$version"');
    expect(text).toContain('yarn cli:check --out cli.tgz --core npm');
    // npm reviews a new version for a few minutes before it serves it.
    expect(text.indexOf('yarn tsx scripts/wait-for-package.ts @csp-explained/core "$VERSION"')).toBeGreaterThan(-1);
    expect(text.indexOf('wait-for-package.ts')).toBeLessThan(text.indexOf('yarn cli:check --out'));
  });
});
