import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const workflow = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
/** The files the deploy workflow ignores (`grep -E`, whose syntax here is also JavaScript's). */
const NOT_SITE = new RegExp(/^ +NOT_SITE: '(.+)'$/m.exec(workflow)![1]!);

describe('the deploy workflow', () => {
  it.each([
    'website/src/pages/404.astro',
    'website/public/.well-known/security.txt',
    'website/astro.config.mjs',
    'website/content-module.ts',
    'website/package.json',
    'website/tsconfig.json',
    'packages/core/src/csp/parser.ts',
    'packages/core/src/i18n/fr.json',
    'packages/core/src/loader/content-files.ts',
    'packages/core/content/directives.yaml',
    'packages/core/package.json',
    // What the /cli page is written from.
    'packages/cli/src/options.ts',
    'packages/cli/src/reference.ts',
    'packages/cli/src/help.ts',
    'packages/cli/src/i18n.ts',
    'packages/cli/src/i18n/fr.json',
    'packages/cli/package.json',
    // The /mcp page's list of tools.
    'packages/mcp/src/reference.ts',
    'packages/mcp/package.json',
    'catalogue/vendors/hotjar.yaml',
    'package.json',
    'yarn.lock',
  ])('deploys a change to %s', (path) => {
    expect(existsSync(join(ROOT, path)), 'the file moved: update the workflow and this test').toBe(true);
    expect(NOT_SITE.test(path)).toBe(false);
  });

  it.each([
    'website/tests/e2e/site.spec.ts',
    'website/scripts/og-image.ts',
    'website/playwright.config.ts',
    'packages/core/scripts/build.ts',
    'packages/core/tsconfig.build.json',
    'packages/core/README.md',
    'packages/core/NOTICE.md',
    'packages/core/LICENSE',
    'packages/core/src/csp/parser.test.ts',
    'packages/cli/src/main.ts',
    'packages/cli/src/sarif.ts',
    'packages/cli/src/places.ts',
    'packages/cli/src/reference.test.ts',
    'packages/cli/scripts/build.ts',
    'packages/cli/README.md',
    'packages/cli/NOTICE.md',
    'packages/mcp/src/mcp.ts',
    'packages/mcp/src/page.ts',
    'packages/mcp/src/tools/check-policy.ts',
    'packages/mcp/src/server.test.ts',
    'packages/mcp/scripts/build.ts',
    'packages/mcp/README.md',
    'packages/mcp/tsconfig.json',
    'scripts/release.ts',
    'infra/lib/site-stack.ts',
    'catalogue/LICENSE',
    'catalogue/doc-snapshots.json',
    'CONTRIBUTOR-TERMS.md',
    'LICENSE',
    '.github/workflows/publish-core.yml',
    '.github/workflows/publish-cli.yml',
    '.github/workflows/publish-mcp.yml',
    'scripts/publish-package.ts',
    'docs/releases/cli-v0.2.0.md',
    'docs/releases/mcp-v0.11.0.md',
  ])("doesn't deploy for %s alone", (path) => {
    expect(existsSync(join(ROOT, path)), 'the file moved: update the workflow and this test').toBe(true);
    expect(NOT_SITE.test(path)).toBe(true);
  });

  it('checks that the build is there before any sync, and only syncs it', () => {
    const syncs = [...workflow.matchAll(/aws s3 sync (\S+)/g)];
    expect(syncs.map((m) => m[1])).toEqual(['website/dist/_astro', 'website/dist', 'website/dist/_astro']);
    expect(workflow.indexOf('for needed in website/dist/index.html website/dist/_astro')).toBeLessThan(syncs[0]!.index);
    expect(workflow).toContain('for needed in website/dist/index.html website/dist/_astro');
  });
});
