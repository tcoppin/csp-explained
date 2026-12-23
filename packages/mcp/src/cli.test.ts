import { describe, expect, it } from 'vitest';
import { yamlContent } from '../../cli/scripts/content.ts';
import { memoryIo } from '../../cli/src/io.ts';
import { main } from '../../cli/src/main.ts';
import { call, connect } from './testing.ts';

/** The server and the CLI present what the core decides: asked the same thing, they must say the same. */
async function cli(...args: string[]) {
  const m = memoryIo();
  await main([...args, '--format', 'json'], m.io, yamlContent);
  expect(m.stderr).toBe('');
  return m.stdout;
}

describe('the server and the CLI', () => {
  it.each(['en', 'fr'])('say the same of a policy and its tools (%s)', async (language) => {
    const policy = "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.hotjar.com";
    const said = await cli('check', policy, '--tool', 'hotjar', '--lang', language);
    const { check } = (await call(await connect(), 'check_policy', { policy, tools: [{ id: 'hotjar' }], language })).parts[0];
    expect(check.tools[0].verdict).toBe('blocked');
    expect(check.findings.length).toBeGreaterThan(0);
    const texts = [check.tools[0].text, ...check.findings.map((f: { text: string }) => f.text), ...check.change.policies.map((p: { policy: string }) => p.policy)];
    for (const text of texts) expect(said).toContain(JSON.stringify(text));
  });

  it('build the same policy', async () => {
    const built = await call(await connect(), 'build_policy', { tools: [{ id: 'hotjar' }, { id: 'stripe' }] });
    expect(await cli('build', '--tool', 'hotjar', '--tool', 'stripe')).toContain(JSON.stringify(built.policy));
  });
});
