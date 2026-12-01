import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze, selectionsOf } from '../../lib/analysis';
import { CATEGORIES } from '../../lib/catalogue/categories';
import { parseVendor } from '../../lib/catalogue/schema';
import { EFFECTIVE_DIRECTIVE } from '../../lib/csp/directives';
import { developerReport } from '../../lib/reports/developer';
import { securityReport } from '../../lib/reports/security';
import { itRequest, type MessageFormat } from '../../lib/reports/simple';
import { resultsCsv, resultsJson } from '../../lib/reports/violation-results';
import { explainReports, NOISE_KINDS } from '../../lib/violation-reports';
import { CORE_MESSAGES, LOCALES, translator, type Locale, type Translate, type Vars } from './index';

const root = join(import.meta.dirname, '../../..');
const vendorDir = join(root, 'catalogue/vendors');
const vendors = readdirSync(vendorDir).map((f) => parseVendor(readFileSync(join(vendorDir, f), 'utf8')));

/** The core's translator, failing on a message it doesn't have or a placeholder nothing fills. */
function strict(locale: Locale): Translate {
  const t = translator(locale);
  const call = (key: string, vars?: Vars) => {
    if (!t.has(key)) throw new Error(`${locale}: the core has no message ${key}`);
    const text = t(key, vars);
    if (/\{\w+\}/.test(text)) throw new Error(`${locale}: ${key} has a placeholder left: ${text}`);
    return text;
  };
  return Object.assign(call, { keys: t.keys, has: t.has, locale });
}

function leaves(node: unknown, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]];
  return Object.entries(node as object).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

describe('the core\'s messages', () => {
  it('have the same keys and placeholders in every language', () => {
    const shape = (locale: Locale) => leaves(CORE_MESSAGES[locale]).map(([key, text]) => [key, [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()]);
    for (const locale of LOCALES) expect(shape(locale)).toEqual(shape('en'));
  });
});

describe.each(LOCALES)('with only the core\'s messages (%s)', (locale) => {
  const t = strict(locale);

  it('every kind of thing the core names has its text', () => {
    const keys = [
      ...Object.keys(EFFECTIVE_DIRECTIVE).flatMap((type) => [`resources.${type}`, `violations.what.${type}`]),
      ...['extension', 'ancestors', 'trusted.TrustedHTML', 'trusted.TrustedScript', 'trusted.TrustedScriptURL', 'trusted.unknown'].map((k) => `violations.what.${k}`),
      ...CATEGORIES.map((c) => `categories.${c}`),
      ...NOISE_KINDS.map((k) => `reportsReader.noise.${k}.name`),
      ...['high', 'medium', 'low'].map((l) => `reportsReader.risk.level.${l}`),
      ...['high', 'medium', 'low', 'info'].map((l) => `report.security.level.${l}`),
    ];
    expect(keys.filter((key) => !t.has(key))).toEqual([]);
  });

  it.each([
    ['nothing allowed', "default-src 'none'"],
    ['everything allowed', "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'"],
    ['a nonce', "script-src 'nonce-abc12345' 'strict-dynamic'; object-src 'none'"],
    ['report-only', "Content-Security-Policy-Report-Only: default-src 'self'"],
    ['two policies, one report-only', "Content-Security-Policy: script-src http: 'unsafe-inline'\nContent-Security-Policy-Report-Only: default-src 'self'"],
  ])('every report is complete for every tool: %s', (_name, policy) => {
    // Through selectionsOf, which fills in the addresses of the visitor's account (`https://{account}.example`).
    const all = selectionsOf(vendors, Object.fromEntries(vendors.map((v) => [v.id, v.features.map((f) => f.id)])));
    for (const selections of [[], all]) {
      const a = analyze(policy, selections, 'https://shop.example');
      expect(() => {
        for (const format of ['email', 'chat', 'ticket'] satisfies MessageFormat[]) itRequest(a, t, { format, toolUrl: 'https://csp-explained.com' });
        developerReport(a, t);
        securityReport(a, t);
      }).not.toThrow();
    }
  });

  it('the violation results are complete for what each browser sends', () => {
    const dir = join(root, 'src/lib/csp/violation-reports');
    const meta = { source: 'sample', date: new Date(0), pages: true, samples: true, policies: true };
    for (const file of readdirSync(dir)) {
      const results = explainReports(readFileSync(join(dir, file), 'utf8'), vendors);
      expect(results.total, file).toBeGreaterThan(0);
      expect(() => [resultsCsv(results, t, meta), resultsJson(results, t, meta)], file).not.toThrow();
    }
  });
});
