import { processIo } from '../src/io.ts';
import { main } from '../src/main.ts';
import { yamlContent } from './content.ts';

/** `yarn cli …`: the CLI from its sources, with the catalogue read from the YAML files. */
process.exitCode = await main(process.argv.slice(2), processIo(), yamlContent);
