import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

/**
 * Checks the CLI as someone installing it gets it: the packed file, in an empty project outside the repository, run
 * through the command npm installs.
 *
 *   yarn cli:check                          builds and packs the CLI and the core first
 *   yarn cli:check <cli.tgz>                checks this file
 *   yarn cli:check --out <file>             builds, packs the CLI to this file, and checks it
 *   yarn cli:check … --core <core.tgz>      with this core instead of one packed now (CI: the one its core job checked)
 *   yarn cli:check … --core npm             with the core from npm, as its dependency names it (before publishing)
 */
const CLI = join(import.meta.dirname, '..');
const CORE = join(CLI, '..', 'core');
const ROOT = join(CLI, '..', '..');
const NAME = '@csp-explained/cli';

const problems: string[] = [];
async function step(name: string, run: () => void | Promise<void>) {
  const before = problems.length;
  try {
    await run();
  } catch (e) {
    const { stdout, stderr } = e as { stdout?: unknown; stderr?: unknown };
    problems.push([e instanceof Error ? e.message : String(e), stdout, stderr].filter(Boolean).join('\n'));
  }
  console.log(`${problems.length === before ? '✓' : '✗'} ${name}`);
  for (const problem of problems.slice(before)) console.error(problem);
}
const check = (ok: boolean, problem: string) => void (ok || problems.push(problem));

const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf(name);
  if (at === -1) return undefined;
  const value = args[at + 1];
  if (!value) throw new Error(`${name} needs a file name`);
  args.splice(at, 2);
  return value;
};
const work = mkdtempSync(join(tmpdir(), 'csp-explained-cli-'));
// Yarn runs this script in packages/cli: paths are relative to the repository's root, where the commands are run.
const fromCaller = (path: string) => resolve(ROOT, path);
const out = option('--out');
const coreOption = option('--core');
let tarball = out ? fromCaller(out) : join(work, 'cli.tgz');
if (args[0]) {
  tarball = fromCaller(args[0]);
} else {
  execFileSync('yarn', ['build'], { cwd: CLI, stdio: 'inherit' });
  execFileSync('yarn', ['pack', '--out', tarball], { cwd: CLI, stdio: 'pipe' });
}
const fromNpm = coreOption === 'npm';
const core = fromNpm ? undefined : coreOption ? fromCaller(coreOption) : join(work, 'core.tgz');
if (!coreOption) {
  execFileSync('yarn', ['build'], { cwd: CORE, stdio: 'pipe' });
  execFileSync('yarn', ['pack', '--out', core!], { cwd: CORE, stdio: 'pipe' });
}

const project = join(work, 'project');
mkdirSync(project);
writeFileSync(join(project, 'package.json'), '{ "name": "check", "private": true, "type": "module" }\n');
// Both files at once: npm takes the core from its file rather than from the registry. With `--core npm`, from npm.
const files = core ? [core, tarball] : [tarball];
execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...(fromNpm ? [] : ['--prefer-offline']), ...files], { cwd: project, stdio: 'pipe' });

const installed = join(project, 'node_modules', NAME);
const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')) as { bin: Record<string, string>; dependencies?: Record<string, string> };
const contents = readdirSync(installed, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).slice(installed.length + 1))
  .sort();

/** Runs the installed command: its output and exit code, whatever the code. */
function run(...cliArgs: string[]): { stdout: string; stderr: string; status: number } {
  return runWith(undefined, ...cliArgs);
}
function runWith(input: string | undefined, ...cliArgs: string[]): { stdout: string; stderr: string; status: number } {
  try {
    const stdout = execFileSync(join(project, 'node_modules', '.bin', 'csp-explained'), cliArgs, {
      cwd: project,
      encoding: 'utf8',
      input: input ?? '',
      stdio: 'pipe',
      env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: '', NO_COLOR: '1' },
    });
    return { stdout, stderr: '', status: 0 };
  } catch (e) {
    const { stdout = '', stderr = '', status = -1 } = e as { stdout?: string; stderr?: string; status?: number };
    return { stdout, stderr, status };
  }
}

