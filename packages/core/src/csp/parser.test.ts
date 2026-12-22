import { describe, expect, it } from 'vitest';
import { distinctIssues, hashFits, issueLevel, issuesAt, parse } from './parser.ts';
import { DIRECTIVES } from './directives.ts';

const codes = (input: string) => parse(input).issues.map((i) => i.code);

describe('parse', () => {
  it("flags 'strict-dynamic' without a nonce or hash: no script could run", () => {
    expect(codes("script-src 'strict-dynamic' https:")).toContain('strict-dynamic-without-nonce');
    expect(codes("default-src 'self' 'strict-dynamic'")).toContain('strict-dynamic-without-nonce');
    expect(codes("script-src 'nonce-r4nd0m' 'strict-dynamic'")).not.toContain('strict-dynamic-without-nonce');
    expect(codes("script-src 'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng=' 'strict-dynamic'")).not.toContain(
      'strict-dynamic-without-nonce',
    );
    // default-src doesn't decide for scripts when script-src is there.
    expect(codes("default-src 'strict-dynamic'; script-src 'nonce-r4nd0m'")).not.toContain('strict-dynamic-without-nonce');
  });

  it("flags the builder's nonce placeholder left in place", () => {
    expect(codes("script-src 'nonce-REPLACE_PER_PAGE' 'strict-dynamic'")).toEqual(['placeholder-nonce']);
  });

  it('flags hashes whose length does not fit their algorithm', () => {
    expect(codes("script-src 'sha256-abc'")).toEqual(['hash-length']);
    expect(codes("script-src 'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='")).toEqual([]);
    // Without padding, and in base64url, the length is the same.
    expect(codes("script-src 'sha256-qznLcsROx4GACP2dm0UCKCzCG-HiZ1guq6ZZDob_Tng'")).toEqual([]);
    expect(codes(`style-src 'sha384-${'A'.repeat(64)}' 'sha512-${'A'.repeat(86)}=='`)).toEqual([]);
  });

  it('tells a hash of the right length, with or without its quotes', () => {
    expect(hashFits("'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='")).toBe(true);
    expect(hashFits('SHA256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng')).toBe(true);
    expect(hashFits("'sha256-abc'")).toBe(false);
    expect(hashFits(`'sha384-${'A'.repeat(43)}='`)).toBe(false);
    expect(hashFits("'md5-abc'")).toBe(false);
  });

  it("flags a domain name whose encoded form (xn--) isn't valid, and keeps the valid ones quiet", () => {
    for (const value of ['https://xn--a.example', 'xn--zz.example', 'https://cdn.xn--.example', '*.xn--a.example:443/x']) {
      expect(codes(`script-src ${value}`), value).toEqual(['invalid-idn']);
    }
    for (const value of ['https://xn--bcher-kva.example', 'xn--mnchen-3ya.de', 'https://xn--ls8h.example', 'https://example.com']) {
      expect(codes(`script-src ${value}`), value).toEqual([]);
    }
    const [issue] = parse("img-src 'self' https://xn--a.example").issues;
    expect(issue).toMatchObject({ directive: 'img-src', value: 'https://xn--a.example' });
    expect(issueLevel(issue!)).toBe('check');
  });

  it('flags directives a Report-Only policy ignores', () => {
    const p = parse('Content-Security-Policy-Report-Only: default-src https:; sandbox allow-scripts; upgrade-insecure-requests');
    expect(p.issues.filter((i) => i.code === 'ignored-in-report-only').map((i) => i.directive)).toEqual(['sandbox', 'upgrade-insecure-requests']);
    expect(codes('Content-Security-Policy: default-src https:; upgrade-insecure-requests')).toEqual([]);
  });

  it("treats keywords other than 'self' and 'none' as invalid in frame-ancestors", () => {
    const p = parse("frame-ancestors 'self' 'unsafe-inline' https://partner.example");
    expect(p.policies[0]!.directives[0]!.values.map((v) => v.kind)).toEqual(['keyword', 'invalid', 'host']);
    expect(p.issues.map((i) => [i.code, i.value])).toEqual([['invalid-source', "'unsafe-inline'"]]);
  });

  it('parses a bare policy into directives and classified sources', () => {
    const { policies } = parse("default-src 'self'; script-src 'self' https://cdn.example.com 'nonce-abc123' 'sha256-AAAA'; img-src data: *");
    expect(policies).toHaveLength(1);
    const [p] = policies;
    expect(p!.origin).toBe('raw');
    expect(p!.directives.map((d) => d.name)).toEqual(['default-src', 'script-src', 'img-src']);
    expect(p!.directives[1]!.values.map((v) => v.kind)).toEqual(['keyword', 'host', 'nonce', 'hash']);
    expect(p!.directives[2]!.values.map((v) => v.kind)).toEqual(['scheme', 'host']);
    expect(p!.directives[1]!.values[1]!.host).toEqual({ scheme: 'https', host: 'cdn.example.com' });
  });

  it('keeps spans pointing into the policy text', () => {
    const { policies } = parse("  script-src   'self'  ;img-src https://a.example.com:8080/x/");
    const p = policies[0]!;
    for (const d of p.directives) {
      expect(p.text.slice(d.nameSpan.start, d.nameSpan.end)).toBe(d.name);
      for (const v of d.values) expect(p.text.slice(v.span.start, v.span.end)).toBe(v.raw);
    }
    expect(p.directives[1]!.values[0]!.host).toEqual({ scheme: 'https', host: 'a.example.com', port: '8080', path: '/x/' });
  });

  it('reads an address without the query or fragment browsers ignore after its path, and says so', () => {
    for (const end of ['?token=1', '?', '#x', '?t=1#x', '#x?t', '?a=/b']) {
      const p = parse(`script-src https://cdn.example.com/a.js${end}`);
      const value = p.policies[0]!.directives[0]!.values[0]!;
      expect(value.host, end).toEqual({ scheme: 'https', host: 'cdn.example.com', path: '/a.js' });
      expect(p.issues.map((i) => [i.code, i.value]), end).toEqual([['ignored-query', value.raw]]);
    }
    expect(codes('frame-ancestors https://partner.example/?t=1')).toEqual(['ignored-query']);
    // Addresses of reports take a query.
    expect(codes('report-uri /csp?source=web')).not.toContain('ignored-query');
  });

  it('keeps an address with a query or fragment but no path invalid, as Chromium and WebKit do', () => {
    for (const value of ['https://cdn.example.com?t=1', 'https://cdn.example.com#x', 'https://cdn.example.com?a=/b.js', 'cdn.example.com?t=1', '*?t', 'https:?t']) {
      expect(codes(`script-src ${value}`), value).toEqual(['invalid-source']);
    }
  });

  it('lowercases directive names and keywords', () => {
    const d = parse("SCRIPT-SRC 'SELF'").policies[0]!.directives[0]!;
    expect(d.name).toBe('script-src');
    expect(d.values[0]!.value).toBe("'self'");
  });

  it('knows every keyword of the CSP Level 3 grammar', () => {
    const keywords = [
      "'self'", "'unsafe-inline'", "'unsafe-eval'", "'strict-dynamic'", "'unsafe-hashes'", "'report-sample'",
      "'unsafe-allow-redirects'", "'wasm-unsafe-eval'", "'trusted-types-eval'", "'report-sha256'", "'report-sha384'",
      "'report-sha512'", "'unsafe-webtransport-hashes'",
    ];
    const d = parse(`connect-src ${keywords.join(' ')}`).policies[0]!.directives[0]!;
    expect(d.values.map((v) => v.kind)).toEqual(keywords.map(() => 'keyword'));
  });

  it('reads header lines and report-only policies from curl output', () => {
    const { policies } = parse(
      [
        'HTTP/2 200',
        'content-type: text/html',
        "Content-Security-Policy: default-src 'self'",
        'content-security-policy-report-only: script-src https:; report-uri /csp',
      ].join('\n'),
    );
    expect(policies.map((p) => [p.origin, p.reportOnly])).toEqual([
      ['header', false],
      ['header', true],
    ]);
  });

  it('reads a header whose policy goes on over the next lines, as documentation and wrapped copies write it', () => {
    const wrapped = "Content-Security-Policy: default-src 'self';\n  script-src 'self' 'unsafe-inline' https://unpkg.com;\nimg-src *";
    for (const input of [wrapped, wrapped.replace(/\n/g, '\r\n'), `HTTP/2 200\n${wrapped}\ncontent-type: text/html\n\n<!doctype html>`]) {
      const { policies } = parse(input);
      expect(policies, input).toHaveLength(1);
      expect(policies[0]!.directives.map((d) => d.name), input).toEqual(['default-src', 'script-src', 'img-src']);
      // The text is what was written, so it can still be found in the input.
      expect(input.replace(/\r/g, '')).toContain(policies[0]!.text.replace(/\r/g, ''));
    }
    // A directive written with a colon is still the policy's, not another header.
    expect(parse("Content-Security-Policy: default-src 'self';\nscript-src: 'self'").policies[0]!.directives).toHaveLength(2);
  });

  it('ends a header at the next header, a blank line, a tag or an error message', () => {
    const ends = [
      'content-type: text/html',
      '',
      `<meta http-equiv="Content-Security-Policy" content="img-src 'self'">`,
      `Refused to load the script because it violates the following Content Security Policy directive: "script-src 'self'".`,
    ];
    for (const end of ends) {
      const { policies } = parse(`Content-Security-Policy: script-src 'self'\n${end}\nimg-src *`);
      expect(policies[0]!.text, end).toBe("script-src 'self'");
    }
  });

  it('splits comma separated policies', () => {
    expect(parse("default-src 'self', img-src *").policies).toHaveLength(2);
  });

  it('extracts policies from meta tags and flags directives ignored there', () => {
    const html = `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; frame-ancestors 'none'"></head>`;
    const result = parse(html);
    expect(result.policies[0]!.origin).toBe('meta');
    expect(result.issues.map((i) => [i.code, i.directive])).toContainEqual(['ignored-in-meta', 'frame-ancestors']);
  });

  it('decodes HTML entities in meta content', () => {
    const html = `<meta content="script-src &#39;self&#39;" http-equiv="content-security-policy">`;
    expect(parse(html).policies[0]!.directives[0]!.values[0]!.kind).toBe('keyword');
  });

  it('decodes every way HTML writes a quote: named, decimal and hexadecimal, once', () => {
    const meta = (content: string) => parse(`<meta http-equiv="Content-Security-Policy" content="${content}">`).policies.map((p) => p.text);
    expect(meta('script-src &#x27;self&#x27; &#X27;nonce-abc&#x0027; &apos;unsafe-eval&#39;')).toEqual(["script-src 'self' 'nonce-abc' 'unsafe-eval'"]);
    expect(meta('img-src &#34;a&#x22; &quot;b&quot; c&amp;d')).toEqual(['img-src "a" "b" c&d']);
    // Decoded once, as a browser does: "&amp;quot;" is the text "&quot;".
    expect(meta('img-src a&amp;quot;b')).toEqual(['img-src a&quot;b']);
  });

  it('reads a content holding ">" to its end, in either quotes', () => {
    const policy = "script-src 'self'; img-src a>b https://c.example";
    expect(parse(`<meta http-equiv="Content-Security-Policy" content="${policy}">`).policies.map((p) => p.text)).toEqual([policy]);
    expect(parse(`<meta content='img-src x>y' http-equiv='Content-Security-Policy'>`).policies.map((p) => p.text)).toEqual(['img-src x>y']);
  });

  it("doesn't read a tag in a comment: browsers don't", () => {
    const input = `<!-- <meta http-equiv="Content-Security-Policy" content="script-src *"> -->\n<meta http-equiv="Content-Security-Policy" content="script-src 'self'">`;
    expect(parse(input).policies.map((p) => p.text)).toEqual(["script-src 'self'"]);
    expect(parse(`<!--\n<meta http-equiv="Content-Security-Policy" content="script-src *">\n-->`).policies.map((p) => p.origin)).not.toContain('meta');
  });

  it('reports common mistakes', () => {
    expect(codes('script-src self')).toContain('missing-quotes');
    expect(codes("script-src 'self'; script-src *")).toContain('duplicate-directive');
    expect(codes("scirpt-src 'self'")).toContain('unknown-directive');
    expect(codes('report-uri /csp')).toContain('deprecated-directive');
    expect(codes("img-src 'none' https:")).toContain('none-with-other-sources');
    expect(codes("script-src 'unsafe-inlin'")).toContain('invalid-source');
    expect(codes('')).toContain('empty-input');
  });

  it('recognises a console error message instead of reading it as a policy', () => {
    const errors = {
      chrome: `Refused to load the script 'https://cdn.vendor.example/tag.js' because it violates the following Content Security Policy directive: "script-src 'self' https://www.googletagmanager.com".`,
      // Copied from a console or a page that wrapped the message onto two lines.
      wrapped: `Refused to load the script 'https://cdn.vendor.example/tag.js' because it violates the following\nContent Security Policy directive: "script-src 'self'".`,
      firefox: `Content-Security-Policy: The page’s settings blocked the loading of a resource (script-src-elem) at https://cdn.vendor.example/tag.js because it violates the following directive: “script-src 'self'”`,
      safari: `Refused to load https://cdn.vendor.example/tag.js because it does not appear in the script-src directive of the Content Security Policy.`,
      // Report-only: Chrome's wording for frames and forms, and Firefox's.
      chromeReportOnly: `Framing 'https://cdn.vendor.example/' violates the following report-only Content Security Policy directive: "script-src 'self'". The violation has been logged, but no further action has been taken.`,
      firefoxReportOnly: `Content-Security-Policy: The page’s settings observed the loading of a resource (script-src-elem) at https://cdn.vendor.example/tag.js because it violates the following directive: “script-src 'self'”. A CSP report is being sent.`,
    };
    for (const [browser, message] of Object.entries(errors)) {
      const result = parse(message);
      expect(result.policies, browser).toEqual([]);
      expect(result.issues.find((i) => i.code === 'violation-message')?.directive, browser).toMatch(/^script-src/);
    }
  });

  it('recognises a Trusted Types message pasted with the code that caused it, instead of reading the code as a policy', () => {
    const result = parse(`s.src = "https://cdn.vendor.example/tag.js";\nVM309:2 This document requires 'TrustedScriptURL' assignment. The action has been blocked.`);
    expect(result.policies).toEqual([]);
    expect(result.issues.map((i) => i.code)).toContain('violation-message');
  });

  it("recognises the find-my-csp snippet's answer when a page has no policy", () => {
    const result = parse('No Content-Security-Policy found on https://www.example.com/');
    expect(result.policies).toEqual([]);
    expect(result.issues.map((i) => i.code)).toEqual(['empty-input', 'no-policy-found']);
  });

  it('finds no policy in response headers without a CSP header, instead of splitting them at their commas', () => {
    const redirect = [
      'HTTP/2 301',
      'date: Wed, 02 Dec 2026 12:00:00 GMT',
      'location: https://example.com/',
      'strict-transport-security: max-age=31536000; includeSubDomains; preload',
      'accept-ch: Sec-CH-UA, Sec-CH-UA-Platform, DPR',
      'nel: {"success_fraction":0.0,"max_age":604800}',
    ].join('\r\n');
    for (const input of [redirect, redirect.split('\r\n').slice(1).join('\n')]) {
      const result = parse(input);
      expect(result.policies).toEqual([]);
      expect(result.issues.map((i) => i.code)).toEqual(['empty-input', 'no-policy-found']);
    }
  });

  it('finds no policy in HTML without a CSP <meta> tag, instead of reading the HTML as one', () => {
    for (const input of ['<!doctype html>\n<html><head><title>Shop</title></head><body><p>Hi, there</p></body></html>', '<html></html>', '  <div>x</div>', '<meta http-equiv="refresh" content="0; url=/a">']) {
      const result = parse(input);
      expect(result.policies, input).toEqual([]);
      expect(result.issues.map((i) => i.code), input).toEqual(['empty-input', 'no-policy-found', 'html-without-policy']);
    }
    // With a policy, it is read as before; a policy starting with a word isn't HTML.
    expect(parse(`<html><head><meta http-equiv="Content-Security-Policy" content="img-src 'self'"></head></html>`).policies).toHaveLength(1);
    expect(parse("img-src 'self' <x>").policies).toHaveLength(1);
  });

  it("reads curl -v's output: the response's headers, not the request's", () => {
    const verbose = (header: string) =>
      `* Connected to example.com (93.184.215.14) port 443\n> GET / HTTP/2\n> Host: example.com\n> Accept: */*\n>\n< HTTP/2 200\n< content-type: text/html\n${header}< x-frame-options: DENY\n<\n<!doctype html>\n<html></html>`;
    const read = parse(verbose("< content-security-policy: default-src 'self'; script-src 'self' https://a.example\n"));
    expect(read.policies.map((p) => [p.origin, p.text])).toEqual([['header', "default-src 'self'; script-src 'self' https://a.example"]]);
    expect(read.issues).toEqual([]);
    expect(parse(verbose('')).issues.map((i) => i.code)).toEqual(['empty-input', 'no-policy-found']);
  });

  it('reads a header whose name and value are on separate lines, as some tools copy them', () => {
    for (const [input, reportOnly] of [
      ["Content-Security-Policy\ndefault-src 'self'; img-src *", false],
      ["content-security-policy-report-only\n\tdefault-src 'self';\n\timg-src *", true],
    ] as const) {
      expect(parse(input).policies.map((p) => [p.origin, p.reportOnly, p.text.replace(/\s+/g, ' ')])).toEqual([['header', reportOnly, "default-src 'self'; img-src *"]]);
    }
  });

  it('reads the policy in a line of nginx or Apache configuration', () => {
    const read = (input: string) => parse(input).policies.map((p) => [p.origin, p.reportOnly, p.text]);
    expect(read(`add_header Content-Security-Policy "default-src 'self'; img-src https://a.example" always;`)).toEqual([['header', false, "default-src 'self'; img-src https://a.example"]]);
    expect(read(`    add_header Content-Security-Policy-Report-Only 'default-src \\'self\\'';`)).toEqual([['header', true, "default-src 'self'"]]);
    expect(read(`Header always set Content-Security-Policy "default-src 'self'; img-src \\"x\\""`)).toEqual([['header', false, `default-src 'self'; img-src "x"`]]);
    expect(read(`Header set Content-Security-Policy "default-src 'self'"\nHeader add Content-Security-Policy "img-src *"`)).toEqual([
      ['header', false, "default-src 'self'"],
      ['header', false, 'img-src *'],
    ]);
    // Another header in the configuration is no policy.
    expect(parse(`add_header X-Frame-Options "DENY" always;`).issues.map((i) => i.code)).toEqual(['empty-input', 'no-policy-found']);
  });

  it('still reads the policy in response headers', () => {
    const result = parse("HTTP/2 200\r\ncache-control: no-cache, private\r\ncontent-security-policy: script-src 'self'\r\n");
    expect(result.policies).toHaveLength(1);
    expect(result.policies[0]!.origin).toBe('header');
  });

  it('still reads a bare policy written over several lines', () => {
    expect(parse("default-src 'self';\nscript-src 'self' https://cdn.example").policies[0]!.directives).toHaveLength(2);
    expect(parse("default-src 'self'").policies).toHaveLength(1);
    expect(parse("default-src: 'self';\nscript-src: 'self'").policies).toHaveLength(1);
  });

  it('still reads a policy pasted together with an error message', () => {
    const result = parse(`Content-Security-Policy: script-src 'self'\nRefused to load the script because it violates the following Content Security Policy directive: "script-src 'self'".`);
    expect(result.policies).toHaveLength(1);
    expect(result.issues.map((i) => i.code)).not.toContain('violation-message');
  });

  it('marks the second occurrence of a directive as duplicate', () => {
    const ds = parse("script-src 'self'; script-src *").policies[0]!.directives;
    expect(ds.map((d) => d.duplicate)).toEqual([false, true]);
  });

  it('gives each directive and value only its own issues', () => {
    const { policies, issues } = parse('script-src a; script-src b; script-src self');
    const [first, second, third] = policies[0]!.directives;
    expect(issuesAt(issues, 0, first!)).toEqual([]);
    expect(issuesAt(issues, 0, second!).map((i) => i.code)).toEqual(['duplicate-directive']);
    expect(issuesAt(issues, 0, third!).map((i) => i.code)).toEqual(['duplicate-directive']);
    expect(issuesAt(issues, 0, third!, third!.values[0]).map((i) => i.code)).toEqual(['missing-quotes']);
    expect(issuesAt(issues, 1, second!)).toEqual([]);
  });

  it('lists each kind of mistake once', () => {
    const { issues } = parse('script-src a; script-src b; script-src self, img-src self');
    expect(distinctIssues(issues).map((i) => `${i.code} ${i.directive} ${i.value ?? ''}`.trim())).toEqual([
      'duplicate-directive script-src',
      'missing-quotes script-src self',
      'missing-quotes img-src self',
    ]);
  });

  it('accepts a host written with a trailing dot', () => {
    const d = parse('img-src example.com. https://*.cdn.example.net.:443/').policies[0]!.directives[0]!;
    expect(d.values.map((v) => v.kind)).toEqual(['host', 'host']);
    expect(d.values[1]!.host).toEqual({ scheme: 'https', host: '*.cdn.example.net.', port: '443', path: '/' });
  });

  it('treats values of non source-list directives as tokens', () => {
    const d = parse('sandbox allow-scripts allow-forms').policies[0]!.directives[0]!;
    expect(d.values.every((v) => v.kind === 'token')).toBe(true);
  });
});

describe('issueLevel', () => {
  it('makes report-uri a note: outdated, but some browsers only report through it', () => {
    expect(issueLevel({ code: 'deprecated-directive', directive: 'report-uri' })).toBe('note');
    expect(issueLevel({ code: 'deprecated-directive', directive: 'plugin-types' })).toBe('check');
    expect(issueLevel({ code: 'unknown-directive', directive: 'foo-src' })).toBe('check');
  });

  it('takes it from the directive: of the deprecated ones, only report-uri is still needed', () => {
    const deprecated = [...DIRECTIVES.values()].filter((d) => d.deprecated);
    expect(deprecated.filter((d) => d.stillNeeded).map((d) => d.name)).toEqual(['report-uri']);
    expect(deprecated.filter((d) => !d.stillNeeded).map((d) => d.name).sort()).toEqual(['block-all-mixed-content', 'navigate-to', 'plugin-types', 'prefetch-src', 'require-sri-for']);
  });
});
