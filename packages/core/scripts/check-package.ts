import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { build, type Metafile } from 'esbuild';
import { LOCALES } from '../src/i18n/index.ts';
import { loadContent, readContentFiles, ROOT } from '../src/loader/index.ts';

/**
 * Checks the package as someone installing it gets it: the packed file, in an empty project outside the repository.
 *
 *   yarn core:check                 builds and packs it first
 *   yarn core:check <file.tgz>      checks this file, e.g. the one about to be published
 *   yarn core:check --out <file>    builds, packs to this file, and checks it
 *   yarn core:check … --no-browsers  without running it in browsers (another job already did, on this commit)
 */
const CORE = join(import.meta.dirname, '..');
const NAME = '@csp-explained/core';
const require = createRequire(import.meta.url);

interface Manifest {
  exports: Record<string, { types: string; default: string }>;
  dependencies?: Record<string, string>;
}

const problems: string[] = [];
async function step(name: string, run: () => void | Promise<void>) {
  const before = problems.length;
  try {
    await run();
  } catch (e) {
    const { stdout, stderr } = e as { stdout?: unknown; stderr?: unknown };
    problems.push([e instanceof Error ? e.message : String(e), stdout, stderr].filter(Boolean).join('\n'));
  }
  console.log(`${problems.length === before ? '✓' : '✗'} ${name}`);
  for (const problem of problems.slice(before)) console.error(problem);
}
const check = (ok: boolean, problem: string) => void (ok || problems.push(problem));

const browsers = !process.argv.includes('--no-browsers');
const args = process.argv.slice(2).filter((a) => a !== '--no-browsers');
const work = mkdtempSync(join(tmpdir(), 'csp-explained-core-'));
// Yarn runs this script in packages/core: paths are relative to the repository's root, where the commands are run.
const fromCaller = (path: string) => resolve(ROOT, path);
const out = args[0] === '--out' ? args[1] : undefined;
if (args[0] === '--out' && !out) throw new Error('--out needs a file name');
let tarball = out ? fromCaller(out) : join(work, 'core.tgz');
if (args[0] && !out) {
  tarball = fromCaller(args[0]);
} else {
  execFileSync('yarn', ['build'], { cwd: CORE, stdio: 'inherit' });
  execFileSync('yarn', ['pack', '--out', tarball], { cwd: CORE, stdio: 'pipe' });
}

const project = join(work, 'project');
mkdirSync(project);
writeFileSync(join(project, 'package.json'), '{ "name": "check", "private": true, "type": "module" }\n');
execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', tarball], { cwd: project, stdio: 'pipe' });

const installed = join(project, 'node_modules', NAME);
const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')) as Manifest;
const entries = Object.keys(manifest.exports).map((name) => name.replace(/^\./, NAME));
const files = readdirSync(installed, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).slice(installed.length + 1));

await step('contents: only what is meant to be published', () => {
  const expected = /^(package\.json|README\.md|LICENSE|NOTICE\.md|dist\/data\/catalogue\/LICENSE|dist\/[\w/-]+\.(js|d\.ts)|dist\/i18n\/(en|fr)\.json)$/;
  const unexpected = files.filter((f) => !expected.test(f) || /\.test\.|^dist\/loader/.test(f));
  check(unexpected.length === 0, `unexpected files: ${unexpected.join(', ')}`);
  for (const [name, target] of Object.entries(manifest.exports)) {
    for (const path of [target.types, target.default]) check(!!path && existsSync(join(installed, path)), `${name}: ${path} isn't in the package`);
  }
  for (const path of ['README.md', 'LICENSE', 'NOTICE.md']) check(files.includes(path), `${path} isn't in the package`);
  const licence = join(installed, 'dist/data/catalogue/LICENSE');
  check(existsSync(licence) && readFileSync(licence, 'utf8') === readFileSync(join(ROOT, 'catalogue/LICENSE'), 'utf8'), "the catalogue's licence is missing or different");
  check(!('./loader' in manifest.exports), 'the loader is published');
  check(isDeepStrictEqual(Object.keys(manifest.dependencies ?? {}), ['csp_evaluator']), 'csp_evaluator should be the only dependency');
  check(!JSON.stringify(manifest).includes('workspace:'), 'package.json has a workspace: dependency');
  const tops = readdirSync(join(project, 'node_modules')).filter((f) => !f.startsWith('.'));
  check(!tops.some((f) => ['zod', 'yaml', 'astro', 'typescript'].includes(f)), `installed with it: ${tops.join(', ')}`);
});

