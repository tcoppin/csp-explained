import { describe, expect, it } from 'vitest';
import { served, waitFor } from './wait-for-package';

const listing = (versions: string[]) => ({ versions: Object.fromEntries(versions.map((v) => [v, { dist: { integrity: `sha512-${v}` } }])) });

/** npm's answers, one per question; the last one repeats. */
const npm = (...answers: (number | string[])[]) => {
  const asked: { url: string; accept?: string }[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    asked.push({ url, accept: (init?.headers as Record<string, string> | undefined)?.accept });
    const answer = answers[Math.min(asked.length - 1, answers.length - 1)]!;
    return typeof answer === 'number' ? new Response('', { status: answer }) : new Response(JSON.stringify(listing(answer)), { status: 200 });
  }) as unknown as typeof fetch;
  return { get, asked };
};
const clock = () => {
  const slept: number[] = [];
  return { slept, sleep: async (ms: number) => void slept.push(ms) };
};

describe('waiting for npm to serve a version', () => {
  it('asks where npm install looks: the install document', async () => {
    const { get, asked } = npm(['0.3.0']);
    expect(await served('@csp-explained/core', '0.3.0', get)).toBe(true);
    expect(asked).toEqual([{ url: 'https://registry.npmjs.org/@csp-explained%2fcore', accept: 'application/vnd.npm.install-v1+json' }]);
  });

  it('reads a missing version or package as not served, and an error as unclear', async () => {
    expect(await served('@csp-explained/core', '0.3.0', npm(['0.2.0']).get)).toBe(false);
    expect(await served('@csp-explained/core', '0.3.0', npm(404).get)).toBe(false);
    await expect(served('@csp-explained/core', '0.3.0', npm(503).get)).rejects.toThrow('503');
  });

  it('asks again until npm serves it', async () => {
    const { get, asked } = npm(['0.2.0'], 503, ['0.2.0', '0.3.0']);
    const { slept, sleep } = clock();
    const log: string[] = [];
    await waitFor('@csp-explained/core', '0.3.0', { every: 30_000, upTo: 15 * 60_000, get, sleep, log: (l) => log.push(l) });
    expect(asked).toHaveLength(3);
    expect(slept).toEqual([30_000, 30_000]);
    expect(log).toEqual([
      '@csp-explained/core@0.3.0: not yet, asking again in 30 s',
      '@csp-explained/core@0.3.0: npm answered 503, asking again in 30 s',
    ]);
  });

  it('gives up after the time allowed, saying what to do', async () => {
    const { get, asked } = npm(['0.2.0']);
    const { slept, sleep } = clock();
    await expect(waitFor('@csp-explained/core', '0.3.0', { every: 30_000, upTo: 15 * 60_000, get, sleep })).rejects.toThrow(
      "npm doesn't serve @csp-explained/core@0.3.0 after 15 minutes (not yet). Check that it was published, then run the failed jobs again.",
    );
    expect(asked).toHaveLength(31);
    expect(slept.reduce((a, b) => a + b, 0)).toBe(15 * 60_000);
  });
});
