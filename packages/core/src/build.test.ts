import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { askedFor, baselinePolicy, buildPolicy, customContribution, groupPlaced, isValidSource, ownToolSelection, placedOutcome, siteContribution, siteHashesOf, vendorContribution, withHashes, type Contribution } from './build.ts';
import { parseVendor } from './loader/schema.ts';
import { parse } from './csp/parser.ts';
import { analyze } from './analysis.ts';

const SELF = 'https://shop.example.com';

const vendor = (id: string): Contribution => {
  const v = parseVendor(readFileSync(join(import.meta.dirname, '../../../catalogue/vendors', `${id}.yaml`), 'utf8'));
  return vendorContribution({ vendor: v, features: v.features.filter((f) => f.default) });
};

const directive = (text: string, name: string) => parse(text).policies[0]!.directives.find((d) => d.name === name);

describe('baselinePolicy', () => {
  it("adds the fallback for older browsers, which browsers with 'strict-dynamic' ignore", () => {
    const text = baselinePolicy('nonce', true);
    expect(directive(text, 'script-src')?.values.map((v) => v.raw)).toEqual(["'nonce-REPLACE_PER_PAGE'", "'strict-dynamic'", "'unsafe-inline'", 'https:']);
    expect(baselinePolicy('allowlist', true)).toBe(baselinePolicy('allowlist'));
  });

  it('parses cleanly in both modes', () => {
    for (const mode of ['allowlist', 'nonce'] as const) {
      const parsed = parse(baselinePolicy(mode));
      // The nonce placeholder is flagged once pasted back into the analyzer; the builder explains it itself.
      expect(parsed.issues.map((i) => i.code)).toEqual(mode === 'nonce' ? ['placeholder-nonce'] : []);
      expect(directive(baselinePolicy(mode), 'object-src')?.values.map((v) => v.raw)).toEqual(["'none'"]);
    }
    expect(directive(baselinePolicy('nonce'), 'script-src')?.values.map((v) => v.kind)).toEqual(['nonce', 'keyword']);
  });
});

describe('buildPolicy', () => {
  it('adds what tools need in dedicated directives and says who asked', () => {
    const built = buildPolicy(baselinePolicy('allowlist'), [vendor('hotjar')], SELF);
    expect(directive(built.text, 'default-src')?.values.map((v) => v.raw)).toEqual(["'self'"]);
    expect(built.text).toContain("connect-src 'self' https://*.hotjar.com https://*.hotjar.io wss://*.hotjar.com");
    expect(built.requirements.every((r) => r.result.verdict === 'blocked' && r.addedTo)).toBe(true);
    expect(askedFor(built, 'connect-src', 'wss://*.hotjar.com').map((r) => r.by.id)).toEqual(['hotjar']);
    expect(askedFor(built, 'default-src', "'self'")).toEqual([]);
    expect(built.introducedFindings.some((f) => f.id === 'script-unsafe-inline')).toBe(true);
  });

  it('adds a value once when several tools ask for it, and remembers both', () => {
    const built = buildPolicy(baselinePolicy('allowlist'), [siteContribution(['inline-styles']), vendor('hotjar')], SELF);
    expect(built.text.match(/style-src [^;]*/)![0].split(' ').filter((v) => v === "'unsafe-inline'")).toHaveLength(1);
    expect(askedFor(built, 'style-src', "'unsafe-inline'").map((r) => r.by.kind)).toEqual(['site', 'vendor']);
  });

  it('keeps what the starting policy already allows', () => {
    const built = buildPolicy("default-src 'self'; img-src 'self' data:", [siteContribution(['data-images'])], SELF);
    expect(built.changes).toEqual([]);
    expect(built.text).toBe("default-src 'self'; img-src 'self' data:");
    expect(built.requirements[0]!.result.verdict).toBe('allowed');
  });

  it('asks for the nonce rather than unsafe-inline with a nonce baseline', () => {
    const built = buildPolicy(baselinePolicy('nonce'), [siteContribution(['inline-scripts'])], SELF);
    expect(built.requirements[0]!.result.verdict).toBe('needs-nonce');
    expect(built.text).toBe(baselinePolicy('nonce'));
  });

  it('checks a Report-Only starting policy as if it decided', () => {
    const header = `Content-Security-Policy-Report-Only: ${baselinePolicy('nonce')}`;
    const built = buildPolicy(header, [siteContribution(['inline-scripts'])], SELF);
    expect(built.requirements[0]!.result.verdict).toBe('needs-nonce');

    const own = customContribution({ id: 'cdn', name: 'Our CDN', needs: [{ type: 'img', sources: ["'self'"] }] });
    const allowed = buildPolicy("Content-Security-Policy-Report-Only: default-src 'self'", [own], SELF).requirements[0]!;
    expect(allowed.result.verdict).toBe('allowed');
    expect(allowed.result.checks[0]?.match.matchedBy?.raw).toBe("'self'");
  });

  it('builds on the enforced policy of a pasted header set', () => {
    const built = buildPolicy(
      "Content-Security-Policy-Report-Only: default-src 'none'\nContent-Security-Policy: default-src 'self'",
      [siteContribution(['data-images'])],
      SELF,
    );
    expect(built.otherPolicies).toBe(1);
    expect(built.text).toBe("default-src 'self'; img-src 'self' data:");
  });

  it('returns nothing to build on for an empty text', () => {
    expect(buildPolicy('', [siteContribution(['eval'])]).text).toBe('');
  });
});