await step(`Node ${process.version}: every entry, and the three reports in each language`, () => {
  writeFileSync(
    join(project, 'use.js'),
    `import assert from 'node:assert/strict';
import { analyze, parse, selectionsOf } from '${NAME}';
import { explainSource } from '${NAME}/explanations';
import { translator } from '${NAME}/i18n';
import { developerReport, itRequest, securityReport } from '${NAME}/reports';
for (const entry of ${JSON.stringify(entries)}) assert(Object.keys(await import(entry)).length > 0, entry + ' exports nothing');
for (const locale of ${JSON.stringify(LOCALES)}) {
  const { vendors } = await import('${NAME}/data/catalogue/' + locale);
  const explanations = await import('${NAME}/data/explanations/' + locale);
  const vendor = vendors.find((v) => v.id === 'hotjar');
  const picked = { hotjar: vendor.features.filter((f) => f.default).map((f) => f.id) };
  const analysis = analyze("script-src 'self' 'unsafe-inline'", selectionsOf(vendors, picked));
  assert(analysis.findings.length > 0, 'the evaluator found nothing');
  assert(analysis.patches.length > 0, 'nothing to add for Hotjar');
  const t = translator(locale);
  const reports = {
    itRequest: itRequest(analysis, t, { format: 'email', toolUrl: 'https://csp-explained.com' }),
    developerReport: developerReport(analysis, t),
    securityReport: securityReport(analysis, t),
  };
  for (const [name, text] of Object.entries(reports)) {
    assert(text.length > 100, name + ' is empty');
    assert(!/(^|[^\\w.-])(report|findings|risks|resources)\\.[a-z][\\w-]*/.test(text), name + ' shows a message key: ' + text);
  }
  const self = parse("script-src 'self'").policies[0].directives[0].values[0];
  assert(explainSource(explanations, self).simple.length > 10);
}
`,
  );
  execFileSync(process.execPath, ['use.js'], { cwd: project, stdio: 'pipe' });
});

