import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '@csp-explained/core/loader';

/**
 * What keeps `packages/core` publishable: it depends on nothing of the site's, what will be published never reaches
 * the YAML loader, and everything else uses its entries rather than its files.
 */
const CORE = join(ROOT, 'packages/core');
const SRC = join(CORE, 'src');
const { exports: entries, dependencies } = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8')) as {
  exports: Record<string, string | { types: string; default: string }>;
  dependencies: Record<string, string>;
};

/** The published entries that are code. The data (`./data/…`) is written by the build, which `yarn core:check` checks. */
const code = Object.entries(entries).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[0] !== './loader');

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && /\.(ts|tsx|astro|mjs)$/.test(f.name) && !/\/(node_modules|dist|\.astro)(\/|$)/.test(f.parentPath))
    .map((f) => join(f.parentPath, f.name));

/** Every module a file names: `from '…'`, `import '…'` and `import('…')`. */
const importsOf = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(/(?:^|[\s;}])(?:from\s+|import\s+|import\(\s*)(['"])([^'"\n]+)\1/g)].map((m) => m[2]!);

/** The files an entry loads, itself included, and the packages they import. */
function reach(entry: string): { files: Set<string>; packages: Set<string> } {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!file.endsWith('.ts')) return;
    for (const spec of importsOf(file)) {
      if (spec.startsWith('.')) visit(resolve(dirname(file), spec));
      else packages.add(spec.startsWith('node:') ? spec : spec.split('/')[0]!);
    }
  };
  visit(join(CORE, entry));
  return { files: seen, packages };
}

describe('the core package', () => {
  it('imports nothing outside its folder, each file by its full name', () => {
    const wrong = files(SRC).flatMap((file) =>
      importsOf(file)
        .filter((spec) => spec.startsWith('.'))
        .filter((spec) => {
          const target = resolve(dirname(file), spec);
          return !target.startsWith(`${SRC}/`) || !existsSync(target) || !/\.(ts|json)$/.test(target);
        })
        .map((spec) => `${relative(ROOT, file)}: ${spec}`),
    );
    expect(wrong).toEqual([]);
  });

  it.each(code)('%s never reaches the loader, Node, YAML or zod', (_, entry) => {
    const { files, packages } = reach(entry);
    expect(files.size).toBeGreaterThan(1);
    expect([...files].filter((f) => f.startsWith(join(SRC, 'loader')))).toEqual([]);
    expect([...packages].filter((p) => !(p in dependencies))).toEqual([]);
  });

  it('only loads the evaluator from the main entry and the reports, which need an analysis', () => {
    const loading = code.filter(([, entry]) => reach(entry).packages.has('csp_evaluator')).map(([name]) => name);
    expect(loading).toEqual(['.', './reports']);
  });
});

describe('the CLI package', () => {
  const CLI_SRC = join(ROOT, 'packages/cli/src');
  const cliFiles = files(CLI_SRC).filter((f) => !f.endsWith('.test.ts'));
  const used = cliFiles.flatMap((file) => importsOf(file).map((spec) => ({ file: relative(ROOT, file), spec })));
  const published = Object.keys(
    (JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8')) as { publishConfig: { exports: Record<string, unknown> } }).publishConfig.exports,
  );

  it("uses only Node, its own files and the core's published entries", () => {
    expect(cliFiles.length).toBeGreaterThan(3);
    const wrong = used.filter(({ file, spec }) => {
      if (spec.startsWith('node:')) return false;
      if (spec.startsWith('.')) return !resolve(dirname(join(ROOT, file)), spec).startsWith(`${CLI_SRC}/`);
      return !(spec.startsWith('@csp-explained/core') && published.includes(spec.replace('@csp-explained/core', '.')));
    });
    expect(wrong).toEqual([]);
  });
});

describe('the MCP server package', () => {
  const MCP_SRC = join(ROOT, 'packages/mcp/src');
  const manifest = JSON.parse(readFileSync(join(ROOT, 'packages/mcp/package.json'), 'utf8')) as { dependencies: Record<string, string> };
  const published = Object.keys(
    (JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8')) as { publishConfig: { exports: Record<string, unknown> } }).publishConfig.exports,
  );
  // `testing.ts` is the tests' own: nothing published reaches it (checked below).
  const mcpFiles = files(MCP_SRC).filter((f) => !f.endsWith('.test.ts') && f !== join(MCP_SRC, 'testing.ts'));
  const used = mcpFiles.flatMap((file) => importsOf(file).map((spec) => ({ file: relative(ROOT, file), spec })));

  it("uses only Node, its own files, the core's published entries, the MCP SDK and zod", () => {
    expect(mcpFiles.length).toBeGreaterThan(5);
    expect(Object.keys(manifest.dependencies)).toEqual(['@csp-explained/core', '@modelcontextprotocol/server', 'zod']);
    const wrong = used.filter(({ file, spec }) => {
      if (spec.startsWith('node:') || spec === 'zod/v4' || /^@modelcontextprotocol\/server(\/stdio)?$/.test(spec)) return false;
      if (spec.startsWith('.')) return !resolve(dirname(join(ROOT, file)), spec).startsWith(`${MCP_SRC}/`) || spec.endsWith('/testing.ts');
      return !(spec.startsWith('@csp-explained/core') && published.includes(spec.replace('@csp-explained/core', '.')));
    });
    expect(wrong).toEqual([]);
  });

  it('writes nothing on stdout while it serves: the protocol is there', () => {
    const writing = mcpFiles.filter((f) => /console\.(log|info|debug|table)|process\.stdout/.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f));
    // Its entry prints --help and --version, before it serves anything.
    expect(writing).toEqual(['packages/mcp/src/mcp.ts']);
  });
});

describe('the rest of the repository', () => {
  const outside = ['website', 'scripts', 'infra/bin', 'infra/lib', 'infra/lambda'].flatMap((dir) => files(join(ROOT, dir)));
  const used = outside.flatMap((file) => importsOf(file).map((spec) => ({ file: relative(ROOT, file), spec })));

  it('uses the core only through its entries', () => {
    const core = used.filter(({ spec }) => spec.startsWith('@csp-explained/core'));
    expect(core.length).toBeGreaterThan(50);
    expect(core.filter(({ spec }) => !(spec.replace('@csp-explained/core', '.') in entries))).toEqual([]);
    // The content's YAML is data, not code: Vite reads it for the pages.
    expect(used.filter(({ spec }) => spec.startsWith('.') && spec.includes('packages/') && !spec.endsWith('.yaml?raw'))).toEqual([]);
  });

  it.each(['cli', 'mcp'])('uses the %s package only for its reference, in the pages (at build time) and their tests', (name) => {
    const entry = `@csp-explained/${name}`;
    const imports = used.filter(({ spec }) => spec.startsWith(entry));
    expect(imports.length).toBeGreaterThan(1);
    expect(imports.filter(({ file, spec }) => spec !== `${entry}/reference` || !/^website\/(src\/pages\/.+\.astro|tests\/.+\.ts)$/.test(file))).toEqual([]);
  });

  it.each([
    ['cli', 5],
    ['mcp', 1],
  ] as const)('deploys the site when what its reference of the %s package reads changes', (name, least) => {
    const workflow = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
    const notSite = new RegExp(/^ +NOT_SITE: '(.+)'$/m.exec(workflow)![1]!);
    const read = [...reach(`../${name}/src/reference.ts`).files].map((f) => relative(ROOT, f));
    expect(read.length).toBeGreaterThanOrEqual(least);
    expect(read.filter((f) => notSite.test(f))).toEqual([]);
  });

  it('uses the loader only at build time', () => {
    const loader = used.filter(({ spec }) => spec === '@csp-explained/core/loader').map(({ file }) => file);
    const build = ['website/content-module.ts', 'website/src/lib/site-content.ts'];
    expect(loader).toEqual(expect.arrayContaining(build));
    expect(loader.filter((file) => !build.includes(file) && !file.startsWith('scripts/'))).toEqual([]);
  });
});
