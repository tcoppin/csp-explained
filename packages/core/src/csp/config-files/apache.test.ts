import { describe, expect, it } from 'vitest';
import { readApache } from './apache.ts';

describe('reading Apache', () => {
  it('finds each section that sends or removes a policy, after the sections around it', () => {
    const file = readApache(`Header always set Content-Security-Policy "default-src 'self'"
Header set X-Frame-Options DENY

<VirtualHost *:443>
    ServerName example.com
    <Location "/admin">
        Header always set Content-Security-Policy "default-src 'none'"
    </Location>
    <Directory "/var/www/legacy">
        Header always unset Content-Security-Policy
    </Directory>
    <Location "/blog">
        Header always append Content-Security-Policy "script-src 'self' https://cdn.example"
    </Location>
</VirtualHost>
`);
    expect(file.format).toBe('apache');
    expect(file.places.map((p) => [p.scope, p.line, p.headers.map((h) => h.value)])).toEqual([
      [[], 1, ["default-src 'self'"]],
      [['VirtualHost *:443', 'Location /admin'], 6, ["default-src 'none'"]],
      [['VirtualHost *:443', 'Directory /var/www/legacy'], 9, []],
      [['VirtualHost *:443', 'Location /blog'], 12, ["default-src 'self', script-src 'self' https://cdn.example"]],
    ]);
    expect(file.notes).toEqual([{ code: 'removed', line: 10, scope: ['VirtualHost *:443', 'Directory /var/www/legacy'] }]);
  });

  it('reads quotes, escapes and lines continued with a backslash', () => {
    const file = readApache(`Header set Content-Security-Policy "default-src 'self'; \\
    img-src 'self' data:; \\
    script-src 'self' \\"x\\""
Header add Content-Security-Policy-Report-Only 'default-src \\'none\\''
`);
    expect(file.places[0]!.headers.map((h) => [h.reportOnly, h.value.replace(/\s+/g, ' '), h.line])).toEqual([
      [false, `default-src 'self'; img-src 'self' data:; script-src 'self' "x"`, 1],
      [true, "default-src 'none'", 4],
    ]);
  });

  it('sends both tables, and add sends a second header where set replaces', () => {
    const file = readApache(`Header always set Content-Security-Policy "default-src 'self'"
Header set Content-Security-Policy "script-src 'none'"
Header add Content-Security-Policy "img-src 'none'"
Header set Content-Security-Policy "object-src 'none'"
Header setifempty Content-Security-Policy "frame-src 'none'"
`);
    expect(file.places[0]!.headers.map((h) => h.value)).toEqual(["default-src 'self'", "object-src 'none'"]);
  });

  it("merges a policy only once, where append adds it again", () => {
    const merge = readApache(`Header set Content-Security-Policy "default-src 'self'"\nHeader merge Content-Security-Policy "default-src 'self'"\nHeader merge Content-Security-Policy "img-src 'none'"\n`);
    expect(merge.places[0]!.headers.map((h) => h.value)).toEqual(["default-src 'self', img-src 'none'"]);
    const append = readApache(`Header set Content-Security-Policy "default-src 'self'"\nHeader append Content-Security-Policy "default-src 'self'"\n`);
    expect(append.places[0]!.headers.map((h) => h.value)).toEqual(["default-src 'self', default-src 'self'"]);
  });

  it('notes conditions, variables, includes and changes it does not apply', () => {
    const file = readApache(`Include conf/extra/security.conf
Header set Content-Security-Policy "default-src 'self' https://%{HTTP_HOST}e" env=HAS_CSP
Header edit Content-Security-Policy "'self'" "'none'"
Header set Content-Security-Policy-Report-Only "expr=%{REQUEST_URI}"
`);
    expect(file.notes.map((n) => [n.code, n.line])).toEqual([
      ['include', 1],
      ['conditional', 2],
      ['variable', 2],
      ['not-applied', 3],
      ['not-applied', 4],
    ]);
  });

  it('leaves out comments and other directives', () => {
    expect(readApache(`# Header set Content-Security-Policy "default-src *"\nHeader set X-Frame-Options DENY\n`).places).toEqual([]);
  });
});
