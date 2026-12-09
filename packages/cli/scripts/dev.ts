import { processIo } from '../src/io.ts';
import { main, VERSION } from '../src/main.ts';
import { yamlContent } from './content.ts';

/** `yarn cli …`: the CLI from its sources, with the catalogue read from the YAML files. */
process.exitCode = await main(process.argv.slice(2), processIo(VERSION), yamlContent);
