import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_URL } from '../website/src/config';

/**
 * Versions come from commit titles (Conventional Commits, see CONTRIBUTING.md › Commit messages):
 *
 *   yarn tsx scripts/release.ts check <range>          fails on any commit in the range whose title doesn't follow it,
 *                                                      or that isn't signed off (from SIGN_OFF_FROM on)
 *   yarn tsx scripts/release.ts check-message <file>   the same for one message (the commit-msg hook)
 *   yarn tsx scripts/release.ts next [notes.md]        prints the site's next version and writes its notes, or prints
 *                                                      nothing
 *   yarn tsx scripts/release.ts next-core [notes.md]   the same for the core package
 *   yarn tsx scripts/release.ts next-cli [notes.md]    the same for the CLI package
 *   yarn tsx scripts/release.ts next-mcp [notes.md]    the same for the MCP server's package
 *
 * The deploy workflow runs `next` once the site is live, then tags (`v*`) and publishes the release. The publish-core
 * workflow runs `next-core`, publishes to npm, then does the same (`core-v*`); `next-cli` is the CLI's (`cli-v*`), and
 * `next-mcp` the MCP server's (`mcp-v*`). The packages share one version, and every release publishes them all (see
 * `packagesCommits`).
 */

export const TYPES = ['feat', 'fix', 'perf', 'docs', 'chore', 'ci', 'test', 'refactor', 'style', 'build', 'revert'] as const;
export type CommitType = (typeof TYPES)[number];

export interface Commit {
  type: CommitType;
  scope?: string;
  breaking: boolean;
  summary: string;
  hash?: string;
}

const TITLE = new RegExp(`^(${TYPES.join('|')})(?:\\(([a-z0-9-]+)\\))?(!)?: (\\S.*)$`);

/** A commit title (and body, for the `BREAKING CHANGE:` footer), or undefined when it doesn't follow the convention. */
export function parseCommit(subject: string, body = ''): Commit | undefined {
  const m = TITLE.exec(subject.trim());
  if (!m) return undefined;
  const [, type, scope, bang, summary] = m;
  return {
    type: type as CommitType,
    ...(scope && { scope }),
    breaking: bang === '!' || /^BREAKING[ -]CHANGE: /m.test(body),
    summary: summary!.trim(),
  };
}