describe('own tools', () => {
  it('keeps only sources the browser understands', () => {
    expect(isValidSource('https://cdn.example.org')).toBe(true);
    expect(isValidSource("'self'")).toBe(true);
    expect(isValidSource('self')).toBe(false);
    expect(isValidSource('https://cdn.example.org/a.js?v=1')).toBe(false);
    expect(isValidSource("'nonce-abc'")).toBe(false);
    const c = customContribution({ id: 'cdn', name: 'Our CDN', needs: [{ type: 'img', sources: ['cdn.example.org', 'not a host'] }] });
    expect(c.requirements.map((r) => r.source)).toEqual(['cdn.example.org']);
    const built = buildPolicy(baselinePolicy('allowlist'), [c], SELF);
    expect(askedFor(built, 'img-src', 'cdn.example.org').map((r) => r.by.label)).toEqual(['Our CDN']);
  });
});

describe('buildPolicy with hashes', () => {
  const HASH = "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='";
  const STYLE_HASH = "'sha256-47DEQpj8HBSa+/TImW5JCeuQeRkm5NMpJWZG3hSuFU='";

  it('lists each inline block by its hash instead of allowing them all', () => {
    const built = buildPolicy(baselinePolicy('allowlist'), [siteContribution(['inline-scripts', 'inline-styles'], { 'inline-scripts': [HASH], 'inline-styles': [STYLE_HASH] })], SELF);
    expect(built.text).toContain(`script-src 'self' ${HASH}`);
    expect(built.text).toContain(`style-src 'self' ${STYLE_HASH}`);
    expect(built.text).not.toContain("'unsafe-inline'");
    expect(askedFor(built, 'script-src', HASH).map((r) => r.result.requirement.reason)).toEqual(['inline-scripts']);
  });

  it('asks nothing for a need whose hashes are still to come', () => {
    const built = buildPolicy(baselinePolicy('allowlist'), [siteContribution(['inline-scripts'], { 'inline-scripts': [] })], SELF);
    expect(built.requirements).toEqual([]);
  });

  it("adds a hash beside an existing 'unsafe-inline', which browsers then ignore", () => {
    const built = buildPolicy("script-src 'self' 'unsafe-inline'", [siteContribution(['inline-scripts'], { 'inline-scripts': [HASH] })], SELF);
    expect(built.text).toBe(`script-src 'self' 'unsafe-inline' ${HASH}`);
    expect(built.findings.some((f) => f.id === 'script-unsafe-inline')).toBe(false);
  });

  it("doesn't add 'unsafe-inline' for a tool once hashes make browsers ignore it", () => {
    const tool: Contribution = { by: { kind: 'custom', id: 'own-1', label: 'Tag' }, requirements: [{ type: 'inline-script', source: "'unsafe-inline'", reason: '' }] };
    const built = buildPolicy(baselinePolicy('allowlist'), [siteContribution(['inline-scripts'], { 'inline-scripts': [HASH] }), tool], SELF);
    expect(built.text).not.toContain("'unsafe-inline'");
    const placed = built.requirements.find((p) => p.by.id === 'own-1')!;
    expect(placed.result.verdict).toBe('needs-nonce');
    expect(placed.addedTo).toBeUndefined();
  });

  it("lists event handlers and style attributes by hash in their own rules, with 'unsafe-hashes'", () => {
    const built = buildPolicy(baselinePolicy('allowlist'), [siteContribution(['inline-handlers', 'style-attributes'], { 'inline-handlers': [HASH], 'style-attributes': [STYLE_HASH] })], SELF);
    expect(built.text).toContain(`script-src-attr 'unsafe-hashes' ${HASH}`);
    expect(built.text).toContain(`style-src-attr 'unsafe-hashes' ${STYLE_HASH}`);
    expect(built.text).not.toContain("'unsafe-inline'");
    expect(askedFor(built, 'script-src-attr', "'unsafe-hashes'").map((r) => r.result.requirement.reason)).toEqual(['inline-handlers']);
  });

  it('records changes from both passes on the same directive', () => {
    const tool: Contribution = { by: { kind: 'custom', id: 'own-1', label: 'CDN' }, requirements: [{ type: 'script', source: 'https://cdn.example.org', reason: '' }] };
    const built = buildPolicy(baselinePolicy('allowlist'), [siteContribution(['inline-scripts'], { 'inline-scripts': [HASH] }), tool], SELF);
    expect(built.text).toContain(`script-src 'self' ${HASH} https://cdn.example.org`);
    const change = built.changes.find((c) => c.directive === 'script-src')!;
    expect(change.created).toBe(true);
    expect(change.added).toEqual([HASH, 'https://cdn.example.org']);
    expect(change.before).toBeUndefined();
  });
});

