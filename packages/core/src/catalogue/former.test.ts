import { describe, expect, it } from 'vitest';
import { parse } from '../csp/parser.ts';
import { loadContent, readContentFiles } from '../loader/index.ts';
import { formerAddresses } from './former.ts';
import type { Vendor } from './types.ts';

const tool: Vendor = {
  id: 'tool',
  name: 'Tool',
  category: 'analytics',
  website: 'https://tool.example',
  sources: ['https://docs.tool.example/csp'],
  lastVerified: '2026-12-08',
  confidence: 'verified',
  features: [{ id: 'tracking', label: 'Tracking', default: true, requirements: [{ type: 'connect', sources: ['https://{host}'], reason: 'r' }] }],
  former: [
    {
      id: 'old',
      label: 'Old addresses',
      requirements: [
        { type: 'script', sources: ['https://*.cdn.tool.example'], reason: 'r' },
        { type: 'connect', sources: ['https://collect.tool.example'], reason: 'r' },
      ],
    },
  ],
};

const found = (policy: string, vendors = [tool]) => formerAddresses(parse(policy), vendors).map((f) => [f.vendor.id, f.feature.id, f.values]);

describe('formerAddresses', () => {
  it('finds the values a former line covers, or that cover it, in any directive', () => {
    expect(found("script-src 'self' https://acme.cdn.tool.example; img-src *.cdn.tool.example https://collect.tool.example/x")).toEqual([
      ['tool', 'old', ['https://acme.cdn.tool.example', '*.cdn.tool.example', 'https://collect.tool.example/x']],
    ]);
    // A wildcard in the policy covers the former address.
    expect(found('connect-src https://*.tool.example')).toEqual([['tool', 'old', ['https://*.tool.example']]]);
  });

  it('lists each value once, across every policy', () => {
    expect(found('script-src https://a.cdn.tool.example, connect-src https://a.cdn.tool.example')).toEqual([['tool', 'old', ['https://a.cdn.tool.example']]]);
  });

  it('leaves out other addresses, wider sources, and directives browsers ignore', () => {
    expect(found("default-src 'self' https: * https://cdn.tool.example.org https://tool.example *.example")).toEqual([]);
    // A host without a wildcard covers only itself.
    expect(found('connect-src https://other.collect.tool.example')).toEqual([]);
    expect(found('script-src a.example; script-src https://a.cdn.tool.example; made-up-src https://a.cdn.tool.example')).toEqual([]);
  });

  it('finds nothing for tools without former addresses', () => {
    expect(found('script-src https://a.cdn.tool.example', [{ ...tool, former: undefined }])).toEqual([]);
  });

  it("knows Piwik PRO's addresses under piwik.pro, which its documentation replaced with the account's own domains", () => {
    const { vendors } = loadContent(readContentFiles(), 'en').bundle;
    const policy = "script-src 'self' https://acme.containers.piwik.pro; connect-src https://acme.piwik.pro https://analytics.example.com";
    expect(formerAddresses(parse(policy), vendors).map((f) => [f.vendor.id, f.values])).toEqual([
      ['piwik-pro', ['https://acme.containers.piwik.pro', 'https://acme.piwik.pro']],
    ]);
    // Its current lines are the account's own domains: nothing under piwik.pro.
    const piwik = vendors.find((v) => v.id === 'piwik-pro')!;
    expect(piwik.features.flatMap((f) => f.requirements.flatMap((r) => r.sources)).some((s) => s.includes('piwik.pro'))).toBe(false);
  });
});