/** Messages git writes itself (merges, reverts, autosquash) are let through. */
export const isGitGenerated = (subject: string) => /^(Merge |Revert "|fixup! |squash! |amend! )/.test(subject);

/** The scopes of changes to a package alone, which the site's version doesn't count. */
const PACKAGE_SCOPES = new Set(['core', 'cli', 'mcp']);

/** What the site's version counts: everything but changes to a package alone. */
export const siteCommits = (commits: Commit[]) => commits.filter((c) => !PACKAGE_SCOPES.has(c.scope ?? ''));

type Bump = 'major' | 'minor' | 'patch';

function bumpOf(c: Commit): Bump | undefined {
  if (c.breaking) return 'major';
  if (c.type === 'feat') return 'minor';
  if (c.type === 'fix' || c.type === 'perf') return 'patch';
  return undefined;
}

/** The version after these commits, or undefined when none of them calls for a release (docs, chore, ci…). */
export function nextVersion(current: string, commits: Commit[]): string | undefined {
  const bumps = new Set(commits.map(bumpOf));
  const [major, minor, patch] = current.replace(/^v/, '').split('.').map(Number) as [number, number, number];
  if (bumps.has('major')) return `${major + 1}.0.0`;
  if (bumps.has('minor')) return `${major}.${minor + 1}.0`;
  if (bumps.has('patch')) return `${major}.${minor}.${patch + 1}`;
  return undefined;
}

export const FIRST_CORE_VERSION = '0.1.0';
/** Its notes are written by hand: there is no earlier version to list the changes from. */
export const FIRST_CORE_NOTES = join(import.meta.dirname, '..', 'docs', 'releases', `core-v${FIRST_CORE_VERSION}.md`);

/** The catalogue's published data. */
const CATALOGUE_DATA = /^catalogue\/(vendors|i18n)\/.+\.yaml$/;
/** What else ends up in the package, or shapes what does (the loader and the build write the data). */
const CORE_FILES = /^(packages\/core\/((src|content)\/.+|scripts\/build\.ts|package\.json|tsconfig[\w.]*\.json|README\.md|NOTICE\.md|LICENSE)|catalogue\/LICENSE)$/;
const CORE_TEST_FILES = /\.test\.ts$|^packages\/core\/src\/(csp\/(console-messages|violation-reports)\/|reports\/shop-reports\.log$)/;

export const isCatalogueData = (path: string) => CATALOGUE_DATA.test(path);
export const isCoreFile = (path: string) => isCatalogueData(path) || (CORE_FILES.test(path) && !CORE_TEST_FILES.test(path));

/**
 * The commits the core's version counts, as they count for it. `core` ones always do. Others do when they change what
 * is in the package (for `catalogue`, its data), and a breaking change elsewhere than in the core or the catalogue
 * breaks the site, not the package.
 */
export function coreCommits(commits: (Commit & { files: string[] })[]): Commit[] {
  return commits.flatMap(({ files, ...c }) => {
    if (c.scope === 'core') return [c];
    if (c.scope === 'catalogue') return files.some(isCatalogueData) ? [c] : [];
    return files.some(isCoreFile) ? [{ ...c, breaking: false }] : [];
  });
}

/**
 * A package's version after these commits, from its last tag (`<name>-v1.2.3`) if any, else its first version. During
 * 0.x, a breaking change is a minor version, so 1.0.0 never comes by itself: releasing it is a decision.
 */
function nextPackageVersion(current: string | undefined, commits: Commit[], first: string): string | undefined {
  if (!current) return first;
  const version = current.replace(/^[a-z]+-/, '');
  const initial = /^v?0\./.test(version);
  return nextVersion(version, initial ? commits.map((c) => (c.breaking ? { ...c, breaking: false, type: 'feat' } : c)) : commits);
}

/**
 * The packages' version after these commits (see `packagesCommits`), from the last `core-v*` tag. They all
 * share it: CLI 0.4.0 runs on core 0.4.0.
 */
export const nextPackagesVersion = (current: string | undefined, commits: Commit[]) => nextPackageVersion(current, commits, FIRST_CORE_VERSION);

/** The CLI came out with the packages' 0.2.0: its notes, written by hand, link to that version's files. */
export const FIRST_CLI_VERSION = '0.2.0';
export const FIRST_CLI_NOTES = join(import.meta.dirname, '..', 'docs', 'releases', `cli-v${FIRST_CLI_VERSION}.md`);

/** What ends up in the CLI package, or shapes it. */
const CLI_FILES = /^packages\/cli\/(src\/.+|scripts\/build\.ts|package\.json|tsconfig[\w.]*\.json|README\.md|NOTICE\.md|LICENSE)$/;
const CLI_TEST_FILES = /\.test\.ts$/;

export const isCliFile = (path: string) => CLI_FILES.test(path) && !CLI_TEST_FILES.test(path);

/** The MCP server came out with the packages' 0.11.0: its notes, written by hand, link to that version's files. */
export const FIRST_MCP_VERSION = '0.11.0';
export const FIRST_MCP_NOTES = join(import.meta.dirname, '..', 'docs', 'releases', `mcp-v${FIRST_MCP_VERSION}.md`);

/** What ends up in the MCP server's package, or shapes it. */
const MCP_FILES = /^packages\/mcp\/(src\/.+|scripts\/build\.ts|package\.json|tsconfig[\w.]*\.json|README\.md|NOTICE\.md|LICENSE)$/;

export const isMcpFile = (path: string) => MCP_FILES.test(path) && !/\.test\.ts$/.test(path);

type Files = { files: string[] };

/**
 * The commits the notes of a package built on the core list. Its own scope's always are, and others that change what is
 * in it. So are those the core's notes list: it gets the core's changes (its new tools, for one). A breaking change
 * elsewhere doesn't break it: if it has to change, that is a commit of its own scope.
 */
const builtOnCore = (scope: string, isFile: (path: string) => boolean) => (commits: (Commit & Files)[]): Commit[] =>
  commits.flatMap((commit) => {
    const { files, ...c } = commit;
    if (c.scope === scope) return [c];
    const counted = files.some(isFile) || coreCommits([commit]).length > 0;
    return counted ? [{ ...c, breaking: false }] : [];
  });

export const cliCommits = builtOnCore('cli', isCliFile);
export const mcpCommits = builtOnCore('mcp', isMcpFile);

/**
 * The commits the packages' shared version counts: the core's (`coreCommits`), the CLI's and the MCP server's. A
 * breaking change to one is breaking for all, since they share the version.
 */
export function packagesCommits(commits: (Commit & Files)[]): Commit[] {
  return commits.flatMap((commit) => {
    const core = coreCommits([commit]);
    if (core.length > 0) return core;
    const cli = cliCommits([commit]);
    // A commit of one scope that also touches the other package counts as its scope says: breaking or not.
    return commit.scope === 'mcp' || cli.length === 0 ? mcpCommits([commit]) : cli;
  });
}

/** The core's notes. A version with nothing for the core says so: it comes out because of the CLI or the MCP server. */
export function coreNotes(commits: Commit[], previousTag: string, nextTag: string): string {
  const notes = releaseNotes(commits, previousTag, nextTag);
  if (commits.some((c) => c.breaking || c.type === 'feat' || c.type === 'fix' || c.type === 'perf')) return notes;
  return `Nothing changes in the core in this version. It comes out with the packages built on it, which share its version: see ${nextTag.replace(/^core-/, 'cli-')} and ${nextTag.replace(/^core-/, 'mcp-')}.\n\n${notes}`;
}

const line = (c: Commit) => {
  const text = c.summary.charAt(0).toUpperCase() + c.summary.slice(1);
  return `- ${c.scope ? `**${c.scope}**: ` : ''}${text}${c.hash ? ` (${c.hash.slice(0, 7)})` : ''}`;
};

/** Release notes: breaking changes, new features and fixes; housekeeping commits are left out. */
export function releaseNotes(commits: Commit[], previousTag: string, nextTag: string): string {
  const sections: [string, Commit[]][] = [
    ['Breaking changes', commits.filter((c) => c.breaking)],
    ['New features', commits.filter((c) => !c.breaking && c.type === 'feat')],
    ['Fixes', commits.filter((c) => !c.breaking && (c.type === 'fix' || c.type === 'perf'))],
  ];
  const body = sections.filter(([, list]) => list.length > 0).map(([title, list]) => `## ${title}\n\n${list.map(line).join('\n')}`);
  return [...body, `**Full changelog**: ${REPO_URL}/compare/${previousTag}...${nextTag}`].join('\n\n') + '\n';
}

/**
 * Every commit authored from this day on (the author's own date) carries a `Signed-off-by:` line for its author: the
 * Developer Certificate of Origin (CONTRIBUTING.md). Older commits came before the rule.
 */
export const SIGN_OFF_FROM = '2026-11-25';

export interface GitCommit {
  hash: string;
  subject: string;
  body: string;
  authorName: string;
  authorEmail: string;
  /** ISO 8601, in the author's time zone. */
  authorDate: string;
}

/** Bots (Dependabot, GitHub Actions) can't certify anything: their commits need no sign-off. */
const isBot = (email: string) => /\[bot\]@users\.noreply\.github\.com$/i.test(email);

/** Whether the commit needs a sign-off and lacks one from its author (same e-mail address). */
export function missingSignOff(c: Omit<GitCommit, 'hash'>): boolean {
  if (c.authorDate.slice(0, 10) < SIGN_OFF_FROM || isBot(c.authorEmail) || isGitGenerated(c.subject)) return false;
  const signers = [...c.body.matchAll(/^Signed-off-by: .*<([^>]+)>\s*$/gm)].map((m) => m[1]!.toLowerCase());
  return !signers.includes(c.authorEmail.toLowerCase());
}

/** Commits in a git range, oldest first, without merges. */
function gitCommits(range: string): GitCommit[] {
  const out = execFileSync('git', ['log', '--no-merges', '--reverse', '--format=%H%x1f%s%x1f%an%x1f%ae%x1f%aI%x1f%b%x1e', range], { encoding: 'utf8' });
  return out
    .split('\x1e')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [hash = '', subject = '', authorName = '', authorEmail = '', authorDate = '', body = ''] = r.split('\x1f');
      return { hash, subject, body, authorName, authorEmail, authorDate };
    });
}

