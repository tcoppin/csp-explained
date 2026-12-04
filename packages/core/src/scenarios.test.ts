/**
 * The core's end-to-end tests: what someone using the package does, from start to finish, through its published
 * entries only (never its files), with the catalogue as it is published. Each decision is tested in detail next to
 * its code; here, that the steps fit together as a user chains them. `yarn core:check` then runs the packed package.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze, buildPolicy, compare, explainReports, explainViolations, parse, patchedPolicies, selectionsOf, vendorContribution, type VendorSelection } from '@csp-explained/core';
import { placeInput, readConfigFile } from '@csp-explained/core/csp';
import { explainSource } from '@csp-explained/core/explanations';
import { LOCALES, translator } from '@csp-explained/core/i18n';
import { loadContent, readContentFiles } from '@csp-explained/core/loader';
import { developerReport, itRequest, securityReport, withVendorText } from '@csp-explained/core/reports';

// What `@csp-explained/core/data/catalogue/<locale>` and `…/data/explanations/<locale>` hold once built.
const files = readContentFiles();
const content = Object.fromEntries(LOCALES.map((locale) => [locale, loadContent(files, locale).bundle]));
const { vendors } = content.en!;

const SITE = 'https://shop.example.com';
const STRICT = "default-src 'self'; script-src 'self' 'nonce-abcdefgh12345678' 'strict-dynamic'; object-src 'none'; base-uri 'none'";
/** A message key or a placeholder left in text meant for people. */
const UNFINISHED = /(^|[^\w.-])(report|findings|risks|resources|violations)\.[a-z][\w-]*|\{\w+\}|undefined/;

const names = (selections: { vendor: { name: string } }[]) => selections.map((s) => s.vendor.name);
const pick = (picked: Record<string, string[]>): VendorSelection[] => selectionsOf(vendors, picked);
const defaults = (id: string) => vendors.find((v) => v.id === id)!.features.filter((f) => f.default).map((f) => f.id);

describe('a policy checked against the tools a site uses', () => {
  const tools = pick({ hotjar: defaults('hotjar'), stripe: ['stripe-js'] });

  it('says which tools it blocks, and the patched policy no longer does', () => {
    const analysis = analyze(STRICT, tools, SITE);
    expect(analysis.vendors.map((v) => [v.vendor.name, v.verdict])).toEqual([
      ['Hotjar', 'blocked'],
      ['Stripe.js', 'blocked'],
    ]);
    const [patched] = patchedPolicies(analysis);
    expect(patched).toMatchObject({ changed: true, reportOnly: false });
    // With 'strict-dynamic', their scripts still need the page's nonce: nothing more to add to the policy.
    expect(analyze(patched!.text, tools, SITE).vendors.map((v) => v.verdict)).toEqual(['needs-nonce', 'needs-nonce']);
  });

  it('writes each report in each language, with the tools and the change in it, and nothing left unfinished', () => {
    const analysis = analyze(STRICT, tools, SITE);
    const [patched] = patchedPolicies(analysis);
    for (const locale of LOCALES) {
      const t = translator(locale);
      const reports = {
        itRequest: itRequest(analysis, t, { format: 'email', toolUrl: 'https://csp-explained.com' }),
        developerReport: developerReport(analysis, t),
        securityReport: securityReport(analysis, t),
      };
      for (const [name, text] of Object.entries(reports)) expect(text, `${locale} ${name}`).not.toMatch(UNFINISHED);
      expect(reports.itRequest).toContain('Hotjar');
      expect(reports.developerReport).toContain(patched!.text);
    }
  });

  it("writes the IT message in another language than the page's, the tools' text included", () => {
    // Google Tag Manager only needs the page's nonce here: the message says how, in the tool's own words.
    const gtm = (bundle: typeof content.en) => bundle!.vendors.find((v) => v.id === 'google-tag-manager')!;
    expect(gtm(content.fr).nonce?.how).not.toBe(gtm(content.en).nonce?.how);
    const policy = `${STRICT}; img-src 'self' https://www.googletagmanager.com; connect-src 'self' https://www.googletagmanager.com https://www.google.com`;
    const onFrenchPage = analyze(policy, selectionsOf(content.fr!.vendors, { 'google-tag-manager': defaults('google-tag-manager') }), SITE);
    expect(onFrenchPage.vendors.map((v) => v.verdict)).toEqual(['needs-nonce']);
    const english = itRequest(withVendorText(onFrenchPage, vendors), translator('en'), { format: 'email', toolUrl: 'https://csp-explained.com' });
    expect(english).toContain(gtm(content.en).nonce!.how!);
    expect(english).not.toContain(gtm(content.fr).nonce!.how!);
  });

  it('explains every value of the policy, in each language', () => {
    const values = parse(STRICT).policies[0]!.directives.flatMap((d) => d.values);
    for (const locale of LOCALES) {
      for (const value of values) expect(explainSource(content[locale]!, value)?.simple, `${locale} ${value.raw}`).toBeTruthy();
    }
  });
});