describe('ownToolSelection', () => {
  const tool = { id: 'own-1', name: 'Our CDN', needs: [{ type: 'img' as const, sources: ['https://cdn.shop.example', 'self'] }, { type: 'font' as const, sources: ['nothing valid'] }] };

  it('checks a tool the catalogue doesn\'t know like one it does, with the addresses browsers understand', () => {
    const a = analyze("default-src 'self'", [ownToolSelection(tool)], SELF);
    expect(a.vendors[0]!.vendor.name).toBe('Our CDN');
    expect(a.vendors[0]!.verdict).toBe('blocked');
    expect(a.vendors[0]!.results.map((r) => r.requirement.source)).toEqual(['https://cdn.shop.example']);
    expect(a.patches[0]!.after).toBe("default-src 'self'; img-src 'self' https://cdn.shop.example");
  });
});

describe('siteHashesOf', () => {
  it('lists each hash under the need it answers, once, after those already listed', () => {
    const a = "'sha256-a='";
    const b = "'sha256-b='";
    const listed = { 'inline-scripts': [a] };
    expect(
      siteHashesOf(
        [
          { kind: 'script', source: a },
          { kind: 'script', source: b },
          { kind: 'handler', source: a },
          { kind: 'style-attr', source: b },
        ],
        listed,
      ),
    ).toEqual({ 'inline-scripts': [a, b], 'inline-handlers': [a], 'style-attributes': [b] });
    expect(listed).toEqual({ 'inline-scripts': [a] });
  });
});

