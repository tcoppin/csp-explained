import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { yamlContent } from '../scripts/content.ts';
import type { Deps } from './common.ts';
import { createServer } from './server.ts';

/** For tests: the server with the repository's catalogue, and no network unless a test gives one. */
export const testDeps = (over: Partial<Deps> = {}): Deps => ({
  version: '0.0.0',
  content: yamlContent,
  readPage: async (url) => {
    throw new Error(`no network in tests: ${url}`);
  },
  ...over,
});

export type Era = '2025' | '2026';
export const ERAS: Era[] = ['2025', '2026'];

/** A real client connected to the server in this process, on either revision of the protocol. */
export async function connect(era: Era = '2026', over: Partial<Deps> = {}) {
  const deps = testDeps(over);
  if (era === '2025') {
    const client = new Client({ name: 'test', version: '0.0.0' });
    const [near, far] = InMemoryTransport.createLinkedPair();
    const server = createServer(deps);
    await server.connect(far);
    await client.connect(near);
    return client;
  }
  const handler = createMcpHandler(() => createServer(deps));
  const client = new Client({ name: 'test', version: '0.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), { fetch: (url, init) => handler.fetch(new Request(url, init)) }));
  return client;
}

/** Calls a tool, and gives its data; an error result throws with its text. */
export async function call(client: Client, name: string, args: Record<string, unknown>): Promise<any> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text?: string }[]).map((c) => c.text ?? '').join('\n');
  if (result.isError) throw new Error(text);
  return result.structuredContent ?? text;
}
