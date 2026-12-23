import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cliCommits,
  FIRST_CLI_NOTES,
  FIRST_CLI_VERSION,
  coreCommits,
  FIRST_CORE_NOTES,
  FIRST_CORE_VERSION,
  FIRST_MCP_NOTES,
  FIRST_MCP_VERSION,
  isCliFile,
  isMcpFile,
  mcpCommits,
  isCoreFile,
  isGitGenerated,
  missingSignOff,
  coreNotes,
  nextPackagesVersion,
  packagesCommits,
  nextVersion,
  parseCommit,
  releaseNotes,
  SIGN_OFF_FROM,
  siteCommits,
  type Commit,
} from './release';

describe('parseCommit', () => {
  it('reads the type, scope and summary', () => {
    expect(parseCommit('feat(catalogue): add Axeptio')).toEqual({ type: 'feat', scope: 'catalogue', breaking: false, summary: 'add Axeptio' });
    expect(parseCommit('docs: split the README')).toEqual({ type: 'docs', breaking: false, summary: 'split the README' });
  });

  it('sees breaking changes in the title or in a footer', () => {
    expect(parseCommit('feat!: new share-link format')?.breaking).toBe(true);
    expect(parseCommit('fix(catalogue)!: rename the requirement types')?.breaking).toBe(true);
    expect(parseCommit('feat: new share-link format', 'Longer text.\n\nBREAKING CHANGE: old links stop working')?.breaking).toBe(true);
    expect(parseCommit('feat: mention a breaking change in passing', 'Not a BREAKING CHANGE: footer here')?.breaking).toBe(false);
  });

  it('refuses titles that do not follow the convention', () => {
    for (const title of ['Add Axeptio to the catalogue', 'feature: add Axeptio', 'feat:add Axeptio', 'feat(Catalogue): add Axeptio', 'feat: ', 'FEAT: add Axeptio']) {
      expect(parseCommit(title), title).toBeUndefined();
    }
  });

  it('lets messages written by git through', () => {
    expect(isGitGenerated('Merge pull request #12 from tcoppin/catalogue/vendor-docs-changed')).toBe(true);
    expect(isGitGenerated('Revert "feat: add Axeptio"')).toBe(true);
    expect(isGitGenerated('fixup! feat: add Axeptio')).toBe(true);
    expect(isGitGenerated('Add Axeptio')).toBe(false);
  });
});

const commit = (title: string, body = '') => parseCommit(title, body)!;

describe('nextVersion', () => {
  it('follows the biggest change since the last version', () => {
    expect(nextVersion('v1.1.0', [commit('fix: a typo'), commit('docs: readme')])).toBe('1.1.1');
    expect(nextVersion('v1.1.0', [commit('fix: a typo'), commit('feat: add a tool')])).toBe('1.2.0');
    expect(nextVersion('v1.1.3', [commit('feat: add a tool')])).toBe('1.2.0');
    expect(nextVersion('v1.1.3', [commit('feat: add a tool'), commit('fix: x', 'BREAKING CHANGE: y')])).toBe('2.0.0');
    expect(nextVersion('v1.1.0', [commit('perf: faster parser')])).toBe('1.1.1');
  });

  it('releases nothing for housekeeping alone', () => {
    expect(nextVersion('v1.1.0', [commit('docs: readme'), commit('chore: snapshots'), commit('ci: release job')])).toBeUndefined();
    expect(nextVersion('v1.1.0', [])).toBeUndefined();
  });
});

describe('releaseNotes', () => {
  it('lists breaking changes, features and fixes, leaving housekeeping out', () => {
    const commits: Commit[] = [
      { ...commit('feat(catalogue): add Axeptio'), hash: 'aa76bdd0000000' },
      { ...commit('docs: split the README'), hash: '464a91a0000000' },
      { ...commit('fix(i18n): keep the # part'), hash: 'c5af8ab0000000' },
      { ...commit('feat!: new share-link format'), hash: '97088ca0000000' },
    ];
    expect(releaseNotes(commits, 'v1.1.0', 'v2.0.0')).toBe(
      [
        '## Breaking changes',
        '',
        '- New share-link format (97088ca)',
        '',
        '## New features',
        '',
        '- **catalogue**: Add Axeptio (aa76bdd)',
        '',
        '## Fixes',
        '',
        '- **i18n**: Keep the # part (c5af8ab)',
        '',
        '**Full changelog**: https://github.com/tcoppin/csp-explained/compare/v1.1.0...v2.0.0',
        '',
      ].join('\n'),
    );
  });
});

