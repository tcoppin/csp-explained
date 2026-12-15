import { describe, expect, it } from 'vitest';
import { pageInput } from './page.ts';
import { parse } from './parser.ts';

const META = `<meta http-equiv="Content-Security-Policy" content="img-src 'self'">`;
const page = (head: string, body = '<p>Hello</p>') => `<!doctype html><html><head><title>Shop</title>${head}</head><body>${body}</body></html>`;

/** What `parse` finds in a page's response: each policy's origin, whether it is report-only, and its text. */
const policies = (headers: [string, string][], html: string) =>
  parse(pageInput(headers, html).text).policies.map((p) => [p.origin, p.reportOnly, p.directives.map((d) => d.name).join(' ')]);

describe('pageInput', () => {
  it('reads the CSP headers, and only them', () => {
    const headers: [string, string][] = [
      ['content-type', 'text/html; charset=utf-8'],
      ['content-security-policy', "default-src 'self'; script-src 'self'"],
      ['Content-Security-Policy-Report-Only', "script-src 'none'"],
    ];
    expect(pageInput(headers, '')).toEqual({
      text: "content-security-policy: default-src 'self'; script-src 'self'\nContent-Security-Policy-Report-Only: script-src 'none'",
      ignoredMeta: 0,
    });
    expect(policies(headers, '')).toEqual([
      ['header', false, 'default-src script-src'],
      ['header', true, 'script-src'],
    ]);
  });

  it('keeps several policies in one header apart, as browsers do', () => {
    expect(policies([['content-security-policy', "script-src 'self', img-src 'self'"]], '')).toEqual([
      ['header', false, 'script-src'],
      ['header', false, 'img-src'],
    ]);
  });

  it('reads the <meta> tags of the <head>, with the headers', () => {
    const html = page(`<meta charset="utf-8">${META}<meta http-equiv='content-security-policy-report-only' content='script-src &apos;self&apos;'>`);
    const read = pageInput([['content-security-policy', "frame-ancestors 'none'"]], html);
    expect(read.ignoredMeta).toBe(0);
    expect(read.text.split('\n')).toEqual([
      "content-security-policy: frame-ancestors 'none'",
      META,
      "<meta http-equiv='content-security-policy-report-only' content='script-src &apos;self&apos;'>",
    ]);
    const parsed = parse(read.text).policies;
    expect(parsed.map((p) => [p.origin, p.reportOnly])).toEqual([
      ['header', false],
      ['meta', false],
      ['meta', true],
    ]);
    // Entities are decoded, as the browser does.
    expect(parsed[2]!.directives[0]!.values.map((v) => v.raw)).toEqual(["'self'"]);
  });

  it('reads a page without a <head> tag, whose <meta> comes before the content', () => {
    expect(policies([], `${META}<p>Hello</p>`)).toEqual([['meta', false, 'img-src']]);
  });

  it('counts the <meta> tags browsers ignore, outside the <head>', () => {
    const read = pageInput([], page('', `<p>A policy here does nothing</p>${META}`));
    expect(read).toEqual({ text: '', ignoredMeta: 1 });
    expect(pageInput([], `<html><head></head>${META}<body></body></html>`).ignoredMeta).toBe(1);
  });

  it("doesn't take for a tag what is only text: a comment, a script, a template, a <noscript>", () => {
    const head = [
      `<!-- ${META} -->`,
      `<script>document.head.insertAdjacentHTML('beforeend', '${META.replaceAll("'", "\\'")}');</script>`,
      `<template>${META}</template>`,
      `<noscript>${META}</noscript>`,
      `<style>/* ${META} */</style>`,
    ].join('');
    expect(pageInput([], page(head))).toEqual({ text: '', ignoredMeta: 0 });
    // The <meta> after them still counts.
    expect(policies([], page(`${head}${META}`))).toEqual([['meta', false, 'img-src']]);
  });

  it('reads a content holding ">" to its end', () => {
    const html = page(`<meta http-equiv="Content-Security-Policy" content="script-src 'self'; img-src a>b https://c.example">`);
    expect(parse(pageInput([], html).text).policies.map((p) => p.text)).toEqual(["script-src 'self'; img-src a>b https://c.example"]);
  });

  it('reads any page in time, even one written to stall it: tags, quotes, comments and elements never closed', () => {
    // `check --url` reads up to 5 MB of anyone's page. Before, 1 MB of "<script " took minutes.
    for (const unit of ['<script ', '<meta ', '<meta content="a', '<!--<meta ', '<title a>']) {
      const html = unit.repeat(1e6 / unit.length);
      const start = performance.now();
      parse(pageInput([], html).text);
      expect(performance.now() - start, unit).toBeLessThan(2000);
    }
  });

  it('never reads the text of the page as headers', () => {
    const article = page('', '<pre>\nContent-Security-Policy: script-src *\n</pre>');
    expect(pageInput([], article).text).toBe('');
    expect(parse(pageInput([], article).text).policies).toEqual([]);
  });

  it('ignores other <meta> tags, and what isn\'t HTML', () => {
    expect(pageInput([], page('<meta name="description" content="Content-Security-Policy">'))).toEqual({ text: '', ignoredMeta: 0 });
    expect(pageInput([['content-type', 'application/json']], '{"csp": "script-src *"}')).toEqual({ text: '', ignoredMeta: 0 });
  });
});
