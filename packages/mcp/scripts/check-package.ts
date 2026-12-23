import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { TOOL_NAMES, type ToolName } from '../src/reference.ts';

/**
 * Checks the MCP server as an assistant starts it: the packed file, in an empty project outside the repository, run
 * through the command npm installs, by a real client.
 *
 *   yarn mcp:check                          builds and packs the server and the core first
 *   yarn mcp:check <mcp.tgz>                checks this file
 *   yarn mcp:check --out <file>             builds, packs the server to this file, and checks it
 *   yarn mcp:check … --core <core.tgz>      with this core instead of one packed now (CI: the one its core job checked)
 *   yarn mcp:check … --core npm             with the core from npm, as its dependency names it (before publishing)
 */
const MCP = join(import.meta.dirname, '..');
const CORE = join(MCP, '..', 'core');
const ROOT = join(MCP, '..', '..');
const NAME = '@csp-explained/mcp';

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
const work = mkdtempSync(join(tmpdir(), 'csp-explained-mcp-'));
// Yarn runs this script in packages/mcp: paths are relative to the repository's root, where the commands are run.
const fromCaller = (path: string) => resolve(ROOT, path);
const out = option('--out');
const coreOption = option('--core');
let tarball = out ? fromCaller(out) : join(work, 'mcp.tgz');
if (args[0]) {
  tarball = fromCaller(args[0]);
} else {
  execFileSync('yarn', ['build'], { cwd: MCP, stdio: 'inherit' });
  execFileSync('yarn', ['pack', '--out', tarball], { cwd: MCP, stdio: 'pipe' });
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
execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...(fromNpm ? [] : ['--prefer-offline']), ...(core ? [core, tarball] : [tarball])], { cwd: project, stdio: 'pipe' });

const installed = join(project, 'node_modules', NAME);
const command = join(project, 'node_modules', '.bin', 'csp-explained-mcp');
const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')) as { version: string; mcpName?: string; bin: Record<string, string>; dependencies?: Record<string, string> };

await step('contents: only what is meant to be published', () => {
  const contents = readdirSync(installed, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(installed.length + 1))
    .sort();
  check(isDeepStrictEqual(contents, ['LICENSE', 'NOTICE.md', 'README.md', 'dist/mcp.js', 'package.json']), `unexpected files: ${contents.join(', ')}`);
  check(isDeepStrictEqual(Object.keys(manifest.bin), ['csp-explained-mcp']), 'the command is missing');
  check(isDeepStrictEqual(Object.keys(manifest.dependencies ?? {}).sort(), ['@csp-explained/core', '@modelcontextprotocol/server', 'zod']), `dependencies: ${JSON.stringify(manifest.dependencies)}`);
  check(manifest.mcpName === 'com.csp-explained/mcp', 'mcpName, which the MCP Registry checks, is missing');
  check(!JSON.stringify(manifest).includes('workspace:'), 'package.json has a workspace: dependency');
  // No published core is 0.0.0, the repository's: the publish workflow sets the core of the server's own version.
  if (fromNpm) check(!/^\^?0\.0\.0$/.test(manifest.dependencies?.['@csp-explained/core'] ?? ''), `the core's range is ${manifest.dependencies?.['@csp-explained/core']}`);
});

await step(`Node ${process.version}: --version, --help, and an option it doesn't have`, () => {
  const run = (...given: string[]) => spawnSync(command, given, { encoding: 'utf8', input: '' });
  const version = run('--version');
  check(version.status === 0 && version.stdout === `csp-explained-mcp ${manifest.version}\n`, `--version: ${JSON.stringify(version)}`);
  const help = run('--help');
  check(help.status === 0 && help.stdout.includes('https://csp-explained.com/mcp'), `--help: ${JSON.stringify(help)}`);
  const unknown = run('--nothing-like-this');
  check(unknown.status === 2 && unknown.stdout === '' && unknown.stderr.includes('--nothing-like-this'), `an unknown option: ${JSON.stringify(unknown)}`);
});

