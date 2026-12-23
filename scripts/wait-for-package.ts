import { PACKAGES, type PackageName } from './publish-package';

/**
 * Waits until npm serves a version of a package to `npm install`, or fails with a clear message.
 *
 *   yarn tsx scripts/wait-for-package.ts <name> <version>
 *
 * Run by .github/workflows/publish-cli.yml and publish-mcp.yml before they check their package against the core from npm: the core's run has just
 * published that core, and npm reviews a new version for a few minutes before it serves it.
 */

/** Whether npm lists the version where `npm install` looks for it: the package's install document. */
export async function served(name: PackageName, version: string, get: typeof fetch = fetch): Promise<boolean> {
  const response = await get(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, {
    cache: 'no-store',
    headers: { accept: 'application/vnd.npm.install-v1+json' },
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`npm answered ${response.status}`);
  const { versions } = (await response.json()) as { versions?: Record<string, { dist?: { integrity?: string } }> };
  return Boolean(versions?.[version]?.dist?.integrity);
}

export interface Waiting {
  /** Time between two questions, in milliseconds. */
  every: number;
  /** Time after which it gives up, in milliseconds. */
  upTo: number;
  get?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

/** Asks npm until it serves the version. A failed question counts as "not yet": npm may answer the next one. */
export async function waitFor(name: PackageName, version: string, { every, upTo, get = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} }: Waiting) {
  for (let waited = 0; ; waited += every) {
    let reason = 'not yet';
    try {
      if (await served(name, version, get)) return;
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
    }
    if (waited + every > upTo) {
      throw new Error(`npm doesn't serve ${name}@${version} after ${Math.round(upTo / 60_000)} minutes (${reason}). Check that it was published, then run the failed jobs again.`);
    }
    log(`${name}@${version}: ${reason}, asking again in ${every / 1000} s`);
    await sleep(every);
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const [name, version] = process.argv.slice(2);
  if (!PACKAGES.includes(name as PackageName) || !version || !/^\d+\.\d+\.\d+$/.test(version)) {
    console.error(`Usage: wait-for-package.ts <${PACKAGES.join('|')}> <version>`);
    process.exit(2);
  }
  try {
    await waitFor(name as PackageName, version, { every: 30_000, upTo: 15 * 60_000, log: console.log });
    console.log(`✓ npm serves ${name}@${version}`);
  } catch (e) {
    console.error(`::error::${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
