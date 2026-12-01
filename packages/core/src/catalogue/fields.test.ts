import { describe, expect, it } from 'vitest';
import { selectionsOf } from '../analysis.ts';
import { fieldValues, readField, readHosts, resolveVendor, withFieldValue } from './fields.ts';
import type { Vendor } from './types.ts';

const piwik: Vendor = {
  id: 'piwik-pro',
  name: 'Piwik PRO',
  category: 'analytics',
  website: 'https://piwik.pro',
  sources: ['https://developers.piwik.pro/'],
  lastVerified: '2026-11-23',
  confidence: 'verified',
  fields: [{ id: 'account', label: 'Your account name', kind: 'subdomain', example: 'organization' }],
  features: [
    {
      id: 'tag-manager',
      label: 'Tag Manager',
      default: true,
      requirements: [{ type: 'connect', sources: ['https://{account}.containers.piwik.pro', 'https://{account}.piwik.pro'], reason: 'r' }],
    },
  ],
};

const matomo: Vendor = {
  ...piwik,
  id: 'matomo',
  fields: [{ id: 'server', label: 'Your Matomo address', kind: 'host', example: 'matomo.example.com' }],
  features: [
    {
      id: 'tracking',
      label: 'Tracking code',
      default: true,
      requirements: [
        { type: 'script', sources: ['https://{server}'], reason: 'r' },
        { type: 'img', sources: ["'self'", 'https://{server}'], reason: 'r' },
      ],
    },
  ],
};

const sources = (v: Vendor) => v.features.flatMap((f) => f.requirements.map((r) => r.sources));
const field = (v: Vendor) => v.fields![0]!;

describe('account fields', () => {
  it('keep what was typed next to the feature ids, encoded, and drop it when emptied', () => {
    const selected = withFieldValue(['tag-manager'], 'account', 'acme, inc');
    expect(selected).toEqual(['tag-manager', 'account=acme%2C%20inc']);
    expect(fieldValues(selected)).toEqual({ account: 'acme, inc' });
    expect(withFieldValue(selected, 'account', ' ')).toEqual(['tag-manager']);
    expect(fieldValues(['account=%E0%A4%A'])).toEqual({});
  });

  it('read an account name, or find it in an address of the tool', () => {
    for (const typed of ['acme', 'Acme', 'acme.piwik.pro', 'https://acme.containers.piwik.pro/', 'acme.containers.piwik.pro']) {
      expect(readField(piwik, field(piwik), typed), typed).toBe('acme');
    }
    for (const typed of ['', 'acme corp', 'acme.example.com', 'a.b.piwik.pro']) expect(readField(piwik, field(piwik), typed), typed).toBeUndefined();
  });

  it('read a whole address, without its scheme, path or port', () => {
    for (const typed of ['matomo.shop.example', 'https://matomo.shop.example/', 'https://Matomo.Shop.Example:8443/index.php']) {
      expect(readField(matomo, field(matomo), typed), typed).toBe('matomo.shop.example');
    }
    for (const typed of ['matomo', 'not an address', 'https://']) expect(readField(matomo, field(matomo), typed), typed).toBeUndefined();
  });

  it('fill in the lines: the value typed, a wildcard for an empty account name, nothing for an empty address', () => {
    expect(sources(resolveVendor(piwik, { account: 'acme' }))).toEqual([['https://acme.containers.piwik.pro', 'https://acme.piwik.pro']]);
    expect(sources(resolveVendor(piwik))).toEqual([['https://*.containers.piwik.pro', 'https://*.piwik.pro']]);
    expect(sources(resolveVendor(matomo, { server: 'stats.shop.example' }))).toEqual([['https://stats.shop.example'], ["'self'", 'https://stats.shop.example']]);
    expect(sources(resolveVendor(matomo))).toEqual([[], ["'self'"]]);
    expect(sources(resolveVendor(matomo, { server: 'not an address' }))).toEqual([[], ["'self'"]]);
    expect(sources(resolveVendor(matomo, {}, 'example'))).toEqual([['https://matomo.example.com'], ["'self'", 'https://matomo.example.com']]);
  });

  it('can be filled in again from a tool already filled in, a line left empty included', () => {
    const once = resolveVendor(piwik);
    expect(sources(resolveVendor(once, { account: 'acme' }))).toEqual([['https://acme.containers.piwik.pro', 'https://acme.piwik.pro']]);
    expect(sources(resolveVendor(resolveVendor(matomo), { server: 'stats.shop.example' }))[0]).toEqual(['https://stats.shop.example']);
  });

  it('can follow fixed letters, which a wildcard takes with it', () => {
    const optimizely: Vendor = {
      ...piwik,
      id: 'optimizely',
      features: [{ id: 'f', label: 'f', default: true, requirements: [{ type: 'frame', sources: ['https://a{account}.cdn.optimizely.com'], reason: 'r' }] }],
    };
    for (const typed of ['123', 'a123', 'A123', 'a123.cdn.optimizely.com', 'https://a123.cdn.optimizely.com/client']) {
      expect(readField(optimizely, field(optimizely), typed), typed).toBe('123');
    }
    for (const typed of ['123.cdn.optimizely.com', 'a.cdn.optimizely.com']) expect(readField(optimizely, field(optimizely), typed), typed).toBeUndefined();
    // Letters of the account's own name stay.
    expect(readField(optimizely, field(optimizely), 'acme')).toBe('acme');
    expect(sources(resolveVendor(optimizely, { account: 'a123' }))).toEqual([['https://a123.cdn.optimizely.com']]);
    // Never a*.cdn…, which no browser accepts.
    expect(sources(resolveVendor(optimizely))).toEqual([['https://*.cdn.optimizely.com']]);
  });

  it('reach the checks through the selection', () => {
    const [s] = selectionsOf([resolveVendor(matomo)], { matomo: ['tracking', 'server=stats.shop.example'] });
    expect(s!.features.flatMap((f) => f.requirements.flatMap((r) => r.sources))).toContain('https://stats.shop.example');
  });

  it('stand, while nothing is picked, for every value the vendor lists, only where asked', () => {
    const datadog: Vendor = {
      ...matomo,
      id: 'datadog-rum',
      fields: [
        {
          id: 'intake',
          label: 'Your Datadog site',
          kind: 'host',
          example: 'browser-intake.example.com',
          options: [
            { label: 'US1', value: 'browser-intake-datadoghq.com' },
            { label: 'EU1', value: 'browser-intake-datadoghq.eu' },
          ],
        },
      ],
      features: [{ id: 'f', label: 'f', default: true, requirements: [{ type: 'connect', sources: ['https://{intake}', 'https://quota.{intake}'], reason: 'r' }] }],
    };
    expect(sources(resolveVendor(datadog, {}, 'choices'))[0]).toEqual([
      'https://browser-intake-datadoghq.com',
      'https://browser-intake-datadoghq.eu',
      'https://quota.browser-intake-datadoghq.com',
      'https://quota.browser-intake-datadoghq.eu',
    ]);
    expect(sources(resolveVendor(datadog))[0]).toEqual([]);
    expect(sources(resolveVendor(resolveVendor(datadog, {}, 'choices'), { intake: 'browser-intake-datadoghq.eu' }))[0]).toEqual([
      'https://browser-intake-datadoghq.eu',
      'https://quota.browser-intake-datadoghq.eu',
    ]);
  });
});