/** The files a commit changes; a moved file counts at both places. */
const filesOf = (hash: string) =>
  execFileSync('git', ['diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', '-z', hash], { encoding: 'utf8' }).split('\0').filter(Boolean);

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const parsedCommits = (range: string) =>
  gitCommits(range).flatMap((c) => {
    const parsed = parseCommit(c.subject, c.body);
    return parsed ? [{ ...parsed, hash: c.hash }] : [];
  });

/** The last `<name>-v*` tag this commit contains, apart from its own: the core's run has just tagged it when the others start. */
function previousTag(name: string): string | undefined {
  const own = new Set(git('tag', '--points-at', 'HEAD', '--list', `${name}-v*`).split('\n'));
  return git('tag', '--merged', 'HEAD', '--list', `${name}-v*`, '--sort=-v:refname')
    .split('\n')
    .find((tag) => tag && !own.has(tag));
}

const commitsSince = (tag: string) => parsedCommits(`${tag}..HEAD`).map((c) => ({ ...c, files: filesOf(c.hash) }));

const BUILT_ON_CORE = {
  cli: { first: FIRST_CLI_VERSION, notes: FIRST_CLI_NOTES, commits: cliCommits },
  mcp: { first: FIRST_MCP_VERSION, notes: FIRST_MCP_NOTES, commits: mcpCommits },
};

