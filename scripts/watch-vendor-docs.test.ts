import { describe, expect, it } from 'vitest';
import { emptied, extractTokens, fetchTokens, nextSnapshots, watchedPages } from './watch-vendor-docs';

describe('fetchTokens', () => {
  it('asks for the English page, so a translation never reads as a documentation change', async () => {
    let sent: RequestInit | undefined;
    const get = (async (_url: string, init?: RequestInit) => {
      sent = init;
      return new Response('<p>script-src cdn.vendor.com</p>');
    }) as typeof fetch;
    expect(await fetchTokens('https://docs.vendor.com/csp', get)).toEqual(['cdn.vendor.com', 'script-src']);
    expect(new Headers(sent?.headers).get('accept-language')).toBe('en');
  });
});

describe('extractTokens', () => {
  it('keeps directives, keywords and hosts, ignoring markup and scripts', () => {
    const html = `<html><script>var x = "tracker.example.net"</script>
      <p>Add <code>script-src &#39;unsafe-inline&#39; *.vendor.com https://cdn.vendor.com</code> and
      <code>connect-src wss://ws.vendor.com</code>. Updated last Tuesday.</p></html>`;
    expect(extractTokens(html)).toEqual([
      "'unsafe-inline'",
      '*.vendor.com',
      'connect-src',
      'https://cdn.vendor.com',
      'script-src',
      'wss://ws.vendor.com',
    ]);
  });

  it('reads keywords however the page writes their quotes', () => {
    for (const quote of ["'", '&#39;', '&#039;', '&#x27;', '&#X27;', '&apos;'])
      expect(extractTokens(`<code>script-src ${quote}unsafe-eval${quote}</code>`), quote).toEqual(["'unsafe-eval'", 'script-src']);
  });

  it('reads domains written with a dot first', () => {
    expect(extractTokens('.google.com .google.co.uk\n.google.fr')).toEqual(['google.co.uk', 'google.com', 'google.fr']);
  });

  it('ignores the placeholder domains reserved for documentation', () => {
    const html = `<p>img-src https://www.example.com, sgtm.example.com, cdn.example.org, tag.shop.example
      and https://examples.vendor.com, notexample.com</p>`;
    expect(extractTokens(html)).toEqual(['https://examples.vendor.com', 'img-src', 'notexample.com']);
  });
});

describe('watchedPages', () => {
  it("reads a source where the entry's watch says, and the others as they are", () => {
    const vendor = { sources: ['https://docs.example/a/', 'https://docs.example/b/'], watch: { 'https://docs.example/a/': 'https://docs.example/a.md' } };
    expect(watchedPages(vendor)).toEqual([
      { source: 'https://docs.example/a/', read: 'https://docs.example/a.md' },
      { source: 'https://docs.example/b/', read: 'https://docs.example/b/' },
    ]);
    expect(watchedPages({ sources: ['https://docs.example/c/'] })).toEqual([{ source: 'https://docs.example/c/', read: 'https://docs.example/c/' }]);
  });
});

describe('emptied', () => {
  it('flags a page whose CSP content vanished, not one that never had any or that failed', () => {
    expect(emptied(['script-src', 'cdn.vendor.com'], [])).toBe(true);
    expect(emptied([], [])).toBe(false);
    expect(emptied(undefined, [])).toBe(false);
    expect(emptied(['script-src'], ['script-src'])).toBe(false);
    expect(emptied(['script-src'], new Error('HTTP 403'))).toBe(false);
  });
});

describe('nextSnapshots', () => {
  it('keeps what was read, the last snapshot of a page that failed, in place, and drops pages no longer watched', () => {
    const previous = { 'https://old.example/': ['a'], 'https://kept.example/': ['b'], 'https://blocked.example/': ['c'] };
    const read = { 'https://new.example/': ['d'], 'https://blocked.example/': new Error('HTTP 403'), 'https://kept.example/': ['b', 'e'], 'https://never.example/': new Error('HTTP 403') };
    const next = nextSnapshots(previous, read);
    expect(next).toEqual({ 'https://kept.example/': ['b', 'e'], 'https://blocked.example/': ['c'], 'https://new.example/': ['d'] });
    expect(Object.keys(next)).toEqual(['https://kept.example/', 'https://blocked.example/', 'https://new.example/']);
  });
});