describe('a policy built for the tools a site uses', () => {
  it('lets each picked tool work, and the analyzer agrees', () => {
    const tools = pick({ hotjar: defaults('hotjar'), 'google-ads': ['conversions', 'country-domain=fr, co.uk'] });
    const built = buildPolicy(
      STRICT,
      tools.map(vendorContribution),
      SITE,
    );
    expect(built.text).toContain('https://www.google.co.uk');
    expect(built.text).not.toContain('https://www.google.de');
    expect(analyze(built.text, tools, SITE).vendors.filter((v) => v.verdict === 'blocked')).toEqual([]);
  });
});

describe('two versions of a policy compared', () => {
  it('says what the new one fixes, what it breaks, and for which tool', () => {
    const before = "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.hotjar.com https://script.hotjar.com; connect-src 'self' https://*.hotjar.com wss://*.hotjar.com";
    const comparison = compare(before, STRICT, pick({ hotjar: defaults('hotjar') }), SITE);
    expect(comparison.fixed.length).toBeGreaterThan(0);
    expect(comparison.vendors.map((v) => [v.vendor.name, v.trend])).toEqual([['Hotjar', 'worse']]);
  });
});

describe('what the browser says, explained', () => {
  it('names the tool behind a console message, with the line that lets it load, whichever of Google’s country domains it is', () => {
    const message = `Refused to load the image 'https://www.google.co.uk/ads/ga-audiences?v=1' because it violates the following Content Security Policy directive: "img-src 'self'".`;
    const { items, lines } = explainViolations(message, vendors);
    expect(names(items[0]!.tools)).toEqual(expect.arrayContaining(['Google Ads', 'Google Analytics 4']));
    expect(lines.map((l) => l.line)).toEqual(["img-src 'self' https://www.google.co.uk"]);
  });

  it("groups a browser's reports by problem, and gives the lines that fix them", () => {
    const reports = readFileSync(join(import.meta.dirname, 'csp/violation-reports/chromium-report-uri.ndjson'), 'utf8');
    const explained = explainReports(reports, vendors);
    expect(explained.total).toBeGreaterThan(0);
    expect(explained.groups.length).toBeGreaterThan(0);
    expect(explained.groups.reduce((n, g) => n + g.reports, 0) + explained.noise.reduce((n, g) => n + g.reports, 0) + explained.allowed.reduce((n, g) => n + g.reports, 0)).toBe(explained.total);
  });
});

describe("a server's configuration checked", () => {
  it("checks each part of the site with the policy it gets, and says where nginx drops it", () => {
    const conf = `server {
  server_name shop.example.com;
  add_header Content-Security-Policy "${STRICT}" always;
  location /static/ { add_header Cache-Control "max-age=31536000"; }
  location /checkout/ { add_header Content-Security-Policy "default-src 'self'; script-src 'self'" always; }
}`;
    const file = readConfigFile(conf, 'nginx.conf')!;
    const t = translator('en');
    const checked = file.places.map((place) => {
      const analysis = analyze(placeInput(place), pick({ stripe: ['stripe-js'] }), SITE);
      return [place.scope.join(' › '), place.headers.length, analysis.vendors.map((v) => v.verdict)];
    });
    expect(checked).toEqual([
      ['server shop.example.com', 1, ['blocked']],
      ['server shop.example.com › location /static/', 0, ['allowed']],
      ['server shop.example.com › location /checkout/', 1, ['blocked']],
    ]);
    expect(file.notes.map((n) => t(`config.notes.${n.code}`))).toEqual([expect.stringContaining("nginx doesn't send the policy")]);
  });
});
