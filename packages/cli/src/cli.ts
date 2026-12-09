import { processIo } from './io.ts';
import { main, VERSION } from './main.ts';

process.exitCode = await main(process.argv.slice(2), processIo(VERSION));
