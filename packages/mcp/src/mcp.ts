import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { packagedContent } from './content.ts';
import { pageReader } from './page.ts';
import { createServer } from './server.ts';

/** Its package.json is one folder up, from `src/` as from `dist/`. */
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

const HELP = `Usage: csp-explained-mcp

An MCP server, for AI assistants: it checks, explains and builds Content-Security-Policies, on this machine.
It speaks the Model Context Protocol on its standard input and output: an assistant starts it, you don't.

Options:
  --allow-private  Let it read pages on private networks too (10.x, 192.168.x…). Without it, only public pages and
                   localhost: an assistant could be tricked into asking for others
  -h, --help       Show this help
  -v, --version    Show the version

How to add it to an assistant: https://csp-explained.com/mcp
`;

function options() {
  try {
    return parseArgs({ options: { 'allow-private': { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } }, strict: true }).values;
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\nSee csp-explained-mcp --help.\n`);
    process.exit(2);
  }
}

const asked = options();
if (asked.help) process.stdout.write(HELP);
else if (asked.version) process.stdout.write(`csp-explained-mcp ${version}\n`);
else {
  // Started by hand: it would wait in silence.
  if (process.stdin.isTTY) process.stderr.write('Waiting for an MCP client on standard input. See csp-explained-mcp --help.\n');
  const readPage = pageReader({ version, allowPrivate: asked['allow-private'] });
  // From here on, stdout is the protocol's: anything else goes to stderr.
  serveStdio(() => createServer({ version, content: packagedContent, readPage }), { onerror: (e) => void process.stderr.write(`csp-explained-mcp: ${e.message}\n`) });
}