describe('withHashes', () => {
  const HASH = "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='";

  it("adds the hashes beside 'unsafe-inline'", () => {
    const fixed = withHashes("default-src 'self' 'unsafe-inline'", [{ kind: 'script', source: HASH }], SELF);
    expect(fixed).toEqual({ text: `default-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' ${HASH}`, styleAttributes: false });
  });

  it('keeps style attributes working once styles are hashed', () => {
    const fixed = withHashes("style-src 'self' 'unsafe-inline'", [{ kind: 'style', source: HASH }], SELF);
    expect(fixed).toEqual({ text: `style-src 'self' 'unsafe-inline' ${HASH}; style-src-attr 'unsafe-inline'`, styleAttributes: true });
  });

  it("doesn't allow style attributes that were blocked", () => {
    expect(withHashes("style-src 'self'", [{ kind: 'style', source: HASH }], SELF).styleAttributes).toBe(false);
    expect(withHashes("default-src 'self'", [{ kind: 'style', source: HASH }], SELF).styleAttributes).toBe(false);
    expect(withHashes("style-src-attr 'none'; style-src 'self' 'unsafe-inline'", [{ kind: 'style', source: HASH }], SELF).styleAttributes).toBe(false);
  });

  it('keeps style attributes working when default-src allowed them', () => {
    const fixed = withHashes("default-src 'self' 'unsafe-inline'", [{ kind: 'style', source: HASH }], SELF);
    expect(fixed.text).toBe(`default-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' ${HASH}; style-src-attr 'unsafe-inline'`);
    expect(fixed.styleAttributes).toBe(true);
  });

  it('lists style attributes by hash instead of allowing them all, when they are listed too', () => {
    const fixed = withHashes("style-src 'self' 'unsafe-inline'", [{ kind: 'style', source: HASH }, { kind: 'style-attr', source: HASH }], SELF);
    expect(fixed).toEqual({ text: `style-src 'self' 'unsafe-inline' ${HASH}; style-src-attr 'unsafe-hashes' ${HASH}`, styleAttributes: false });
  });

  it("keeps <script> blocks on 'unsafe-inline' when only event handlers are listed", () => {
    const fixed = withHashes("script-src 'self' 'unsafe-inline'", [{ kind: 'handler', source: HASH }], SELF);
    expect(fixed.text).toBe(`script-src 'self' 'unsafe-inline'; script-src-attr 'unsafe-hashes' ${HASH}`);
  });

  it('leaves a policy alone when nothing restricts styles', () => {
    expect(withHashes("script-src 'self'", [{ kind: 'style', source: HASH }], SELF)).toEqual({ text: "script-src 'self'", styleAttributes: false });
  });

  it("doesn't allow style attributes that a report-only policy reports", () => {
    const fixed = withHashes("Content-Security-Policy-Report-Only: style-src 'self'", [{ kind: 'style', source: HASH }], SELF);
    expect(fixed.styleAttributes).toBe(false);
  });
});

describe('placedOutcome and groupPlaced', () => {
  const outcomes = (base: string, contributions: Contribution[]) => buildPolicy(base, contributions, SELF).requirements.map((p) => [p.result.requirement.source, placedOutcome(p)]);

  it('says where a value went, or what already allows it', () => {
    expect(outcomes("default-src 'self'", [siteContribution(['data-images'])])).toEqual([['data:', { kind: 'added', directive: 'img-src' }]]);
    expect(outcomes("default-src 'self'; img-src 'self' data:", [siteContribution(['data-images'])])).toEqual([['data:', { kind: 'allowed', source: 'data:' }]]);
    expect(outcomes("script-src 'self'", [siteContribution(['data-images'])])).toEqual([['data:', { kind: 'unrestricted' }]]);
  });

  it('says inline code needs the nonce, or a hash of its own when the policy lists hashes but no nonce', () => {
    expect(outcomes("script-src 'nonce-abcdefgh12345678' 'strict-dynamic'", [siteContribution(['inline-scripts'])])).toEqual([["'unsafe-inline'", { kind: 'needs-nonce' }]]);
    expect(outcomes("script-src 'self' 'sha256-abc='", [siteContribution(['inline-scripts'])])).toEqual([["'unsafe-inline'", { kind: 'needs-hash' }]]);
  });

  it('puts the addresses of one kind of resource with the same outcome on one line', () => {
    const built = buildPolicy(baselinePolicy('allowlist'), [vendor('hotjar')], SELF);
    const connect = groupPlaced(built.requirements).filter((g) => g.type === 'connect');
    expect(connect).toHaveLength(1);
    expect(connect[0]!.outcome).toEqual({ kind: 'added', directive: 'connect-src' });
    expect(connect[0]!.sources).toEqual([...new Set(connect[0]!.placed.map((p) => p.result.requirement.source))]);
    expect(connect[0]!.sources.length).toBeGreaterThan(1);
  });
});