// Not in this process's way: every call below is asynchronous.
const site = createServer((_, response) => void response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "img-src 'self'" }).end());
await new Promise<void>((done) => site.listen(0, 'localhost', done));
const { port } = site.address() as AddressInfo;

/** One call of each tool, and what its result must hold. */
const CALLS: Record<ToolName, [args: Record<string, unknown>, expected: string][]> = {
  search_catalogue: [
    [{ query: 'hotjar' }, 'https://static.hotjar.com'],
    [{ query: 'hotjar', language: 'fr' }, 'https://csp-explained.com/fr/vendors/hotjar'],
  ],
  check_policy: [
    [{ policy: "default-src 'self'", tools: [{ id: 'hotjar' }] }, 'blocked by this policy'],
    [{ policy: "default-src 'self'", tools: [{ id: 'hotjar' }], language: 'fr' }, 'bloqué par cette politique'],
  ],
  explain_policy: [[{ policy: "default-src 'self'", tools: [{ id: 'hotjar' }], deploy: 'nginx' }, 'add_header Content-Security-Policy']],
  compare_policies: [[{ before: "script-src 'self'", after: "script-src 'self' 'unsafe-inline'" }, 'new_findings']],
  explain_violations: [
    [{ text: `Refused to load the script 'https://static.hotjar.com/c/hotjar-1.js' because it violates the following Content Security Policy directive: "script-src 'self'".` }, 'Hotjar'],
  ],
  build_policy: [[{ tools: [{ id: 'hotjar' }] }, 'https://script.hotjar.com']],
  // A page of this machine: the check needs no network.
  read_page_policy: [[{ url: `http://localhost:${port}/` }, "img-src 'self'"]],
};

for (const [era, options] of [
  ['2025', undefined],
  ['2026', { versionNegotiation: { mode: { pin: '2026-07-28' } } }],
] as const) {
  await step(`a client on the ${era} protocol: lists the tools, and calls each one`, async () => {
    const client = new Client({ name: 'check', version: '0.0.0' }, options);
    // Whatever isn't the protocol on stdout is an error here.
    const errors: string[] = [];
    client.onerror = (e) => void errors.push(e.message);
    await client.connect(new StdioClientTransport({ command, cwd: project, stderr: 'pipe' }));
    try {
      const { tools } = await client.listTools();
      check(isDeepStrictEqual(tools.map((t) => t.name), TOOL_NAMES), `tools: ${tools.map((t) => t.name).join(', ')}`);
      for (const [name, calls] of Object.entries(CALLS)) {
        for (const [given, expected] of calls) {
          const result = await client.callTool({ name, arguments: given });
          check(!result.isError && JSON.stringify(result).includes(expected), `${name} ${JSON.stringify(given)}: ${JSON.stringify(result).slice(0, 2000)}`);
        }
      }
      const wrong = await client.callTool({ name: 'check_policy', arguments: { policy: "script-src 'self'", tools: [{ id: 'hotjr' }] } });
      check(wrong.isError === true && JSON.stringify(wrong).includes('hotjar (Hotjar)'), `an unknown tool: ${JSON.stringify(wrong)}`);
    } finally {
      await client.close();
    }
    check(errors.length === 0, `errors: ${errors.join('\n')}`);
  });
}

site.close();

await step('stdout holds only protocol messages, and it stops with its input', () => {
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'check', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  ];
  const run = spawnSync(command, [], { encoding: 'utf8', input: messages.map((m) => `${JSON.stringify(m)}\n`).join(''), timeout: 20_000 });
  check(run.status === 0, `it ended with ${run.status ?? run.signal}: ${run.stderr}`);
  const lines = run.stdout.split('\n').filter(Boolean);
  check(lines.length > 0 && lines.every((l) => (JSON.parse(l) as { jsonrpc?: string }).jsonrpc === '2.0'), `stdout: ${run.stdout.slice(0, 500)}`);
});

rmSync(work, { recursive: true, force: true });
if (problems.length > 0) process.exit(1);
console.log(`✓ the MCP server is ready${out ? `: ${tarball}` : ''}`);
