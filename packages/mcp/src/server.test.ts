import { describe, expect, it } from 'vitest';
import { TOOL_NAMES } from './reference.ts';
import { safe } from './safe.ts';
import { call, connect, ERAS } from './testing.ts';

describe.each(ERAS)('the server, on the %s protocol', (era) => {
  it('lists its tools, each with what an assistant and its user need to decide', async () => {
    const client = await connect(era);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(TOOL_NAMES);
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(tool.description!.length, tool.name).toBeGreaterThan(80);
      expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: tool.name === 'read_page_policy' });
      for (const [name, property] of Object.entries(tool.inputSchema.properties ?? {})) expect((property as { description?: string }).description, `${tool.name}.${name}`).toBeTruthy();
    }
    expect(client.getInstructions()).toContain('search_catalogue');
  });

  it('answers with data, and the same as text for clients that only read text', async () => {
    const client = await connect(era);
    const result = await client.callTool({ name: 'check_policy', arguments: { policy: "script-src 'self'", tools: [{ id: 'hotjar' }] } });
    expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toEqual(result.structuredContent);
  });

  it('says what is wrong with an input as a result the assistant can read', async () => {
    const client = await connect(era);
    await expect(call(client, 'check_policy', {})).rejects.toThrow(/policy/);
    await expect(call(client, 'check_policy', { policy: "script-src 'self'", tools: [{ id: 'hotjr' }] })).rejects.toThrow(/no "hotjr" tool\. Close: hotjar \(Hotjar\)/);
  });
});

it('removes control characters and those that write backwards, and keeps line breaks', () => {
  expect(safe({ a: ['x\x1b[31mred\x07\u202e', 'a\r\nb\tc'], n: 1, u: undefined })).toEqual({ a: ['xred', 'a\nb\tc'], n: 1 });
});
