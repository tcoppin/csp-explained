import { describe, expect, it } from 'vitest';
import { parse } from '../parser.ts';
import { LOCALES, translator } from '../../i18n/translator.ts';
import { CONFIG_FORMATS, CONFIG_NOTE_CODES, placeInput, readConfigFile } from './index.ts';

describe('reading a configuration file', () => {
  it('goes by the file name, then by what the file says', () => {
    const nginx = `server { add_header Content-Security-Policy "default-src 'self'"; }`;
    const apache = `Header set Content-Security-Policy "default-src 'self'"`;
    const headers = `/*\n  Content-Security-Policy: default-src 'self'\n`;
    const vercel = `{ "headers": [{ "source": "/", "headers": [{ "key": "Content-Security-Policy", "value": "default-src 'self'" }] }] }`;
    expect(readConfigFile(nginx, 'conf.d/site.conf')?.format).toBe('nginx');
    expect(readConfigFile(nginx)?.format).toBe('nginx');
    expect(readConfigFile(apache, 'site.conf')?.format).toBe('apache');
    expect(readConfigFile(apache, '/var/www/.htaccess')?.format).toBe('apache');
    expect(readConfigFile(headers, 'public/_headers')?.format).toBe('headers-file');
    expect(readConfigFile(headers)?.format).toBe('headers-file');
    expect(readConfigFile(vercel, 'vercel.json')?.format).toBe('vercel');
    expect(readConfigFile(vercel)?.format).toBe('vercel');
  });

  it("leaves policies, headers and HTML to parse()", () => {
    for (const text of [
      "default-src 'self'",
      "Content-Security-Policy: default-src 'self'\nX-Frame-Options: DENY",
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`,
      'HTTP/2 200\ncontent-security-policy: default-src *\n',
      '{ "unrelated": true }',
    ]) {
      expect(readConfigFile(text), text).toBeUndefined();
    }
    expect(readConfigFile('{}', 'package.json')).toBeUndefined();
  });

  it("gives each place's policies to parse() as headers", () => {
    const file = readConfigFile(`server {\n  add_header Content-Security-Policy "default-src 'self';\n    script-src 'self'" always;\n  add_header Content-Security-Policy-Report-Only "default-src 'none'";\n}`)!;
    const input = placeInput(file.places[0]!);
    expect(input).toBe("Content-Security-Policy: default-src 'self'; script-src 'self'\nContent-Security-Policy-Report-Only: default-src 'none'");
    const { policies } = parse(input);
    expect(policies.map((p) => [p.origin, p.reportOnly, p.directives.map((d) => d.name)])).toEqual([
      ['header', false, ['default-src', 'script-src']],
      ['header', true, ['default-src']],
    ]);
  });

  it('has words for each format and note, in every language', () => {
    for (const locale of LOCALES) {
      const t = translator(locale);
      const keys = [...CONFIG_FORMATS.map((f) => `config.formats.${f}`), ...CONFIG_NOTE_CODES.map((c) => `config.notes.${c}`), 'config.everywhere', 'config.noPolicy'];
      expect(keys.filter((k) => !t.has(k)), locale).toEqual([]);
    }
  });
});