describe('missingSignOff', () => {
  const me = { subject: 'fix(analyzer): a fix', authorName: 'Ada', authorEmail: 'ada@example.com', authorDate: `${SIGN_OFF_FROM}T18:00:00-05:00` };

  it('asks every new commit for a sign-off by its own author', () => {
    expect(missingSignOff({ ...me, body: '' })).toBe(true);
    expect(missingSignOff({ ...me, body: 'Signed-off-by: Ada <ada@example.com>' })).toBe(false);
    expect(missingSignOff({ ...me, body: 'Why.\n\nSigned-off-by: Ada <ADA@example.com>\nCo-Authored-By: X <x@example.com>' })).toBe(false);
    // Someone else's sign-off doesn't certify the author's work.
    expect(missingSignOff({ ...me, body: 'Signed-off-by: Bob <bob@example.com>' })).toBe(true);
  });

  it("leaves out commits from before the rule (by the author's own date), bots, and merges", () => {
    expect(missingSignOff({ ...me, body: '', authorDate: '2026-11-24T23:20:00-05:00' })).toBe(false);
    expect(missingSignOff({ ...me, body: '', authorEmail: '49699333+dependabot[bot]@users.noreply.github.com' })).toBe(false);
    // The author the vendor-watch workflow gives its commits.
    expect(missingSignOff({ ...me, body: '', authorEmail: '41898282+github-actions[bot]@users.noreply.github.com' })).toBe(false);
    expect(missingSignOff({ ...me, body: '', subject: "Merge branch 'main'" })).toBe(false);
  });
});

