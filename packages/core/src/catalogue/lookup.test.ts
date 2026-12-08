import { describe, expect, it } from 'vitest';
import { loadContent, readContentFiles } from '../loader/index.ts';
import { addressLines, addressOf, matchAddress, sourceMatchesAddress } from './lookup.ts';
import { defaultNeeds } from './requirements.ts';

const match = (source: string, typed: string) => sourceMatchesAddress(source, addressOf(typed)!);

describe('addressOf', () => {
  it('reads a host, a full address or a value copied from a console message', () => {
    expect(addressOf('static.hotjar.com')?.href).toBe('https://static.hotjar.com/');
    expect(addressOf('  https://region1.google-analytics.com/g/collect?v=2 ')?.hostname).toBe('region1.google-analytics.com');
    expect(addressOf("'https://cdn.us.heap-api.com/heap.js'.")?.hostname).toBe('cdn.us.heap-api.com');
    expect(addressOf('//t.contentsquare.net/uxa/x.js')?.protocol).toBe('https:');
    expect(addressOf('wss://ws.hotjar.com')?.protocol).toBe('wss:');
    expect(addressOf('static.hotjar.com:8443')?.port).toBe('8443');
  });

  it('leaves tool names and other text to the name search', () => {
    for (const q of ['', 'hotjar', 'Google Analytics 4', 'GA4', 'a.b c', 'blob:', "'self'", '...']) expect(addressOf(q)).toBeUndefined();
  });
});

describe('sourceMatchesAddress', () => {
  it('is exact when a policy with the source would let the browser load the address', () => {
    expect(match('*.contentsquare.net', 't.contentsquare.net')).toBe('exact');
    expect(match('https://*.google-analytics.com', 'https://region1.google-analytics.com/g/collect')).toBe('exact');
    expect(match('https://cdn.us.heap-api.com', 'cdn.us.heap-api.com/js/heap.js')).toBe('exact');
    expect(match('https://www.google.com/pagead/', 'www.google.com')).toBe('exact');
  });

  it('is domain for another host under the typed one, or the same host on another scheme or port', () => {
    expect(match('https://www.google.com', 'google.com')).toBe('domain');
    expect(match('*.contentsquare.net', 'contentsquare.net')).toBe('domain');
    expect(match('https://cdn.us.heap-api.com', 'heap-api.com')).toBe('domain');
    expect(match('https://static.hotjar.com', 'http://static.hotjar.com')).toBe('domain');
    expect(match('https://static.hotjar.com', 'static.hotjar.com:8443')).toBe('domain');
  });

  it('ignores unrelated hosts, look-alike hosts and values that are not addresses', () => {
    expect(match('https://www.google.com', 'www.google.com.example.org')).toBeUndefined();
    expect(match('*.hotjar.com', 'nothotjar.com')).toBeUndefined();
    expect(match('https://heapanalytics.com', 'cdn.heapanalytics.com')).toBeUndefined();
    for (const source of ["'self'", "'unsafe-inline'", 'blob:', 'data:', '*']) expect(match(source, 'static.hotjar.com')).toBeUndefined();
  });
});

// The catalogue as the site and the published data get it: lists of values (Google's country domains) filled in.
const { vendors } = loadContent(readContentFiles(), 'en').bundle;
const entry = (id: string) => vendors.find((v) => v.id === id)!;

describe('addressLines and matchAddress', () => {
  const search = (ids: string[], query: string) => {
    const lines = ids.map((id) => addressLines(entry(id)));
    const found = matchAddress(lines.map((ls) => ls.map((l) => l.sources)), addressOf(query)!).sources;
    return ids.flatMap((id, i) => lines[i]!.flatMap((l, j) => (found[i]![j] ? [`${id}: ${found[i]![j]} in ${l.directives.join(', ')} (${l.feature})`] : [])));
  };

  it('lists the addresses of a tool, once per feature, with their directives, and no keyword or scheme', () => {
    const lines = addressLines(entry('hotjar'));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.sources.every((s) => s.includes('.')))).toBe(true);
    expect(lines.find((l) => l.sources[0] === 'wss://*.hotjar.com')?.directives).toEqual(['connect-src']);
  });

  it("writes a line that can be any of Google's country domains once, and shows the one searched for", () => {
    const lines = addressLines(entry('google-ads'));
    const countries = lines.filter((l) => l.sources.length > 1);
    expect(countries.length).toBeGreaterThan(0);
    expect(countries.every((l) => l.sources.length > 100)).toBe(true);
    expect(search(['google-ads'], 'www.google.co.uk').every((line) => line.startsWith('google-ads: https://www.google.co.uk'))).toBe(true);
    expect(search(['google-ads'], 'www.google.co.uk')).not.toEqual([]);
  });

  it('shows the lines that let the browser load the address, else those under it', () => {
    expect(search(['hotjar', 'google-ads'], 'https://static.hotjar.com/c/hotjar-1.js')).toEqual(
      search(['hotjar'], 'https://static.hotjar.com/c/hotjar-1.js'),
    );
    expect(search(['hotjar'], 'https://static.hotjar.com/c/hotjar-1.js')[0]).toMatch(/^hotjar: https:\/\/(\*|static)\.hotjar\.com in script-src/);
    const sources = (ids: string[]) => ids.map((id) => addressLines(entry(id)).map((l) => l.sources));
    expect(matchAddress(sources(['hotjar']), addressOf('static.hotjar.com')!).exact).toBe(true);
    expect(matchAddress(sources(['google-ads']), addressOf('google.com')!).exact).toBe(false);
    // Nothing loads from google.com itself in Hotjar: only Google's tools name hosts under it.
    expect(search(['hotjar', 'google-ads'], 'google.com').every((line) => line.startsWith('google-ads: '))).toBe(true);
  });

  it('finds a tool by an address it no longer documents, after its current ones and marked', () => {
    expect(search(['piwik-pro'], 'acme.containers.piwik.pro')).toEqual([
      'piwik-pro: https://*.containers.piwik.pro in script-src, connect-src (Addresses under piwik.pro)',
      'piwik-pro: https://*.piwik.pro in connect-src, img-src, font-src, frame-src (Addresses under piwik.pro)',
    ]);
    const lines = addressLines(entry('piwik-pro'));
    expect(lines.filter((l) => l.former).map((l) => l.sources[0])).toEqual(['https://*.containers.piwik.pro', 'https://*.piwik.pro']);
    expect(lines.findIndex((l) => l.former)).toBe(lines.length - 2);
  });
});

describe('defaultNeeds', () => {

  it("names the directives of a tool's default setup, and the 'unsafe-' keywords it asks for", () => {
    const hotjar = defaultNeeds(entry('hotjar'));
    expect(hotjar.directives).toContain('script-src');
    expect(hotjar.directives).toContain('connect-src');
    expect(hotjar.unsafe).toContain("'unsafe-inline'");
    expect(new Set(hotjar.directives).size).toBe(hotjar.directives.length);
  });
});
