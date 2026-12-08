import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseVendor } from '@csp-explained/core/loader';
import { validateCatalogue } from './validate-catalogue';

describe('vendor catalogue', () => {
  it('is valid', () => {
    expect(validateCatalogue()).toEqual([]);
  });

  it('refuses a watched address for a page that is not one of the sources, and former lines with a field or a taken id', () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalogue-'));
    writeFileSync(
      join(dir, 'tool.yaml'),
      `id: tool
name: Tool
category: analytics
website: https://tool.example
sources: [https://tool.example/docs]
watch:
  https://tool.example/other: https://tool.example/other.md
lastVerified: 2026-12-08
confidence: verified
features:
  - id: tag
    label: Tag
    default: true
    requirements: [{ type: script, sources: [https://cdn.tool.example], reason: r }]
former:
  - id: tag
    label: Old
    requirements: [{ type: script, sources: ["https://{account}.tool.example"], reason: r }]
`,
    );
    // The placeholder also fails the usual checks of a line; these say what is specific to watch and former.
    expect(validateCatalogue(dir)).toEqual(
      expect.arrayContaining([
        'catalogue/vendors/tool.yaml › watch › https://tool.example/other: not one of the sources',
        'catalogue/vendors/tool.yaml › former › tag: a feature already has this id',
        'catalogue/vendors/tool.yaml › former › tag › https://{account}.tool.example: former addresses name no field',
      ]),
    );
  });

  it("lists the same Google country domains for each Google tool", () => {
    const [ads, analytics] = ['google-ads', 'google-analytics'].map((id) =>
      parseVendor(readFileSync(join(import.meta.dirname, '..', 'catalogue', 'vendors', `${id}.yaml`), 'utf8')).fields!.find((f) => f.id === 'country-domain')!.values,
    );
    expect(ads).toContain('google.co.uk');
    expect(analytics).toEqual(ads);
  });
});
