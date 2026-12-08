import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sourceDocId } from './content.ts';
import { DIRECTIVES, KEYWORDS } from './csp/directives.ts';
import { classify } from './csp/parser.ts';
import { KEYWORD_PAGES, keywordPage, matchReference, searchReference, sourcePage } from './reference.ts';

const ids = [...readFileSync(new URL('../content/sources.yaml', import.meta.url), 'utf8').matchAll(/^- id: "?([^"\n]+)"?$/gm)].map((m) => m[1]!);

describe('KEYWORD_PAGES', () => {
  it('gives every entry of sources.yaml one page', () => {
    expect(ids.length).toBeGreaterThan(15);
    expect(KEYWORD_PAGES.map((p) => p.id).sort()).toEqual([...ids].sort());
  });

  it('has unique slugs, safe in an address, none a directive name', () => {
    const slugs = KEYWORD_PAGES.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z0-9-]+$/);
      expect(DIRECTIVES.has(slug)).toBe(false);
    }
  });

  it('has a page for every keyword the parser knows', () => {
    for (const k of KEYWORDS) expect(keywordPage(sourceDocId(classify(k, { start: 0, end: k.length }))!), k).toBeDefined();
  });

  it('labels each page with a value its entry explains', () => {
    // `…` stands for the value: any base64 does.
    const written = (label: string) => classify(label.replace('…', 'AAAA'), { start: 0, end: label.length });
    for (const page of KEYWORD_PAGES.filter((p) => p.id !== 'scheme')) expect(sourceDocId(written(page.label)), page.label).toBe(page.id);
    expect(keywordPage('scheme')!.label).toMatch(/^[a-z]+:$/);
  });

  it('names its pages from the keyword, without quotes', () => {
    expect(keywordPage("'unsafe-eval'")!.slug).toBe('unsafe-eval');
    expect(keywordPage('scheme:https:')!.slug).toBe('https');
  });
});

describe('matchReference', () => {
  const unsafeEval = {
    names: ["'unsafe-eval'", 'unsafe-eval'],
    title: 'Code from text',
    text: ['Allows eval(), new Function(), setTimeout/setInterval with strings, and similar.'],
  };
  const hash = { names: ["'sha256-…'", 'hash'], title: 'Empreinte', text: ['Autorise un bloc précis, identifié par son empreinte.'] };

  it('finds a name however it is typed', () => {
    for (const q of ['unsafe-eval', "'unsafe-eval'", 'UNSAFE-EVAL', 'unsafe eval', 'unsafeeval', 'eval']) expect(matchReference(unsafeEval, q), q).toBe(3);
  });

  it('then the title, then the words of the text', () => {
    expect(matchReference(unsafeEval, 'code from')).toBe(2);
    expect(matchReference(unsafeEval, 'new Function')).toBe(1);
    expect(matchReference(unsafeEval, 'setTimeout strings')).toBe(1);
    expect(matchReference(unsafeEval, 'setTimeout images')).toBe(0);
  });

  it('ignores accents', () => {
    expect(matchReference(hash, 'empreinte')).toBe(2);
    expect(matchReference(hash, 'precis')).toBe(1);
    expect(matchReference(hash, 'PRÉCIS')).toBe(1);
  });

  it('only looks for very short words in names and titles', () => {
    expect(matchReference(unsafeEval, 'wi')).toBe(0);
    expect(matchReference(unsafeEval, 'ev')).toBe(3);
  });

  it('matches everything when the query is empty', () => {
    expect(matchReference(unsafeEval, '  ')).toBe(3);
  });
});

describe('searchReference', () => {
  const entries = [
    { names: ['script-src'], title: 'Scripts', text: ["Without 'unsafe-eval', eval() is blocked."] },
    { names: ["'unsafe-eval'"], title: 'Code from text', text: ['Allows eval().'] },
    { names: ["'wasm-unsafe-eval'"], title: 'WebAssembly', text: ["Narrower than 'unsafe-eval'."] },
    { names: ['require-trusted-types-for'], title: 'Trusted Types', text: ['Checks what reaches innerHTML.'] },
  ];
  const names = (query: string) => searchReference(entries, query).map((e) => e.names[0]);

  it('keeps to the entries named or titled like the query when there are some', () => {
    expect(names('unsafe-eval')).toEqual(["'unsafe-eval'", "'wasm-unsafe-eval'"]);
    expect(names('trusted types')).toEqual(['require-trusted-types-for']);
  });

  it('otherwise shows the entries that mention it', () => {
    expect(names('innerHTML')).toEqual(['require-trusted-types-for']);
    expect(names('blocked')).toEqual(['script-src']);
    expect(names('nothing like this')).toEqual([]);
  });

  it('shows everything for an empty query', () => {
    expect(names('')).toHaveLength(4);
  });
});

describe('sourcePage', () => {
  const value = (raw: string) => classify(raw, { start: 0, end: raw.length });

  it('finds the page of a value as written in a policy', () => {
    expect(sourcePage(value("'unsafe-eval'"))?.slug).toBe('unsafe-eval');
    expect(sourcePage(value("'UNSAFE-EVAL'"))?.slug).toBe('unsafe-eval');
    expect(sourcePage(value("'nonce-r4nd0mR4nd0m'"))?.slug).toBe('nonce');
    expect(sourcePage(value("'sha384-AAAA'"))?.slug).toBe('hash');
    expect(sourcePage(value("'report-sha512'"))?.slug).toBe('report-hash');
    expect(sourcePage(value('https://cdn.example.com'))?.slug).toBe('host');
    expect(sourcePage(value('*.example.com'))?.slug).toBe('wildcard-host');
    expect(sourcePage(value('*'))?.slug).toBe('wildcard');
    expect(sourcePage(value('data:'))?.slug).toBe('data');
  });

  it('sends a scheme without its own page to the one about schemes', () => {
    expect(sourcePage(value('wss:'))?.slug).toBe('scheme');
  });

  it('has none for what is no source', () => {
    expect(sourcePage(value("'nonsense'"))).toBeUndefined();
  });
});
