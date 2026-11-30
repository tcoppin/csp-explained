import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseVendor } from '../src/lib/catalogue/schema';
import { validateCatalogue } from './validate-catalogue';

describe('vendor catalogue', () => {
  it('is valid', () => {
    expect(validateCatalogue()).toEqual([]);
  });

  it("lists the same Google country domains for each Google tool", () => {
    const [ads, analytics] = ['google-ads', 'google-analytics'].map((id) =>
      parseVendor(readFileSync(join(import.meta.dirname, '..', 'catalogue', 'vendors', `${id}.yaml`), 'utf8')).fields!.find((f) => f.id === 'country-domain')!.values,
    );
    expect(ads).toContain('google.co.uk');
    expect(analytics).toEqual(ads);
  });
});
