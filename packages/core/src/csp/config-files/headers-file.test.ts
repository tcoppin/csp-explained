import { describe, expect, it } from 'vitest';
import { readHeadersFile } from './headers-file.ts';

describe('reading a _headers file', () => {
  it('finds each path that sends or removes a policy', () => {
    const file = readHeadersFile(`# Every page
/*
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'self'; script-src 'self'

/embed/*
  ! Content-Security-Policy
  Content-Security-Policy: frame-ancestors https://partner.example

/*.jpg
  ! Content-Security-Policy

/static/*
  Cache-Control: max-age=31536000
`);
    expect(file.format).toBe('headers-file');
    expect(file.places.map((p) => [p.scope, p.line, p.headers.map((h) => [h.value, h.line])])).toEqual([
      [['/*'], 2, [["default-src 'self'; script-src 'self'", 4]]],
      [['/embed/*'], 6, [['frame-ancestors https://partner.example', 8]]],
      [['/*.jpg'], 10, []],
    ]);
    expect(file.notes).toEqual([
      { code: 'removed', line: 11, scope: ['/*.jpg'] },
      { code: 'several-rules', line: 6 },
    ]);
  });

  it('keeps two policy lines of one path as two policies', () => {
    const file = readHeadersFile(`/*\n\tContent-Security-Policy: default-src 'self'\n\tcontent-security-policy: script-src 'none'\n\tContent-Security-Policy-Report-Only: default-src 'none'\n`);
    expect(file.places[0]!.headers.map((h) => [h.reportOnly, h.value])).toEqual([
      [false, "default-src 'self'"],
      [false, "script-src 'none'"],
      [true, "default-src 'none'"],
    ]);
    expect(file.notes).toEqual([]);
  });
});
