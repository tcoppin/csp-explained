import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { LOCALES } from '../src/i18n/index.ts';
import { loadContent, readContentFiles, ROOT } from '../src/loader/index.ts';

/**
 * Builds what npm gets, in `dist/`: the code (`tsc`, no bundler), and the YAML content as JavaScript, so that using
 * it needs no YAML parser.
 */
const CORE = join(import.meta.dirname, '..');
const DIST = join(CORE, 'dist');

rmSync(DIST, { recursive: true, force: true });
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
execFileSync(process.execPath, [tsc, '-p', join(CORE, 'tsconfig.build.json')], { stdio: 'inherit' });

// In the types, unlike in the code, TypeScript keeps `./x.ts` and drops `with { type: 'json' }`, which Node projects need.
for (const file of readdirSync(DIST, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.d.ts'))) {
  const path = join(DIST, file);
  const types = readFileSync(path, 'utf8')
    .replace(/((?:from |import\()["']\.{1,2}\/[^"']+)\.ts(["'])/g, '$1.js$2')
    .replace(/^(import .* from ["'][^"']+\.json["']);$/gm, "$1 with { type: 'json' };");
  writeFileSync(path, types);
}

/** A module of constants. `JSON.parse` of a string is faster to load than the same object as code. */
function writeData(name: string, types: string, values: Record<string, { type: string; value: unknown }>) {
  const entries = Object.entries(values);
  const js = entries.map(([key, { value }]) => `export const ${key} = /* @__PURE__ */ JSON.parse(${JSON.stringify(JSON.stringify(value))});\n`);
  const dts = entries.map(([key, { type }]) => `export declare const ${key}: ${type};\n`);
  writeFileSync(join(DIST, 'data', `${name}.js`), js.join(''));
  writeFileSync(join(DIST, 'data', `${name}.d.ts`), `${types}\n${dts.join('')}`);
}

const files = readContentFiles();
mkdirSync(join(DIST, 'data', 'catalogue'), { recursive: true });
mkdirSync(join(DIST, 'data', 'explanations'), { recursive: true });
// The catalogue has its own licence, kept with it (NOTICE.md).
copyFileSync(join(ROOT, 'catalogue', 'LICENSE'), join(DIST, 'data', 'catalogue', 'LICENSE'));
for (const locale of LOCALES) {
  const { vendors, directives, sources } = loadContent(files, locale).bundle;
  writeData(`catalogue/${locale}`, "import type { Vendor } from '../../catalogue/types.js';", {
    vendors: { type: 'Vendor[]', value: vendors },
  });
  writeData(`explanations/${locale}`, "import type { DirectiveDoc, SourceDoc } from '../../content.js';", {
    directives: { type: 'Record<string, DirectiveDoc>', value: directives },
    sources: { type: 'Record<string, SourceDoc>', value: sources },
  });
}
