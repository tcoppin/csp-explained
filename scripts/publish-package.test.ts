import { describe, expect, it } from 'vitest';
import { canTrustPublish, checkManifest, integrityOf, publishedIntegrity, toPublish } from './publish-package';

const answer = (status: number, body: unknown = {}) => {
  const urls: string[] = [];
  const get = (async (url: string) => (urls.push(url), new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;
  return { get, urls };
};
const file = integrityOf(new TextEncoder().encode('the tested file'));

describe('publishing a package', () => {
  it('publishes a version that is missing from npm', async () => {
    const { get, urls } = answer(404);
    expect(toPublish(file, await publishedIntegrity('@csp-explained/core', '0.1.0', get))).toBe(true);
    expect(urls).toEqual(['https://registry.npmjs.org/@csp-explained%2fcore/0.1.0']);
    await publishedIntegrity('@csp-explained/cli', '0.1.0', get);
    expect(urls[1]).toBe('https://registry.npmjs.org/@csp-explained%2fcli/0.1.0');
  });

  it('publishes nothing when the same file is there already', async () => {
    expect(toPublish(file, await publishedIntegrity('@csp-explained/core', '0.1.0', answer(200, { dist: { integrity: file } }).get))).toBe(false);
  });

  it('fails when another file is there under this version', async () => {
    const other = integrityOf(new TextEncoder().encode('another file'));
    const published = await publishedIntegrity('@csp-explained/core', '0.1.0', answer(200, { dist: { integrity: other } }).get);
    expect(() => toPublish(file, published)).toThrow('another content');
  });

  it("fails rather than publish when npm's answer isn't clear", async () => {
    await expect(publishedIntegrity('@csp-explained/core', '0.1.0', answer(503).get)).rejects.toThrow('503');
    await expect(publishedIntegrity('@csp-explained/core', '0.1.0', answer(200, { dist: {} }).get)).rejects.toThrow('no checksum');
  });

  it('only publishes the expected package and version', () => {
    const name = '@csp-explained/core';
    expect(() => checkManifest({ name, version: '0.1.0' }, name, '0.1.0')).not.toThrow();
    expect(() => checkManifest({ name, version: '0.0.0' }, name, '0.1.0')).toThrow('@csp-explained/core@0.0.0');
    expect(() => checkManifest({ name: 'csp-explained', version: '0.1.0' }, name, '0.1.0')).toThrow();
    expect(() => checkManifest({ name, version: '0.1.0', private: true }, name, '0.1.0')).toThrow('private');
    expect(() => checkManifest({ name: '@csp-explained/cli', version: '0.1.0' }, name, '0.1.0')).toThrow('Expected @csp-explained/core@0.1.0');
  });

  it('needs an npm that can use trusted publishing', () => {
    expect(['11.5.1', '11.6.0', '12.0.0\n'].map(canTrustPublish)).toEqual([true, true, true]);
    expect(['10.9.9', '11.4.9', '11.5.0', ''].map(canTrustPublish)).toEqual([false, false, false, false]);
  });
});