await step("README: its examples run, and print what they say", () => {
  const examples = [...readFileSync(join(installed, 'README.md'), 'utf8').matchAll(/^```js\n([\s\S]*?)^```$/gm)].map((m) => m[1]!);
  check(examples.length > 0, 'no example found');
  examples.forEach((code, i) => {
    writeFileSync(join(project, `example${i}.js`), code);
    const printed = execFileSync(process.execPath, [`example${i}.js`], { cwd: project, stdio: 'pipe', encoding: 'utf8' });
    check(!/undefined|\{\w+\}/.test(printed), `example ${i + 1} prints something missing:\n${printed}`);
    for (const [, value] of code.matchAll(/\/\/ '([^']+)'$/gm)) check(printed.split('\n').includes(value!), `example ${i + 1} doesn't print ${value}:\n${printed}`);
  });
});

await step('types: a strict project, library types checked too', () => {
  writeFileSync(
    join(project, 'use.ts'),
    `${entries.map((entry, i) => `import * as entry${i} from '${entry}';`).join('\n')}
import { analyze, selectionsOf, type Analysis } from '${NAME}';
import { explainSource } from '${NAME}/explanations';
import type { Vendor } from '${NAME}/catalogue';
import { translator, type Translate } from '${NAME}/i18n';
import { securityReport } from '${NAME}/reports';
import { vendors } from '${NAME}/data/catalogue/en';
import * as explanations from '${NAME}/data/explanations/en';

export const all = [${entries.map((_, i) => `entry${i}`).join(', ')}];
const own: Vendor[] = vendors;
const analysis: Analysis = analyze("script-src 'self'", selectionsOf(own, {}));
const t: Translate = translator('fr');
export const report: string = securityReport(analysis, t);
export const explained = analysis.parsed.policies[0]?.directives[0]?.values.map((s) => explainSource(explanations, s)?.title);
// @ts-expect-error: the types are real ones, not \`any\`
analyze(42, []);
// @ts-expect-error: German isn't a language we have
translator('de');
`,
  );
  const tsc = require.resolve('typescript/bin/tsc');
  for (const [module, moduleResolution] of [['NodeNext', 'NodeNext'], ['ESNext', 'Bundler']]) {
    const compilerOptions = { module, moduleResolution, target: 'ES2022', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [], strict: true, skipLibCheck: false, noEmit: true };
    writeFileSync(join(project, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: ['use.ts'] }));
    execFileSync(process.execPath, [tsc, '-p', '.'], { cwd: project, stdio: 'pipe' });
  }
});

/** What a browser bundle contains, or an error when it needs something browsers don't have. */
async function bundle(code: string): Promise<Metafile['outputs'][string]['inputs']> {
  const result = await build({
    stdin: { contents: code, resolveDir: project },
    absWorkingDir: project,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    treeShaking: true,
    minify: true,
    write: false,
    outfile: 'out.js',
    metafile: true,
    logLevel: 'silent',
  });
  const inputs = Object.values(result.metafile.outputs)[0]!.inputs;
  return Object.fromEntries(Object.entries(inputs).filter(([, { bytesInOutput }]) => bytesInOutput > 0));
}

await step('browser: every entry bundles, and parsing alone stays small', async () => {
  for (const entry of entries) {
    const used = Object.keys(await bundle(`import * as entry from '${entry}'; console.log(entry);`));
    check(used.length > 0, `${entry}: empty bundle`);
    check(!used.some((f) => /node_modules\/(yaml|zod)\//.test(f)), `${entry} bundles YAML or zod`);
    const evaluator = used.some((f) => f.includes('node_modules/csp_evaluator/'));
    check(evaluator === [NAME, `${NAME}/reports`].includes(entry), `${entry} ${evaluator ? 'bundles' : 'is missing'} csp_evaluator`);
  }
  for (const entry of [NAME, `${NAME}/csp`]) {
    const used = Object.keys(await bundle(`import { parse } from '${entry}'; console.log(parse("default-src 'self'"));`));
    const extra = used.filter((f) => /dist\/(data|reports|i18n)\/|violation/.test(f) || (entry !== NAME && f.includes('csp_evaluator')));
    check(extra.length === 0, `importing only parse from ${entry} also bundles ${extra.join(', ')}`);
    console.log(`  parse from ${entry}: ${used.filter((f) => f.includes('csp_evaluator')).length} evaluator files`);
  }
});

/**
 * One journey, run by Node and by each browser engine: browsers are stricter than Node in places (`new URL` throws
 * on values Node accepts, and the evaluator passes values to it), so what works in Node can fail in a page.
 */
const JOURNEY = `import { analyze, explainViolations, parse, selectionsOf } from '${NAME}';
import { translator } from '${NAME}/i18n';
import { securityReport } from '${NAME}/reports';
import { vendors } from '${NAME}/data/catalogue/en';
const policies = [
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com https://cdn.polyfill.io; object-src 'none'",
  "script-src 'nonce-abcdefgh12345678' 'strict-dynamic' https: 'unsafe-inline'; base-uri 'none'",
  // Values URL parsers disagree on: Chromium and WebKit accept xn--a.example, Node doesn't (2026-12).
  "script-src 'self' https://www.google.com https://xn--a.example https://ex%ample.com; object-src 'none'; base-uri 'none'",
  "default-src 'self' https://xn--a.example https://ex%20ample.com https://ünïcode.example http://[::1]:8080 https://example.com:99999 https://ex%ample.com *.:x https://*.example.com:* wss: data: blob:; script-src * 'unsafe-eval'",
];
const t = translator('fr');
const picked = selectionsOf(vendors, { hotjar: vendors.find((v) => v.id === 'hotjar').features.filter((f) => f.default).map((f) => f.id) });
export const result = {
  analyses: policies.map((policy) => {
    const analysis = analyze(policy, picked, 'https://shop.example.com');
    return {
      issues: parse(policy).issues.map((i) => i.code),
      findings: analysis.findings.map((f) => [f.id, f.level, f.directive, f.value]),
      verdicts: analysis.vendors.map((v) => v.verdict),
      patched: analysis.patches.map((p) => p.after),
      report: securityReport(analysis, t),
    };
  }),
  console: explainViolations(\`Refused to load the image 'https://www.google.co.uk/ads/ga-audiences?v=1' because it violates the following Content Security Policy directive: "img-src 'self'".\`, vendors).lines.map((l) => l.line),
};
`;

await step('browsers: the same results in Chromium, Firefox and WebKit as in Node', async () => {
  if (!browsers) return void console.log('  skipped (--no-browsers)');
  writeFileSync(join(project, 'journey.js'), JOURNEY);
  const inNode = JSON.stringify((await import(join(project, 'journey.js'))).result);
  check(inNode.includes('"report":"') && inNode.includes('"findings":[["'), `the journey found nothing in Node: ${inNode}`);
  const bundled = await build({
    stdin: { contents: `import { result } from './journey.js'; window.result = JSON.stringify(result);`, resolveDir: project },
    absWorkingDir: project,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    write: false,
    logLevel: 'silent',
  });
  // Playwright is the site's: the core's own dependencies stay what it publishes.
  const playwright = createRequire(join(ROOT, 'website/package.json'))('@playwright/test') as typeof import('@playwright/test');
  for (const engine of [playwright.chromium, playwright.firefox, playwright.webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setContent('<!DOCTYPE html><title>core</title>');
      await page.addScriptTag({ content: bundled.outputFiles[0]!.text });
      const inBrowser = await page.evaluate(() => (window as unknown as { result?: string }).result);
      check(errors.length === 0, `${engine.name()}: ${errors.join('\n')}`);
      check(inBrowser === inNode, `${engine.name()} differs from Node:\n${inBrowser}\n${inNode}`);
    } finally {
      await browser.close();
    }
  }
});

await step('data: the same as what the site is built from', async () => {
  const source = readContentFiles();
  for (const locale of LOCALES) {
    const expected = JSON.parse(JSON.stringify(loadContent(source, locale).bundle)) as Record<string, unknown>;
    const catalogue = (await import(join(installed, `dist/data/catalogue/${locale}.js`))) as Record<string, unknown>;
    const explanations = (await import(join(installed, `dist/data/explanations/${locale}.js`))) as Record<string, unknown>;
    check(isDeepStrictEqual({ ...catalogue, ...explanations }, expected), `${locale}: the packed data differs from the YAML files`);
  }
});

rmSync(work, { recursive: true, force: true });
if (problems.length > 0) process.exit(1);
console.log(`✓ the package is ready${out ? `: ${tarball}` : ''}`);
