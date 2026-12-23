import { chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

/**
 * Builds what npm gets: one file, `dist/mcp.js`, with the server's code. The core, the MCP SDK and zod stay dependencies
 * (`packages: 'external'`), so their fixes reach the server without a new version of it.
 */
const MCP = join(import.meta.dirname, '..');
const DIST = join(MCP, 'dist');

rmSync(DIST, { recursive: true, force: true });
await build({
  entryPoints: [join(MCP, 'src/mcp.ts')],
  outfile: join(DIST, 'mcp.js'),
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'warning',
});
chmodSync(join(DIST, 'mcp.js'), 0o755);