/**
 * Prints a package's next version and writes its notes, or prints nothing. The packages share the version,
 * counted from the last `core-v*` tag (the last one this commit contains, since a re-run of an older commit must not
 * release again what came after it). Each package's notes list what changed for it since its own last tag.
 */
function nextRelease(name: 'core' | 'cli' | 'mcp', notesFile = 'notes.md') {
  const previous = previousTag('core');
  const version = nextPackagesVersion(previous, previous ? packagesCommits(commitsSince(previous)) : []);
  const tag = `${name}-v${version}`;
  if (!version) {
    console.error(`No ${name} release: nothing in the packages calls for one since ${previous}.`);
  } else if (git('tag', '--list', tag)) {
    // Released already: by an earlier run of this commit, or this commit is older than that release.
    console.error(`No ${name} release: ${tag} already exists.`);
  } else if (name === 'core') {
    writeFileSync(notesFile, previous ? coreNotes(coreCommits(commitsSince(previous)), previous, tag) : readFileSync(FIRST_CORE_NOTES, 'utf8'));
    console.log(version);
  } else {
    const { first, notes, commits } = BUILT_ON_CORE[name];
    const own = previousTag(name);
    if (!own && version !== first) {
      console.error(`The first notes of ${name} are written for ${first}, and this version is ${version}: update its first version and its notes.`);
      process.exit(1);
    }
    writeFileSync(notesFile, own ? releaseNotes(commits(commitsSince(own)), own, tag) : readFileSync(notes, 'utf8'));
    console.log(version);
  }
}

const HELP = 'Commit titles follow `type(scope): summary`, e.g. `feat(catalogue): add Axeptio` (CONTRIBUTING.md › Commit messages).';
const SIGN_OFF_HELP = 'Sign off each commit with `git commit -s` (CONTRIBUTING.md › Commit messages); `git commit --amend -s --no-edit` fixes the last one.';

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const [command, arg] = process.argv.slice(2);
  if (command === 'check' && arg) {
    const commits = gitCommits(arg);
    const bad = commits.filter((c) => !isGitGenerated(c.subject) && !parseCommit(c.subject, c.body));
    for (const c of bad) console.error(`✗ ${c.hash.slice(0, 7)} ${c.subject}`);
    if (bad.length > 0) console.error(HELP);
    const unsigned = commits.filter(missingSignOff);
    for (const c of unsigned) console.error(`✗ ${c.hash.slice(0, 7)} not signed off by ${c.authorName} <${c.authorEmail}>`);
    if (unsigned.length > 0) console.error(SIGN_OFF_HELP);
    if (bad.length + unsigned.length > 0) process.exit(1);
    console.log(`✓ commit titles follow the convention, and commits are signed off (${arg})`);
  } else if (command === 'check-message' && arg) {
    const [subject = '', ...rest] = readFileSync(arg, 'utf8').split('\n').filter((l) => !l.startsWith('#'));
    if (!isGitGenerated(subject) && !parseCommit(subject, rest.join('\n'))) {
      console.error(`✗ ${subject}\n${HELP}`);
      process.exit(1);
    }
    // The commit being made: its author is whoever git will record, dated now.
    const ident = /^(.*) <([^>]*)> (\d+)/.exec(execFileSync('git', ['var', 'GIT_AUTHOR_IDENT'], { encoding: 'utf8' }));
    const today = new Date().toLocaleDateString('sv');
    if (ident && missingSignOff({ subject, body: rest.join('\n'), authorName: ident[1]!, authorEmail: ident[2]!, authorDate: today })) {
      console.error(`✗ not signed off by ${ident[1]} <${ident[2]}>\n${SIGN_OFF_HELP}`);
      process.exit(1);
    }
  } else if (command === 'next') {
    const previous = git('describe', '--tags', '--abbrev=0', '--match', 'v*');
    const commits = siteCommits(parsedCommits(`${previous}..HEAD`));
    const version = nextVersion(previous, commits);
    if (version) {
      writeFileSync(arg ?? 'notes.md', releaseNotes(commits, previous, `v${version}`));
      console.log(version);
    } else {
      console.error(`No release: no feat, fix or breaking commit since ${previous}.`);
    }
  } else if (command === 'next-core') {
    nextRelease('core', arg);
  } else if (command === 'next-cli') {
    nextRelease('cli', arg);
  } else if (command === 'next-mcp') {
    nextRelease('mcp', arg);
  } else {
    console.error('Usage: release.ts check <range> | check-message <file> | next [notes.md] | next-core [notes.md] | next-cli [notes.md] | next-mcp [notes.md]');
    process.exit(2);
  }
}