await step('contents: only what is meant to be published', () => {
  check(isDeepStrictEqual(contents, ['LICENSE', 'NOTICE.md', 'README.md', 'dist/cli.js', 'package.json']), `unexpected files: ${contents.join(', ')}`);
  check(isDeepStrictEqual(manifest.bin, { 'csp-explained': 'dist/cli.js' }) || isDeepStrictEqual(manifest.bin, { 'csp-explained': './dist/cli.js' }), 'the command is missing');
  check(isDeepStrictEqual(Object.keys(manifest.dependencies ?? {}), ['@csp-explained/core']), 'the core should be the only dependency');
  check(!JSON.stringify(manifest).includes('workspace:'), 'package.json has a workspace: dependency');
  // The repository's 0.0.0 would make ^0.0.0, which no published core satisfies: the publish workflow sets the range.
  if (fromNpm) check(!/^\^?0\.0\.0$/.test(manifest.dependencies?.['@csp-explained/core'] ?? ''), `the core's range is ${manifest.dependencies?.['@csp-explained/core']}`);
  const tops = readdirSync(join(project, 'node_modules')).filter((f) => !f.startsWith('.'));
  check(!tops.some((f) => ['esbuild', 'tsx', 'typescript', 'zod', 'yaml'].includes(f)), `installed with it: ${tops.join(', ')}`);
});

await step(`Node ${process.version}: the command runs`, () => {
  const version = run('--version');
  check(version.status === 0 && /^csp-explained \d+\.\d+\.\d+\n.*CC BY 4\.0/.test(version.stdout), `--version: ${JSON.stringify(version)}`);
  const help = run('--help');
  check(help.status === 0 && help.stdout.includes('Usage: csp-explained'), `--help: ${JSON.stringify(help)}`);
  const french = run('--help', '--lang', 'fr');
  check(french.status === 0 && french.stdout.includes('Utilisation'), `--help --lang fr: ${JSON.stringify(french)}`);
  const unknown = run('nothing-like-this');
  check(unknown.status === 2 && unknown.stderr.includes('nothing-like-this'), `an unknown command: ${JSON.stringify(unknown)}`);
});

await step("check: with the core's packaged catalogue, in each language, from text, a file and a pipe", () => {
  const policy = "default-src 'self'; script-src 'self' 'nonce-abcdefgh12345678' 'strict-dynamic'; object-src 'none'; base-uri 'none'";
  const blocked = run('check', policy, '--tool', 'hotjar');
  check(blocked.status === 1 && blocked.stdout.includes('Hotjar: blocked by this policy'), `a blocked tool: ${JSON.stringify(blocked)}`);
  const french = run('check', policy, '--tool', 'hotjar', '--lang', 'fr');
  check(french.status === 1 && french.stdout.includes('Hotjar : bloqué par cette politique'), `in French: ${JSON.stringify(french)}`);
  writeFileSync(join(project, 'headers.txt'), `HTTP/2 200\ncontent-security-policy: ${policy}\n`);
  const file = run('check', '--file', 'headers.txt');
  check(file.status === 0 && file.stdout.includes('Passed'), `from a file: ${JSON.stringify(file)}`);
  const piped = runWith(`content-security-policy: ${policy}; script-src 'unsafe-inline'`, 'check');
  check(piped.status === 0 && piped.stdout.includes('Passed'), `piped in: ${JSON.stringify(piped)}`);
  const json = run('check', policy, '--tool', 'hotjar', '--format', 'json');
  check(json.status === 1 && (JSON.parse(json.stdout) as { tools: { verdict: string }[] }).tools[0]?.verdict === 'blocked', `as JSON: ${JSON.stringify(json)}`);
  const sarif = run('check', '--file', 'headers.txt', '--tool', 'hotjar', '--format', 'sarif');
  check(sarif.status === 1 && (JSON.parse(sarif.stdout) as { version: string }).version === '2.1.0', `as SARIF: ${JSON.stringify(sarif)}`);
  const unknown = run('check', policy, '--tool', 'hotjr');
  check(unknown.status === 2 && unknown.stderr.includes('hotjar (Hotjar)'), `an unknown tool: ${JSON.stringify(unknown)}`);
});

await step('tools: the catalogue, listed and in full', () => {
  const list = run('tools');
  check(list.status === 0 && /^  hotjar +Hotjar$/m.test(list.stdout) && list.stdout.includes('CC BY 4.0'), `the list: ${JSON.stringify(list)}`);
  const one = run('tools', 'google-ads', '--lang', 'fr');
  check(one.status === 0 && one.stdout.includes('country-domain=…'), `one tool: ${JSON.stringify(one)}`);
});

rmSync(work, { recursive: true, force: true });
if (problems.length > 0) process.exit(1);
console.log(`✓ the CLI is ready${out ? `: ${tarball}` : ''}`);
