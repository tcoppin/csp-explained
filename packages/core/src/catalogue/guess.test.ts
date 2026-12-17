import { describe, expect, it } from 'vitest';
import { parse } from '../csp/parser.ts';
import { loadContent, readContentFiles } from '../loader/index.ts';
import { toolsInPolicy } from './guess.ts';

// The real catalogue: which tools share an address is what the guess is about.
const { vendors } = loadContent(readContentFiles(), 'en').bundle;
const guess = (policy: string) => toolsInPolicy(parse(policy), vendors).map((v) => v.id);

describe('toolsInPolicy', () => {
  it('finds the tools the analyzer example is set up for', () => {
    const example =
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://*.google-analytics.com";
    expect(guess(example)).toEqual(expect.arrayContaining(['google-tag-manager', 'google-fonts', 'google-analytics']));
    expect(guess(example)).toHaveLength(3);
  });

  it('names a tool from an address only it needs, even one address of several', () => {
    expect(guess("connect-src https://*.hotjar.com")).toEqual(['hotjar']);
    expect(guess("script-src https://js.stripe.com")).toEqual(['stripe']);
  });

  it('gives a shared address to the tool whose main address it is, with the fewest others', () => {
    // Google Analytics and Google Ads load from www.googletagmanager.com too, but need more.
    expect(guess("script-src https://www.googletagmanager.com")).toEqual(['google-tag-manager']);
    // Google Tag Manager needs www.google.com too, but it isn't its main address.
    expect(guess("script-src https://www.google.com https://www.gstatic.com")).toEqual(['recaptcha']);
  });

  it("names none when the address can't tell the tools apart", () => {
    // Fourteen libraries are served from jsDelivr alone.
    expect(guess("script-src https://cdn.jsdelivr.net")).toEqual([]);
    expect(guess("script-src https://*.google.com")).toEqual([]);
    expect(guess("script-src 'self' https://shop.example.com 'unsafe-inline'; img-src https: data:")).toEqual([]);
  });

  it('leaves out rules browsers ignore', () => {
    expect(guess("script-src 'self'; script-src https://static.hotjar.com; not-a-rule https://static.hotjar.com")).toEqual([]);
  });
});
