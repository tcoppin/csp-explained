import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from '../src/server.ts';
import { yamlContent } from './content.ts';

/** `yarn mcp`: the server from its sources, with the catalogue read from the YAML files. */
serveStdio(() => createServer({ version: '0.0.0', content: yamlContent }));
