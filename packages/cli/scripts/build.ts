import { chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

/**
 * Builds what npm gets: one file, `dist/cli.js`, with the CLI's code and its messages. The core stays a dependency
 * (`packages: 'external'`), so a new core version reaches the CLI without a new CLI.
 */
const CLI = join(import.meta.dirname, '..');
const DIST = join(CLI, 'dist');

rmSync(DIST, { recursive: true, force: true });
await build({
  entryPoints: [join(CLI, 'src/cli.ts')],
  outfile: join(DIST, 'cli.js'),
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'warning',
});
chmodSync(join(DIST, 'cli.js'), 0o755);