describe('a field with several values', () => {
  const google: Vendor = {
    ...piwik,
    id: 'google-ads',
    fields: [
      {
        id: 'country',
        label: 'Country domains',
        kind: 'hosts',
        example: 'google.fr',
        values: ['google.com', 'google.fr', 'google.co.uk', 'google.com.co', 'google.co.ke'],
      },
    ],
    features: [
      {
        id: 'f',
        label: 'f',
        default: true,
        requirements: [{ type: 'img', sources: ['https://www.google.com', 'https://www.{country}'], reason: 'r' }],
      },
    ],
  };
  const read = (typed: string) => readHosts(google, field(google), typed);

  it('reads endings, countries, domains and addresses, each once', () => {
    expect(read('fr, co.uk').hosts).toEqual(['google.fr', 'google.co.uk']);
    expect(read('.fr; uk KE').hosts).toEqual(['google.fr', 'google.co.uk', 'google.co.ke']);
    expect(read('google.fr https://www.google.fr/ads?x=1 *.google.fr fr').hosts).toEqual(['google.fr']);
    expect(read('com, co, google.com.co').hosts).toEqual(['google.com', 'google.com.co']);
    expect(read('')).toEqual({ hosts: [], unknown: [] });
  });

  it("refuses what isn't on the list, and keeps the rest", () => {
    expect(read('fr, google.uk, zz, notgoogle.fr, google.fr.example.com')).toEqual({
      hosts: ['google.fr'],
      unknown: ['google.uk', 'zz', 'notgoogle.fr', 'google.fr.example.com'],
    });
  });

  it('adds a line for each, none while empty, and survives the link', () => {
    expect(sources(resolveVendor(google))).toEqual([['https://www.google.com']]);
    expect(sources(resolveVendor(google, {}, 'example'))).toEqual([['https://www.google.com', 'https://www.google.fr']]);
    const everywhere = resolveVendor(google, {}, 'choices');
    expect(sources(everywhere)[0]).toHaveLength(5);
    const typed = fieldValues(withFieldValue(['f'], 'country', 'fr, uk'));
    expect(sources(resolveVendor(everywhere, typed))).toEqual([['https://www.google.com', 'https://www.google.fr', 'https://www.google.co.uk']]);
  });

  it('takes any domain when the vendor lists none, without the name the tool puts in front', () => {
    const contentsquare: Vendor = {
      ...piwik,
      id: 'contentsquare',
      fields: [{ id: 'domain', label: 'Your domains', kind: 'hosts', example: 'example.com' }],
      features: [{ id: 'f', label: 'f', default: true, requirements: [{ type: 'frame', sources: ['csxd.{domain}'], reason: 'r' }] }],
    };
    expect(readHosts(contentsquare, field(contentsquare), 'one.example, https://www.two.example/cart csxd.one.example; shop, www.example')).toEqual({
      hosts: ['one.example', 'two.example', 'www.example'],
      unknown: ['shop'],
    });
    expect(sources(resolveVendor(contentsquare))).toEqual([[]]);
    expect(sources(resolveVendor(contentsquare, {}, 'choices'))).toEqual([[]]);
    expect(sources(resolveVendor(contentsquare, {}, 'example'))).toEqual([['csxd.example.com']]);
    expect(sources(resolveVendor(contentsquare, { domain: 'one.example, two.example' }))).toEqual([['csxd.one.example', 'csxd.two.example']]);
  });
});
