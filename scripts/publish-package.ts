import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Publishes a packed package to npm: this very file, which the checks ran on. Safe to run again: when the version is
 * already there, it must be the same file, and nothing is published.
 *
 *   node scripts/publish-package.ts <name> <file.tgz> <version>
 *
 * Run by .github/workflows/publish-core.yml, publish-cli.yml and publish-mcp.yml with Node alone: the job that can publish installs
 * nothing.
 */
export const PACKAGES = ['@csp-explained/core', '@csp-explained/cli', '@csp-explained/mcp'] as const;
export type PackageName = (typeof PACKAGES)[number];

/** npm's checksum of a file, as the registry gives it (`dist.integrity`). */
export const integrityOf = (file: Uint8Array) => `sha512-${createHash('sha512').update(file).digest('base64')}`;

/** What the registry says about a version: its checksum, or undefined when it isn't published. */
export async function publishedIntegrity(name: PackageName, version: string, get: typeof fetch = fetch): Promise<string | undefined> {
  const response = await get(`https://registry.npmjs.org/${name.replace('/', '%2f')}/${version}`, { cache: 'no-store' });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`npm answered ${response.status}: can't tell whether ${version} is published`);
  const { dist } = (await response.json()) as { dist?: { integrity?: string } };
  if (!dist?.integrity) throw new Error(`npm gives no checksum for ${version}`);
  return dist.integrity;
}

/** Whether to publish the file, given what is on npm under its version. */
export function toPublish(file: string, published: string | undefined): boolean {
  if (published === undefined) return true;
  if (published === file) return false;
  throw new Error(`This version is already on npm with another content (${published}, not ${file}). Nothing was published.`);
}

export function checkManifest(manifest: { name?: string; version?: string; private?: boolean }, name: PackageName, version: string) {
  if (manifest.name !== name || manifest.version !== version || manifest.private) {
    throw new Error(`Expected ${name}@${version}, but the file is ${manifest.name}@${manifest.version}${manifest.private ? ' (private)' : ''}`);
  }
}

/** Trusted publishing needs npm 11.5.1 or later. */
export function canTrustPublish(npm: string): boolean {
  const [major = 0, minor = 0, patch = 0] = npm.trim().split('.').map((n) => parseInt(n, 10));
  return major > 11 || (major === 11 && (minor > 5 || (minor === 5 && patch >= 1)));
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const [name, path, version] = process.argv.slice(2);
  if (!PACKAGES.includes(name as PackageName) || !path || !version || !/^\d+\.\d+\.\d+$/.test(version)) {
    console.error(`Usage: publish-package.ts <${PACKAGES.join('|')}> <file.tgz> <version>`);
    process.exit(2);
  }
  const NAME = name as PackageName;
  try {
    checkManifest(JSON.parse(execFileSync('tar', ['-xzOf', path, 'package/package.json'], { encoding: 'utf8' })), NAME, version);
    if (toPublish(integrityOf(readFileSync(path)), await publishedIntegrity(NAME, version))) {
      const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' });
      if (!canTrustPublish(npm)) throw new Error(`npm ${npm.trim()} can't use trusted publishing: it needs 11.5.1 or later`);
      // `./`: npm reads a bare "a/b" as a GitHub repository.
      execFileSync('npm', ['publish', /^[./]/.test(path) ? path : `./${path}`, '--access', 'public', '--ignore-scripts'], { stdio: 'inherit' });
      console.log(`✓ published ${NAME}@${version}`);
    } else {
      console.log(`✓ ${NAME}@${version} is already on npm, and is this very file`);
    }
  } catch (e) {
    console.error(`::error::${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
