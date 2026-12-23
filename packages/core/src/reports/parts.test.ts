import { describe, expect, it } from 'vitest';
import { CORE_MESSAGES, translator } from '../i18n/index.ts';
import { pairParts, partsOf, type Parts } from './parts.ts';

const t = translator('en', CORE_MESSAGES.en);
const nginx = (script: string) => `server {
  server_name example.com;
  add_header Content-Security-Policy "script-src ${script}";
  location /admin/ {
    add_header Content-Security-Policy "script-src 'none'";
  }
}`;
const read = (text: string, file?: string): Parts => {
  const outcome = partsOf(text, file, t);
  if ('error' in outcome) throw new Error(outcome.error);
  return outcome.ok;
};

describe('partsOf', () => {
  it('reads a policy as one part, without a title', () => {
    expect(read("script-src 'self'", '-')).toEqual({ parts: [{ key: '', text: "script-src 'self'", notes: [] }] });
  });

  it("names each part of a server's configuration", () => {
    const { parts, config } = read(nginx("'self'"), 'site.conf');
    expect(config?.title).toBe('site.conf: nginx, 2 parts of the site');
    expect(parts.map((p) => p.title)).toEqual(['server example.com (line 1)', 'server example.com › location /admin/ (line 4)']);
  });
});

describe('pairParts', () => {
  it('compares the same part of two configurations, and a policy with each part', () => {
    const before = read(nginx("'self'"), 'a.conf');
    const after = read(nginx('https://a.example'), 'b.conf');
    expect(pairParts(before, after)).toHaveLength(2);
    expect(pairParts(read("script-src 'self'"), after).map((p) => p.title)).toEqual(after.parts.map((p) => p.title));
  });

  it('says when only one side has a part', () => {
    const both = read(nginx("'self'"), 'a.conf');
    const one: Parts = { ...both, parts: both.parts.slice(0, 1) };
    expect(pairParts(both, one)[1]).toMatchObject({ only: 'before', after: '' });
    expect(pairParts(one, both)[1]).toMatchObject({ only: 'after', before: '' });
  });
});
