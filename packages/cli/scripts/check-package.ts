import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { translator } from '@csp-explained/core/i18n';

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

interface Run {
  stdout: string;
  stderr: string;
  status: number;
}
interface RunOptions {
  /** What is piped in: empty by default, as CI runners give. */
  input?: string;
  /** Replaces the English, colourless defaults. */
  env?: Record<string, string>;
  cwd?: string;
}

/**
 * What the command itself wrote to stderr, without Node's own warnings: early Node 22 releases (22.0.0 on CI) warn
 * that JSON modules, which the core imports, are experimental, whatever the command does.
 */
const ours = (stderr: string) => stderr.replace(/^\(node:\d+\) ExperimentalWarning: .*\n(?:\(Use `node --trace-warnings .*\n)?/gm, '');

/** Runs the installed command: its output and exit code, whatever the code. */
function run(...cliArgs: string[]): Run {
  return runWith({}, ...cliArgs);
}
function runWith({ input = '', env = { LANG: 'en_US.UTF-8', NO_COLOR: '1' }, cwd = project }: RunOptions, ...cliArgs: string[]): Run {
  // Nothing from this shell's language or colour settings: only what the test gives.
  const { LANG, LC_ALL, LC_MESSAGES, NO_COLOR, FORCE_COLOR, ...rest } = process.env;
  // Both outputs whatever the code: `build` writes its notes on stderr when it passes.
  const { stdout, stderr, status } = spawnSync(join(project, 'node_modules', '.bin', 'csp-explained'), cliArgs, { cwd, encoding: 'utf8', input, stdio: 'pipe', env: { ...rest, ...env } });
  return { stdout, stderr: ours(stderr), status: status ?? -1 };
}

await step('contents: only what is meant to be published', () => {
  check(isDeepStrictEqual(contents, ['LICENSE', 'NOTICE.md', 'README.md', 'dist/cli.js', 'package.json']), `unexpected files: ${contents.join(', ')}`);
  check(isDeepStrictEqual(manifest.bin, { 'csp-explained': 'dist/cli.js' }) || isDeepStrictEqual(manifest.bin, { 'csp-explained': './dist/cli.js' }), 'the command is missing');
  check(isDeepStrictEqual(Object.keys(manifest.dependencies ?? {}), ['@csp-explained/core']), 'the core should be the only dependency');
  check(!JSON.stringify(manifest).includes('workspace:'), 'package.json has a workspace: dependency');
  // No published core is 0.0.0, the repository's: the publish workflow sets the core of the CLI's own version.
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
  const piped = runWith({ input: `content-security-policy: ${policy}; script-src 'unsafe-inline'` }, 'check');
  check(piped.status === 0 && piped.stdout.includes('Passed'), `piped in: ${JSON.stringify(piped)}`);
  const json = run('check', policy, '--tool', 'hotjar', '--format', 'json');
  check(json.status === 1 && (JSON.parse(json.stdout) as { tools: { verdict: string }[] }).tools[0]?.verdict === 'blocked', `as JSON: ${JSON.stringify(json)}`);
  const sarif = run('check', '--file', 'headers.txt', '--tool', 'hotjar', '--format', 'sarif');
  check(sarif.status === 1 && (JSON.parse(sarif.stdout) as { version: string }).version === '2.1.0', `as SARIF: ${JSON.stringify(sarif)}`);
  const unknown = run('check', policy, '--tool', 'hotjr');
  check(unknown.status === 2 && unknown.stderr.includes('hotjar (Hotjar)'), `an unknown tool: ${JSON.stringify(unknown)}`);
});

await step('the terminal: its language, no colours when piped, errors apart from results', () => {
  const messages = (locale: string) => (JSON.parse(readFileSync(join(CLI, 'src/i18n', `${locale}.json`), 'utf8')) as { cli: { result: { failed: string } } }).cli;
  const failed = (locale: string) => messages(locale).result.failed.split('{')[0]!;
  const policy = "default-src 'self'; script-src 'self' 'unsafe-inline'";
  const french = runWith({ env: { LANG: 'fr_FR.UTF-8' } }, 'check', policy);
  check(french.status === 1 && french.stdout.includes(failed('fr')), `LANG=fr_FR: ${JSON.stringify(french)}`);
  const over = runWith({ env: { LANG: 'fr_FR.UTF-8', LC_ALL: 'en_GB.UTF-8' } }, 'check', policy);
  check(over.stdout.includes(failed('en')), `LC_ALL over LANG: ${JSON.stringify(over)}`);
  // Not a terminal: no colours, even without NO_COLOR.
  const piped = runWith({ env: { LANG: 'en_US.UTF-8' } }, 'check', policy, '--tool', 'hotjar');
  check(piped.status === 1 && piped.stdout.length > 0 && !piped.stdout.includes('\x1b['), `colours in a pipe: ${JSON.stringify(piped)}`);
  check(piped.stderr === '', `a failed check writes to stderr: ${JSON.stringify(piped)}`);
  const nothing = run('check');
  check(nothing.status === 2 && nothing.stdout === '' && nothing.stderr.length > 0, `no policy, empty input: ${JSON.stringify(nothing)}`);
  const missing = run('check', '--file', 'nowhere.txt');
  check(missing.status === 2 && missing.stdout === '' && missing.stderr.includes('nowhere.txt'), `a missing file: ${JSON.stringify(missing)}`);
  // A long output reaches the end when piped (the exit code doesn't cut it short).
  const all = run('tools', '--lang', 'fr');
  check(all.status === 0 && all.stdout.trimEnd().endsWith(translator('fr')('report.credit')), `the whole list: ${all.stdout.slice(-200)}`);
});

await step('a CI job: its config file, the policy in the repository, SARIF for code scanning', () => {
  const repo = join(work, 'repo');
  mkdirSync(join(repo, 'deploy'), { recursive: true });
  writeFileSync(join(repo, 'deploy', 'headers.txt'), "Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'\n");
  writeFileSync(join(repo, 'csp-explained.json'), JSON.stringify({ file: 'deploy/headers.txt', tools: ['hotjar'], format: 'sarif' }));
  const ci = runWith({ cwd: repo }, 'check');
  check(ci.status === 1, `exit code: ${JSON.stringify(ci)}`);
  try {
    const sarif = JSON.parse(ci.stdout) as { runs: { tool: { driver: { rules: { id: string }[] } }; results: { ruleId: string; locations?: { physicalLocation: { artifactLocation: { uri: string } } }[] }[] }[] };
    const [r] = sarif.runs;
    const rules = new Set(r!.tool.driver.rules.map((rule) => rule.id));
    check(r!.results.length >= 2, `results: ${ci.stdout}`);
    check(r!.results.every((x) => rules.has(x.ruleId)), 'a result names a rule that isn\'t listed');
    const uris = new Set(r!.results.flatMap((x) => x.locations ?? []).map((l) => l.physicalLocation.artifactLocation.uri));
    check(isDeepStrictEqual([...uris], ['deploy/headers.txt']), `locations: ${[...uris].join(', ')}`);
  } catch (e) {
    check(false, `not SARIF: ${e instanceof Error ? e.message : e}\n${ci.stdout}`);
  }
});

await step("a server's configuration: each part of the site checked on its own", () => {
  const dir = join(work, 'nginx');
  mkdirSync(dir);
  writeFileSync(
    join(dir, 'shop.conf'),
    `server {\n  add_header Content-Security-Policy "default-src 'self'" always;\n  location /static/ { add_header Cache-Control "max-age=60"; }\n  location /admin/ { add_header Content-Security-Policy "script-src 'self' 'unsafe-inline'" always; }\n}\n`,
  );
  const json = runWith({ cwd: dir }, 'check', '--file', 'shop.conf', '--format', 'json');
  check(json.status === 1, `exit code: ${JSON.stringify(json)}`);
  try {
    const { config, places } = JSON.parse(json.stdout) as { config: { format: string; notes: { code: string }[] }; places: { line: number; passed: boolean }[] };
    check(config.format === 'nginx' && config.notes.some((n) => n.code === 'not-inherited'), `config: ${JSON.stringify(config)}`);
    check(isDeepStrictEqual(places.map((p) => [p.line, p.passed]), [[1, true], [3, true], [4, false]]), `places: ${JSON.stringify(places)}`);
  } catch (e) {
    check(false, `not JSON: ${e instanceof Error ? e.message : e}\n${json.stdout}`);
  }
});

await step('tools: the catalogue, listed and in full', () => {
  const list = run('tools');
  check(list.status === 0 && /^  hotjar +Hotjar$/m.test(list.stdout) && list.stdout.includes('CC BY 4.0'), `the list: ${JSON.stringify(list)}`);
  const one = run('tools', 'google-ads', '--lang', 'fr');
  check(one.status === 0 && one.stdout.includes('country-domain=…'), `one tool: ${JSON.stringify(one)}`);
});

await step("explain: the site's three reports, as they are", () => {
  const policy = "default-src 'self'; script-src 'self'";
  const developer = run('explain', policy, '--tool', 'hotjar', '--deploy', 'netlify');
  check(developer.status === 0 && developer.stdout.startsWith('## ') && developer.stdout.includes('```diff') && developer.stdout.includes('  Content-Security-Policy: '), `developer: ${JSON.stringify(developer)}`);
  const message = run('explain', policy, '-t', 'hotjar', '--audience', 'simple', '--message', 'ticket', '--lang', 'fr');
  check(message.status === 0 && message.stdout.includes('Hotjar') && message.stdout.includes('https://csp-explained.com/fr/'), `the message to IT: ${JSON.stringify(message)}`);
  const security = run('explain', policy, '--audience', 'security');
  check(security.status === 0 && security.stdout.includes('CSP Evaluator'), `security: ${JSON.stringify(security)}`);
  const none = run('explain', policy);
  check(none.status === 2 && none.stdout === '' && none.stderr.includes('--tool'), `no tool: ${JSON.stringify(none)}`);
});

await step('compare: what changes from one policy to the other, and what fails', () => {
  const before = "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'";
  const after = "default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'";
  writeFileSync(join(project, 'before.txt'), `Content-Security-Policy: ${before}\n`);
  const worse = runWith({ input: after }, 'compare', 'before.txt', '-');
  check(worse.status === 1 && worse.stdout.includes("'unsafe-inline'") && worse.stdout.includes('Failed'), `a riskier change: ${JSON.stringify(worse)}`);
  const json = run('compare', after, before, '--format', 'json', '--lang', 'fr');
  try {
    const data = JSON.parse(json.stdout) as { version: number; passed: boolean; findings: { fixed: { id: string }[] } };
    check(json.status === 0 && data.version === 1 && data.passed && data.findings.fixed.some((f) => f.id === 'script-unsafe-inline'), `a safer change: ${json.stdout.slice(0, 300)}`);
  } catch (e) {
    check(false, `not JSON: ${e instanceof Error ? e.message : e}\n${json.stdout}${json.stderr}`);
  }
  // Two nginx files: the same part of the site in each.
  const nginx = (admin: string) => `server {\n  add_header Content-Security-Policy "${before}" always;\n  location /admin/ {\n    add_header Content-Security-Policy "${admin}" always;\n  }\n}\n`;
  writeFileSync(join(project, 'old.conf'), nginx(before));
  writeFileSync(join(project, 'new.conf'), nginx(after));
  const parts = run('compare', 'old.conf', 'new.conf', '--format', 'json');
  try {
    const data = JSON.parse(parts.stdout) as { parts: { where: string; findings: { introduced: unknown[] } }[] };
    check(parts.status === 1 && data.parts.map((p) => p.findings.introduced.length > 0).join() === 'false,true', `two configurations: ${parts.stdout.slice(0, 300)}`);
  } catch (e) {
    check(false, `not JSON: ${e instanceof Error ? e.message : e}\n${parts.stdout}${parts.stderr}`);
  }
});

await step('build: the policy alone on stdout, hashes from a built site\'s folder, and what fails', () => {
  // A built site's folder, read with Node's own listing.
  mkdirSync(join(project, 'dist', 'shop'), { recursive: true });
  writeFileSync(join(project, 'dist', 'index.html'), `<!doctype html><title>Shop</title><script>alert('Hello, world.');</script>`);
  writeFileSync(join(project, 'dist', 'shop', 'cart.html'), `<!doctype html><title>Cart</title><button onclick="alert('Hello, world.');">Hi</button>`);
  const built = run('build', '-t', 'stripe', '--html', 'dist');
  // The hash of the specification's example, as Node's Web Crypto computes it in the packed core.
  check(
    built.status === 0 && built.stdout.startsWith("default-src 'self';") && built.stdout.includes("'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='") && built.stdout.includes("script-src-attr 'unsafe-hashes' 'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='") && built.stderr.includes('Stripe.js') && built.stderr.includes('2 pages'),
    `from a strict start: ${JSON.stringify(built)}`,
  );
  const handlers = run('build', '--start', 'nonce', '--need', 'inline-handlers', '--format', 'json');
  try {
    const data = JSON.parse(handlers.stdout) as { version: number; passed: boolean; requirements: { outcome: { kind: string } }[] };
    check(handlers.status === 1 && data.version === 1 && !data.passed && data.requirements.some((r) => r.outcome.kind === 'blocked'), `handlers under a nonce: ${handlers.stdout.slice(0, 300)}`);
  } catch (e) {
    check(false, `not JSON: ${e instanceof Error ? e.message : e}\n${handlers.stdout}${handlers.stderr}`);
  }
});

await step('--url: a page\'s headers and <meta> tags, read with Node\'s fetch', async () => {
  // A server of its own process: the command runs synchronously, and would keep one in this process from answering.
  const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'">`;
  const server = spawn(process.execPath, ['--input-type=module', '-e', `
    import { createServer } from 'node:http';
    const html = (head) => '<!doctype html><html><head>' + head + '</head><body><p>Shop</p></body></html>';
    const server = createServer((req, res) => {
      if (!/^csp-explained\\/[\\d.]+ /.test(req.headers['user-agent'] ?? '')) res.writeHead(400).end();
      else if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "frame-ancestors 'none'" }).end(html(${JSON.stringify(meta)}));
      else if (req.url === '/old') res.writeHead(301, { location: '/' }).end();
      else res.writeHead(200, { 'content-type': 'text/html' }).end(html(''));
    });
    server.listen(0, '127.0.0.1', () => console.log(server.address().port));
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const [chunk] = (await once(server.stdout, 'data')) as [Buffer];
    const base = `http://127.0.0.1:${chunk.toString().trim()}`;
    const read = run('check', '--url', `${base}/old`, '--tool', 'hotjar', '--format', 'json');
    try {
      const data = JSON.parse(read.stdout) as { origin: string; page: { final: string }; tools: { verdict: string }[] };
      check(read.status === 1 && data.page.final === `${base}/` && data.origin === base && data.tools[0]?.verdict === 'blocked' && read.stderr.includes('redirects to'), `a page: ${JSON.stringify(read)}`);
    } catch (e) {
      check(false, `not JSON: ${e instanceof Error ? e.message : e}\n${read.stdout}${read.stderr}`);
    }
    const explained = run('explain', '--url', `${base}/`, '-t', 'hotjar', '--deploy', 'meta');
    check(explained.status === 0 && explained.stdout.includes('<meta http-equiv="Content-Security-Policy"'), `explain: ${JSON.stringify(explained)}`);
    const none = run('check', '--url', `${base}/plain`);
    check(none.status === 2 && none.stderr.includes('find-my-csp'), `no policy: ${JSON.stringify(none)}`);
  } finally {
    server.kill();
  }
});

await step("violations: the console's messages, with the tool behind each and the lines to copy", () => {
  const hotjar = `Refused to load the script 'https://static.hotjar.com/c/hotjar-1.js' because it violates the following Content Security Policy directive: "script-src 'self'".`;
  const extension = `Loading the script 'chrome-extension://abcdefghijklmnop/content.js' violates the following Content Security Policy directive: "script-src 'self'". The action has been blocked.`;
  const piped = runWith({ input: `${extension}\n${hotjar}\n` }, 'violations');
  check(piped.status === 1 && piped.stdout.includes('(https://csp-explained.com/vendors/hotjar)') && piped.stdout.includes("script-src 'self' https://static.hotjar.com"), `piped in: ${JSON.stringify(piped)}`);
  const french = run('violations', hotjar, '--lang', 'fr', '--format', 'markdown');
  check(french.status === 1 && french.stdout.includes('[Hotjar](https://csp-explained.com/fr/vendors/hotjar)'), `in French Markdown: ${JSON.stringify(french)}`);
  const elsewhere = run('violations', extension, '--format', 'json');
  check(elsewhere.status === 0 && (JSON.parse(elsewhere.stdout) as { items: { case: string }[] }).items[0]?.case === 'extension', `an extension only: ${JSON.stringify(elsewhere)}`);
  const policy = run('violations', "default-src 'self'");
  check(policy.status === 2 && policy.stdout === '' && policy.stderr.includes('csp-explained check'), `a policy instead: ${JSON.stringify(policy)}`);
});

await step('violations: reports as browsers send them, read together', () => {
  // The core's samples from real browsers: each one fails, with problems ranked and the lines for each policy.
  const samples = join(CORE, 'src/csp/violation-reports');
  for (const file of readdirSync(samples)) {
    const read = run('violations', '--file', join(samples, file), '--format', 'json');
    try {
      const data = JSON.parse(read.stdout) as { input: string; passed: boolean; problems: unknown[]; lines: unknown[] };
      check(read.status === 1 && data.input === 'reports' && data.problems.length > 0 && data.lines.length > 0, `${file}: ${read.stdout.slice(0, 300)}`);
    } catch (e) {
      check(false, `${file}: not JSON: ${e instanceof Error ? e.message : e}\n${read.stdout}${read.stderr}`);
    }
  }
  const since = run('violations', '--file', join(samples, readdirSync(samples)[0]!), '--since', '2999-01-01');
  check(since.status === 0 && since.stdout.includes('Passed'), `none since a day: ${JSON.stringify(since)}`);
});

rmSync(work, { recursive: true, force: true });
if (problems.length > 0) process.exit(1);
console.log(`✓ the CLI is ready${out ? `: ${tarball}` : ''}`);