describe("the site's and the core's versions", () => {
  const PARSER = 'packages/core/src/csp/parser.ts';
  const TOOL = 'catalogue/vendors/hotjar.yaml';
  const PAGE = 'website/src/pages/404.astro';

  it.each([
    // title, files, site (from 1.2.3), core (from 0.2.3), core (from 1.2.3)
    ['feat(core): a new function', [PARSER], undefined, '0.3.0', '1.3.0'],
    ['fix(core): a wrong type', [PARSER], undefined, '0.2.4', '1.2.4'],
    ['feat(core)!: rename a function', [PARSER], undefined, '0.3.0', '2.0.0'],
    ['docs(core): the README', ['packages/core/README.md'], undefined, undefined, undefined],
    ['feat(catalogue): a tool', [TOOL], '1.3.0', '0.3.0', '1.3.0'],
    ['fix(catalogue): a translation', ['catalogue/i18n/fr/hotjar.yaml'], '1.2.4', '0.2.4', '1.2.4'],
    ['fix(catalogue)!: rename the types', [TOOL], '2.0.0', '0.3.0', '2.0.0'],
    ['fix(catalogue): the snapshots', ['catalogue/doc-snapshots.json'], '1.2.4', undefined, undefined],
    ['fix(analyzer): read a policy better', [PARSER, PAGE], '1.2.4', '0.2.4', '1.2.4'],
    ['feat: a new explanation', ['packages/core/content/fr/sources.yaml'], '1.3.0', '0.3.0', '1.3.0'],
    ['feat(analyzer)!: new share links', [PARSER, PAGE], '2.0.0', '0.3.0', '1.3.0'],
    ['fix(analyzer)!: new share links', [PARSER, PAGE], '2.0.0', '0.2.4', '1.2.4'],
    ['feat(analyzer): a new view', [PAGE], '1.3.0', undefined, undefined],
    ['refactor: move a function', [PARSER], undefined, undefined, undefined],
  ])('%s', (title, files, site, core, stableCore) => {
    const c = commit(title);
    expect(nextVersion('v1.2.3', siteCommits([c]))).toBe(site);
    expect(nextPackagesVersion('core-v0.2.3', coreCommits([{ ...c, files }]))).toBe(core);
    expect(nextPackagesVersion('core-v1.2.3', coreCommits([{ ...c, files }]))).toBe(stableCore);
  });

  it('start the core at 0.1.0, whatever came before', () => {
    expect(nextPackagesVersion(undefined, [])).toBe('0.1.0');
    expect(nextPackagesVersion(undefined, [commit('feat(core)!: x')])).toBe('0.1.0');
  });

  it("have notes for the core's first version, with links that work and the README's example", () => {
    const root = join(import.meta.dirname, '..');
    const notes = readFileSync(FIRST_CORE_NOTES, 'utf8');
    // A release page isn't in a folder: relative links don't work there. Links to files stay on this version's.
    const links = [...notes.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    expect(links.filter((link) => !link.startsWith('https://'))).toEqual([]);
    const files = links.flatMap((link) => link.split('/blob/').slice(1));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file.startsWith(`core-v${FIRST_CORE_VERSION}/`), file).toBe(true);
      expect(existsSync(join(root, file.slice(file.indexOf('/') + 1))), file).toBe(true);
    }
    // Release pages keep line breaks: a paragraph or a list item is one line.
    const text = notes.replace(/^```[\s\S]*?^```$/gm, '```');
    expect([...text.matchAll(/^(?!#|\||```).+\n(?!- |\||#|```|\n).+/gm)].map((m) => m[0])).toEqual([]);
    // `yarn core:check` runs the README's examples.
    const example = /^```js\n([\s\S]*?)^```$/m.exec(notes)![1]!;
    expect(readFileSync(join(root, 'packages/core/README.md'), 'utf8')).toContain(example);
  });

  it('keep the core in 0.x until someone decides otherwise', () => {
    expect(nextPackagesVersion('core-v0.9.9', [commit('feat(core)!: x'), commit('fix(core): y')])).toBe('0.10.0');
  });

  it('list in the notes what is breaking for the core only', () => {
    const commits = coreCommits([
      { ...commit('feat(core)!: rename a function'), files: [PARSER] },
      { ...commit('feat(analyzer)!: new share links'), files: [PARSER] },
    ]);
    const [breaking, features] = releaseNotes(commits, 'core-v0.1.0', 'core-v0.2.0').split('## New features');
    expect(breaking).toContain('Rename a function');
    expect(breaking).not.toContain('New share links');
    expect(features).toContain('New share links');
    expect(features).toContain('core-v0.1.0...core-v0.2.0');
  });

  it.each([
    'packages/core/src/index.ts',
    'packages/core/src/i18n/fr.json',
    'packages/core/src/loader/content-loader.ts',
    'packages/core/content/directives.yaml',
    'packages/core/scripts/build.ts',
    'packages/core/package.json',
    'packages/core/tsconfig.build.json',
    'packages/core/README.md',
    'catalogue/LICENSE',
    TOOL,
  ])('%s is in the package, or shapes it', (path) => expect(isCoreFile(path)).toBe(true));

  it.each([
    'packages/core/src/csp/parser.test.ts',
    'packages/core/src/csp/violation-reports/firefox-reporting-api.json',
    'packages/core/src/csp/console-messages/firefox-enforced.txt',
    'packages/core/src/reports/shop-reports.log',
    'packages/core/scripts/check-package.ts',
    'catalogue/doc-snapshots.json',
    'scripts/release.ts',
    'yarn.lock',
    PAGE,
  ])("%s isn't", (path) => expect(isCoreFile(path)).toBe(false));
});

describe("the CLI's version, shared with the core", () => {
  const PARSER = 'packages/core/src/csp/parser.ts';
  const TOOL = 'catalogue/vendors/hotjar.yaml';
  const CHECK = 'packages/cli/src/check.ts';
  const PAGE = 'website/src/pages/404.astro';

  it.each([
    // title, files, site (from 1.2.3), packages (from 0.2.3), packages (from 1.2.3)
    ['feat(cli): a new option', [CHECK], undefined, '0.3.0', '1.3.0'],
    ['fix(cli): a wrong exit code', [CHECK], undefined, '0.2.4', '1.2.4'],
    ['feat(cli)!: rename an option', [CHECK], undefined, '0.3.0', '2.0.0'],
    ['docs(cli): the README', ['packages/cli/README.md'], undefined, undefined, undefined],
    ['test(cli): more cases', ['packages/cli/src/check.test.ts'], undefined, undefined, undefined],
    ['feat(core): a new function', [PARSER], undefined, '0.3.0', '1.3.0'],
    // One version for both: what breaks one breaks both.
    ['feat(core)!: rename a function', [PARSER], undefined, '0.3.0', '2.0.0'],
    ['feat(catalogue): a tool', [TOOL], '1.3.0', '0.3.0', '1.3.0'],
    ['fix(catalogue)!: rename the types', [TOOL], '2.0.0', '0.3.0', '2.0.0'],
    ['fix(catalogue): the snapshots', ['catalogue/doc-snapshots.json'], '1.2.4', undefined, undefined],
    ['feat(analyzer)!: new share links', [PARSER, PAGE], '2.0.0', '0.3.0', '1.3.0'],
    ['fix: a message', [CHECK, PAGE], '1.2.4', '0.2.4', '1.2.4'],
    ['feat(analyzer): a new view', [PAGE], '1.3.0', undefined, undefined],
    ['refactor(cli): move a function', [CHECK], undefined, undefined, undefined],
  ])('%s', (title, files, site, packages, stablePackages) => {
    const c = commit(title);
    expect(nextVersion('v1.2.3', siteCommits([c]))).toBe(site);
    expect(nextPackagesVersion('core-v0.2.3', packagesCommits([{ ...c, files }]))).toBe(packages);
    expect(nextPackagesVersion('core-v1.2.3', packagesCommits([{ ...c, files }]))).toBe(stablePackages);
  });

  it("lists the core's changes in the CLI's notes, and says when the core has none", () => {
    const fromCore = { ...commit('feat(catalogue): add a tool'), files: [TOOL] };
    const fromCli = { ...commit('fix(cli): a wrong exit code'), files: [CHECK] };
    const cli = releaseNotes(cliCommits([fromCore, fromCli]), 'cli-v0.2.0', 'cli-v0.3.0');
    expect(cli).toContain('Add a tool');
    expect(cli).toContain('A wrong exit code');
    expect(coreNotes(coreCommits([fromCli]), 'core-v0.2.0', 'core-v0.2.1')).toMatch(/^Nothing changes in the core in this version\. .* see cli-v0\.2\.1 and mcp-v0\.2\.1\./);
    expect(coreNotes(coreCommits([fromCore, fromCli]), 'core-v0.2.0', 'core-v0.3.0')).not.toContain('Nothing changes');
  });

  it("doesn't count CLI changes for the core", () => {
    expect(coreCommits([{ ...commit('feat(cli): a new option'), files: [CHECK] }])).toEqual([]);
  });

  it('has notes for its first version, with links that work', () => {
    const root = join(import.meta.dirname, '..');
    const notes = readFileSync(FIRST_CLI_NOTES, 'utf8');
    const links = [...notes.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    expect(links.filter((link) => !link.startsWith('https://'))).toEqual([]);
    const files = links.flatMap((link) => link.split('/blob/').slice(1));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file.startsWith(`cli-v${FIRST_CLI_VERSION}/`), file).toBe(true);
      expect(existsSync(join(root, file.slice(file.indexOf('/') + 1))), file).toBe(true);
    }
    const text = notes.replace(/^```[\s\S]*?^```$/gm, '```');
    expect([...text.matchAll(/^(?!#|\||```).+\n(?!- |\||#|```|\n).+/gm)].map((m) => m[0])).toEqual([]);
  });

  it('stays in 0.x until someone decides otherwise', () => {
    expect(nextPackagesVersion('core-v0.9.9', [commit('feat(cli)!: x')])).toBe('0.10.0');
  });

  it.each(['packages/cli/src/cli.ts', 'packages/cli/src/i18n/fr.json', 'packages/cli/scripts/build.ts', 'packages/cli/package.json', 'packages/cli/NOTICE.md'])(
    '%s is in the package, or shapes it',
    (path) => expect(isCliFile(path)).toBe(true),
  );

  it.each(['packages/cli/src/check.test.ts', 'packages/cli/scripts/check-package.ts', 'packages/core/src/index.ts', 'scripts/release.ts'])(
    "%s isn't",
    (path) => expect(isCliFile(path)).toBe(false),
  );
});

describe("the MCP server's version, shared with the core and the CLI", () => {
  const SERVER = 'packages/mcp/src/server.ts';
  const CHECK = 'packages/cli/src/check.ts';
  const TOOL = 'catalogue/vendors/hotjar.yaml';

  it('has notes for its first version, with links that work', () => {
    const root = join(import.meta.dirname, '..');
    const notes = readFileSync(FIRST_MCP_NOTES, 'utf8');
    const links = [...notes.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    expect(links.filter((link) => !link.startsWith('https://'))).toEqual([]);
    const files = links.flatMap((link) => link.split('/blob/').slice(1));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file.startsWith(`mcp-v${FIRST_MCP_VERSION}/`), file).toBe(true);
      expect(existsSync(join(root, file.slice(file.indexOf('/') + 1))), file).toBe(true);
    }
    const text = notes.replace(/^```[\s\S]*?^```$/gm, '```');
    expect([...text.matchAll(/^(?!#|\||```).+\n(?!- |\||#|```|\n).+/gm)].map((m) => m[0])).toEqual([]);
  });

  it.each([
    // title, files, site (from 1.2.3), packages (from 0.2.3), packages (from 1.2.3)
    ['feat(mcp): a new tool', [SERVER], undefined, '0.3.0', '1.3.0'],
    ['fix(mcp): a wrong description', [SERVER], undefined, '0.2.4', '1.2.4'],
    ['feat(mcp)!: rename a tool', [SERVER], undefined, '0.3.0', '2.0.0'],
    ['feat(mcp)!: rename a tool', [SERVER, CHECK], undefined, '0.3.0', '2.0.0'],
    ['feat(cli)!: rename an option', [SERVER, CHECK], undefined, '0.3.0', '2.0.0'],
    ['docs(mcp): the README', ['packages/mcp/README.md'], undefined, undefined, undefined],
    ['fix: a message', [SERVER], '1.2.4', '0.2.4', '1.2.4'],
  ])('%s %j', (title, files, site, packages, stablePackages) => {
    const c = commit(title);
    expect(nextVersion('v1.2.3', siteCommits([c]))).toBe(site);
    expect(nextPackagesVersion('core-v0.2.3', packagesCommits([{ ...c, files }]))).toBe(packages);
    expect(nextPackagesVersion('core-v1.2.3', packagesCommits([{ ...c, files }]))).toBe(stablePackages);
  });

  it("lists the core's changes in its notes, not the CLI's", () => {
    const listed = mcpCommits([
      { ...commit('feat(catalogue): add a tool'), files: [TOOL] },
      { ...commit('fix(cli): a wrong exit code'), files: [CHECK] },
      { ...commit('feat(mcp): a new tool'), files: [SERVER] },
    ]);
    expect(listed.map((c) => c.summary)).toEqual(['add a tool', 'a new tool']);
  });

  it.each(['packages/mcp/src/mcp.ts', 'packages/mcp/scripts/build.ts', 'packages/mcp/package.json', 'packages/mcp/NOTICE.md'])('%s is in the package, or shapes it', (path) =>
    expect(isMcpFile(path)).toBe(true),
  );

  it.each(['packages/mcp/src/server.test.ts', 'packages/mcp/scripts/check-package.ts', 'packages/cli/src/check.ts'])("%s isn't", (path) => expect(isMcpFile(path)).toBe(false));
});
