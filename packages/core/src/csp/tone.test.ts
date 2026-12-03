import { describe, expect, it } from 'vitest';
import { classify, parse } from './parser.ts';
import { skipReason, sourceTone, sourceToneIn } from './tone.ts';

const tone = (raw: string) => sourceTone(classify(raw, { start: 0, end: raw.length }));

describe('sourceTone', () => {
  it("calls 'unsafe-' keywords risky, except the one that does nothing", () => {
    expect(tone("'unsafe-inline'")).toBe('unsafe');
    expect(tone("'unsafe-webtransport-hashes'")).toBe('unsafe');
    expect(tone("'unsafe-allow-redirects'")).toBe('keyword');
  });

  it('calls any host, a whole scheme and a domain that changed owner risky', () => {
    expect([tone('*'), tone('https:'), tone('http:'), tone('https://polyfill.io')]).toEqual(['unsafe', 'unsafe', 'unsafe', 'unsafe']);
    expect([tone('https://cdn.example.com'), tone('data:'), tone("'nonce-abc123'"), tone("'sha256-abc='")]).toEqual(['host', 'scheme', 'nonce', 'nonce']);
  });
});

describe('sourceToneIn', () => {
  const tones = (text: string) => parse(text).policies[0]!.directives.map((d) => d.values.map((v) => `${v.raw}=${sourceToneIn(d, v)}`));

  it("marks what browsers skip next to 'strict-dynamic' or a nonce as ignored, instead of risky", () => {
    expect(tones("script-src 'nonce-abc123' 'strict-dynamic' https: 'unsafe-inline'")[0]).toEqual([
      "'nonce-abc123'=nonce",
      "'strict-dynamic'=keyword",
      'https:=ignored',
      "'unsafe-inline'=ignored",
    ]);
    expect(tones("style-src 'self' 'nonce-abc123' 'unsafe-inline'")[0]).toContain("'unsafe-inline'=ignored");
  });

  it('keeps the risk where browsers apply the value', () => {
    expect(tones("script-src 'self' 'unsafe-inline' https:")[0]).toEqual(["'self'=keyword", "'unsafe-inline'=unsafe", 'https:=unsafe']);
    // default-src still applies https: to images and the rest.
    expect(tones("default-src 'nonce-abc123' 'strict-dynamic' https:")[0]).toContain('https:=unsafe');
  });
});

describe('skipReason', () => {
  const at = (text: string, directive: string, value: string) => {
    const policy = parse(text).policies[0]!;
    const d = policy.directives.find((x) => x.name === directive)!;
    return skipReason(policy, d, d.values.find((v) => v.raw === value)!);
  };
  const STRICT = "script-src 'nonce-abc123' 'strict-dynamic' https: 'unsafe-inline'";

  it("skips hosts, schemes and 'unsafe-inline' next to 'strict-dynamic'", () => {
    expect(at(STRICT, 'script-src', 'https:')).toEqual({ because: 'strict-dynamic', forScripts: false });
    expect(at(STRICT, 'script-src', "'unsafe-inline'")).toEqual({ because: 'strict-dynamic', forScripts: false });
    expect(at(STRICT, 'script-src', "'nonce-abc123'")).toBeUndefined();
  });

  it("skips 'unsafe-inline' next to a nonce or a hash, for scripts and styles", () => {
    expect(at("script-src 'self' 'nonce-abc123' 'unsafe-inline'", 'script-src', "'unsafe-inline'")?.because).toBe('unsafe-inline');
    expect(at("style-src 'sha256-abc=' 'unsafe-inline'", 'style-src', "'unsafe-inline'")?.because).toBe('unsafe-inline');
    expect(at("script-src 'self' 'unsafe-inline'", 'script-src', "'unsafe-inline'")).toBeUndefined();
  });

  it('in default-src, only for scripts, and only when scripts use that rule', () => {
    const text = "default-src 'nonce-abc123' 'strict-dynamic' https:";
    expect(at(text, 'default-src', 'https:')).toEqual({ because: 'strict-dynamic', forScripts: true });
    expect(at(`${text}; script-src 'self'`, 'default-src', 'https:')).toBeUndefined();
  });
});
