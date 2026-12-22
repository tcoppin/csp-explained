import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { translator } from '../i18n/translator.ts';
import { analyze } from '../analysis.ts';
import { parseVendor } from '../loader/schema.ts';
import { CHANGED_HANDS } from '../csp/changed-hands.ts';
import { parse } from '../csp/parser.ts';
import { evaluateSecurity, findingKey, type SecurityFinding } from '../csp/security.ts';
import { deploySnippet, developerReport, headersBesideMeta, metaBesideHeaders, policyDiff, TARGETS } from './developer.ts';
import { findingText, isSyntaxFinding, risksToCheck, riskText, securityReport, suggestsStrictPolicy, summaryLine, toolNote } from './security.ts';
import { itRequest, itReview } from './simple.ts';

const t = translator('en');

const vendor = (id: string) => parseVendor(readFileSync(join(import.meta.dirname, '../../../../catalogue/vendors', `${id}.yaml`), 'utf8'));
const abTasty = vendor('ab-tasty');
const tag = abTasty.features.filter((f) => f.id === 'tag');
const POLICY = "default-src 'self'; script-src 'self'; img-src 'self' data:; object-src 'none'";

describe('analyze', () => {
  it('checks vendors, builds patches and flags what the patch introduces', () => {
    const a = analyze(POLICY, [{ vendor: abTasty, features: tag }], 'https://shop.example.com');
    expect(a.vendors[0]!.verdict).toBe('blocked');
    expect(a.patches[0]!.after).toContain("script-src 'self' *.abtasty.com 'unsafe-inline'");
    expect(a.introducedFindings.some((f) => f.id === 'script-unsafe-inline')).toBe(true);
  });

  it('keeps each patched policy whole, even a <meta> policy containing a comma', () => {
    // A comma doesn't separate policies in <meta>: a.example, is one (invalid) source.
    const html = `<meta http-equiv="Content-Security-Policy" content="img-src a.example, b.example; script-src 'self'">`;
    const a = analyze(`Content-Security-Policy-Report-Only: script-src 'self'\n${html}`, [{ vendor: abTasty, features: tag }]);
    // The report-only policy is patched too, so it stops reporting the tool.
    expect(a.patches.map((p) => p.policyIndex)).toEqual([0, 1]);
    expect(a.introducedFindings.some((f) => f.policyIndex === 1)).toBe(true);
    expect(a.introducedFindings.every((f) => f.reportOnly === (f.policyIndex === 0))).toBe(true);
  });
});

describe('isSyntaxFinding', () => {
  it("tells the evaluator's findings about how the policy is written, which the parser's issues already say", () => {
    const a = analyze("default-src 'self'; scritp-src https://a.example; script-src 'unsafe-inline'", []);
    expect(a.parsed.issues.map((i) => i.code)).toContain('unknown-directive');
    expect(a.findings.filter(isSyntaxFinding).map((f) => f.id)).toEqual(['unknown-directive']);
    expect(a.findings.some((f) => !isSyntaxFinding(f) && f.id === 'script-unsafe-inline')).toBe(true);
  });
});

describe('itReview', () => {
  const risky = analyze("script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'", [], 'https://shop.example.com');

  it('asks the IT team about what "Things to check" lists, in the same plain words', () => {
    const mail = itReview(risky, t, { format: 'email', site: 'shop.example.com', toolUrl: 'csp.example' })!;
    expect(mail).toMatch(/^Subject: Website security policy: points to check/);
    expect(mail).toContain('Content-Security-Policy of shop.example.com');
    const [finding] = risksToCheck(risky.findings);
    expect(mail).toContain(`- High, script-src 'unsafe-inline': ${riskText(t, finding!, 'simple')}`);
    expect(mail).toContain('Could you tell me whether these are known');
    expect(mail).toContain('Analysis made with csp.example');
    expect(mail).not.toContain('{');
  });

  it('says when the review is unsure, and speaks of our website when no address is given', () => {
    const unsure = analyze("script-src 'self' 'unsafe-eval'; object-src 'none'; base-uri 'none'", []);
    const ticket = itReview(unsure, t, { format: 'ticket', toolUrl: 'x' })!;
    expect(ticket).toMatch(/^## /);
    expect(ticket).toContain("- Medium (possible), script-src 'unsafe-eval':");
    expect(ticket).toContain('Content-Security-Policy of our website');
    expect(itReview(unsure, t, { format: 'chat', toolUrl: 'x' })).toMatch(/^\*.*\*\n/);
  });

  it('writes nothing when the review flags nothing to check', () => {
    expect(itReview(analyze("script-src 'self'; object-src 'none'; base-uri 'none'", []), t, { format: 'email', toolUrl: 'x' })).toBeUndefined();
  });

  it('writes French', () => {
    const mail = itReview(risky, translator('fr'), { format: 'email', toolUrl: 'x' })!;
    expect(mail).toMatch(/^Objet\u00a0: Politique de sécurité du site\u00a0: points à vérifier/);
    expect(mail).toContain('- Élevé, script-src');
  });
});

describe('itRequest', () => {
  const a = analyze(POLICY, [{ vendor: abTasty, features: tag }], 'https://shop.example.com');

  it('writes an email a non-technical person can send', () => {
    const mail = itRequest(a, t, { format: 'email', site: 'shop.example.com', toolUrl: 'csp.example' });
    expect(mail).toMatch(/^Subject: .*AB Tasty/);
    expect(mail).toContain('AB Tasty is blocked for scripts (*.abtasty.com)');
    expect(mail).toContain('script-src: add *.abtasty.com');
    expect(mail).toContain("'unsafe-inline'");
    expect(mail).toContain(abTasty.sources[0]);
    expect(mail).not.toContain('{');
  });

  it('supports chat and ticket formats', () => {
    expect(itRequest(a, t, { format: 'chat', toolUrl: 'x' })).toContain('```');
    expect(itRequest(a, t, { format: 'ticket', toolUrl: 'x' })).toMatch(/^## /);
  });

  it('says no change is needed when everything is allowed', () => {
    const ok = analyze("script-src *.abtasty.com 'unsafe-inline'; style-src *.abtasty.com 'unsafe-inline'", [{ vendor: abTasty, features: tag }]);
    const mail = itRequest(ok, t, { format: 'email', toolUrl: 'x' });
    expect(mail).toContain('no change seems needed');
    expect(mail).not.toContain('Proposed change');
  });

  it('asks for a change when only the report-only policy would report the tool', () => {
    const allowed = "script-src *.abtasty.com 'unsafe-inline'; style-src *.abtasty.com 'unsafe-inline'";
    const a = analyze(`Content-Security-Policy: ${allowed}\nContent-Security-Policy-Report-Only: default-src 'self'`, [
      { vendor: abTasty, features: tag },
    ]);
    expect(a.vendors[0]).toMatchObject({ verdict: 'allowed', reported: true });
    const mail = itRequest(a, t, { format: 'email', toolUrl: 'x' });
    expect(mail).toContain("AB Tasty: already allowed, but our report-only policy doesn't allow it yet");
    expect(mail).toContain('nothing blocks them, but our report-only policy would report them');
    expect(mail).toContain('Proposed change');
    expect(mail).toContain('Good to know'); // the patch adds 'unsafe-inline' to the report-only policy
    expect(a.patches.map((p) => p.policyIndex)).toEqual([1]);

    const dev = developerReport(a, t);
    expect(dev).toContain('The report-only policy changes too: as it stands, it would report AB Tasty');
    expect(developerReport(analyze(POLICY, [{ vendor: abTasty, features: tag }]), t)).not.toContain('report-only policy changes');
  });
});

describe('developer report', () => {
  const a = analyze(POLICY, [{ vendor: abTasty, features: tag }]);

  it('shows a per-directive diff', () => {
    expect(policyDiff(a)).toContain("- script-src 'self'\n+ script-src 'self' *.abtasty.com 'unsafe-inline'");
  });

  it('renders server snippets', () => {
    expect(deploySnippet(a, 'nginx')).toMatch(/^add_header Content-Security-Policy ".*abtasty.*" always;$/);
    expect(deploySnippet(a, 'express')).toContain('scriptSrc: ["\'self\'", "*.abtasty.com", "\'unsafe-inline\'"]');
    expect(deploySnippet(a, 'meta')).toContain('<meta http-equiv="Content-Security-Policy"');
    expect(JSON.parse(deploySnippet(a, 'vercel')).headers[0].headers[0].key).toBe('Content-Security-Policy');
  });

  it('moves what a <meta> tag cannot carry to HTTP headers', () => {
    const input = `Content-Security-Policy: script-src 'self'; frame-ancestors 'none'; report-uri /csp\nContent-Security-Policy-Report-Only: img-src 'self'`;
    const both = analyze(input, [{ vendor: abTasty, features: tag }]);
    expect(deploySnippet(both, 'meta')).toBe(`<meta http-equiv="Content-Security-Policy" content="script-src 'self' *.abtasty.com 'unsafe-inline'">`);
    expect(headersBesideMeta(both)).toBe(
      "Content-Security-Policy: frame-ancestors 'none'; report-uri /csp\nContent-Security-Policy-Report-Only: img-src 'self' *.abtasty.com",
    );
    expect(headersBesideMeta(a)).toBe('');
  });

  describe('with several policies', () => {
    const two = analyze("Content-Security-Policy: script-src 'self'\nContent-Security-Policy: img-src 'self'\nContent-Security-Policy-Report-Only: default-src 'self'", []);
    const A = "script-src 'self'";
    const B = "img-src 'self'";
    const R = "default-src 'self'";

    it('nginx sends each policy as its own header', () => {
      expect(deploySnippet(two, 'nginx').split('\n')).toEqual([
        `add_header Content-Security-Policy "${A}" always;`,
        `add_header Content-Security-Policy "${B}" always;`,
        `add_header Content-Security-Policy-Report-Only "${R}" always;`,
      ]);
    });

    it('Apache adds the second policy instead of replacing the first', () => {
      expect(deploySnippet(two, 'apache').split('\n')).toEqual([
        `Header always set Content-Security-Policy "${A}"`,
        `Header always add Content-Security-Policy "${B}"`,
        `Header always set Content-Security-Policy-Report-Only "${R}"`,
      ]);
    });

    it('CloudFront keeps every policy: enforced ones share the CSP, report-only is a custom header', () => {
      const yaml = deploySnippet(two, 'cloudfront');
      expect(yaml).toContain(`ContentSecurityPolicy: "${A}, ${B}"`);
      expect(yaml).toContain('- Header: Content-Security-Policy-Report-Only');
      expect(yaml).toContain(`Value: "${R}"`);
      const onlyReport = deploySnippet(analyze(`Content-Security-Policy-Report-Only: ${R}`, []), 'cloudfront');
      expect(onlyReport).not.toContain('SecurityHeadersConfig');
    });

    it('Netlify and Vercel set each header once, its policies separated by commas', () => {
      expect(deploySnippet(two, 'netlify')).toBe(`/*\n  Content-Security-Policy: ${A}, ${B}\n  Content-Security-Policy-Report-Only: ${R}`);
      expect(JSON.parse(deploySnippet(two, 'vercel')).headers[0].headers).toEqual([
        { key: 'Content-Security-Policy', value: `${A}, ${B}` },
        { key: 'Content-Security-Policy-Report-Only', value: R },
      ]);
    });

    it('Express sends policies sharing a header together, since a second helmet call would replace the first', () => {
      const js = deploySnippet(two, 'express');
      expect(js).toContain(`res.setHeader("Content-Security-Policy", [\n    ${JSON.stringify(A)},\n    ${JSON.stringify(B)},\n  ]);`);
      expect(js).toContain('reportOnly: true,');
      expect(js.match(/helmet\.contentSecurityPolicy/g)).toHaveLength(1);
    });

    it('leaves a <meta> policy in the page when another policy comes from the server', () => {
      const html = `<meta http-equiv="Content-Security-Policy" content="${B}">`;
      const mixed = analyze(`Content-Security-Policy: ${A}\n${html}`, []);
      expect(deploySnippet(mixed, 'nginx')).toBe(`add_header Content-Security-Policy "${A}" always;`);
      expect(metaBesideHeaders(mixed, 'nginx')).toEqual({ tags: html, count: 1 });
      expect(metaBesideHeaders(mixed, 'meta')).toEqual({ tags: '', count: 0 });
      expect(metaBesideHeaders(two, 'nginx')).toEqual({ tags: '', count: 0 });
      // Only <meta> policies: moving them to the server is what the snippet suggests.
      expect(deploySnippet(analyze(html, []), 'nginx')).toBe(`add_header Content-Security-Policy "${B}" always;`);
    });

    it('names each policy in the diff by where it is set', () => {
      const html = `<meta http-equiv="Content-Security-Policy" content="${B}">`;
      const mixed = analyze(`Content-Security-Policy-Report-Only: ${R}\n${html}`, [{ vendor: abTasty, features: tag }]);
      const diff = policyDiff(mixed);
      expect(diff).toContain('# policy 1: Content-Security-Policy-Report-Only');
      expect(diff).toContain('# policy 2: <meta> tag');
    });
  });

  it('writes a policy pasted over several lines on one line: a header, and the line of a server config, holds no break', () => {
    const wrapped = "default-src 'self';\n  script-src 'self'\r\n    https://a.example;\n\timg-src *";
    const one = "default-src 'self'; script-src 'self' https://a.example; img-src *";
    for (const input of [wrapped, `Content-Security-Policy: ${wrapped}`, `<meta http-equiv="Content-Security-Policy" content="${wrapped}">`]) {
      const a = analyze(input, []);
      for (const target of TARGETS) expect(deploySnippet(a, target), `${target}: ${input}`).not.toMatch(/'self';?[\r\n]|\\n/);
      expect(deploySnippet(a, 'nginx')).toBe(`add_header Content-Security-Policy "${one}" always;`);
      expect(deploySnippet(a, 'netlify')).toBe(`/*\n  Content-Security-Policy: ${one}`);
      expect(JSON.parse(deploySnippet(a, 'vercel')).headers[0].headers[0].value).toBe(one);
      expect(deploySnippet(a, 'meta')).toBe(`<meta http-equiv="Content-Security-Policy" content="${one}">`);
    }
  });

  it('escapes quotes in the policy inside quoted snippets', () => {
    const odd = analyze(`script-src 'self' "x\\y"`, [{ vendor: abTasty, features: tag }]);
    expect(deploySnippet(odd, 'nginx')).toContain(`'self' \\"x\\\\y\\" *.abtasty.com`);
    expect(deploySnippet(odd, 'apache')).toContain(`'self' \\"x\\\\y\\" *.abtasty.com`);
    expect(deploySnippet(odd, 'cloudfront')).toContain(`'self' \\"x\\\\y\\" *.abtasty.com`);
  });

  it('produces markdown', () => {
    expect(developerReport(a, t)).toContain('```diff');
  });

  it('says where to set the policy only when given a server or platform', () => {
    expect(developerReport(a, t)).not.toContain(t('report.developer.deploy'));
    const nginx = developerReport(a, t, 'nginx');
    expect(nginx).toContain(`### ${t('report.developer.deploy')}\n\nnginx: ${t('report.developer.targetCaptions.nginx')}\n\n\`\`\`\n${deploySnippet(a, 'nginx')}\n\`\`\``);
    // It comes with the change, before what the tools need from the page.
    expect(nginx.indexOf(t('report.developer.deploy'))).toBeGreaterThan(nginx.indexOf(t('report.developer.full')));
    // Nothing to change, nothing to set.
    const allowed = analyze("script-src 'self' *.abtasty.com 'unsafe-inline'", [{ vendor: abTasty, features: tag }]);
    expect(developerReport(allowed, t, 'nginx')).not.toContain(t('report.developer.deploy'));
  });

  it('keeps the headers a <meta> tag cannot carry, and the <meta> tags beside a server snippet', () => {
    const both = analyze(`Content-Security-Policy: frame-ancestors 'none'; script-src 'self'`, [{ vendor: abTasty, features: tag }]);
    expect(developerReport(both, t, 'meta')).toContain(`${t('report.developer.metaHeaders')}\n\n\`\`\`\n${headersBesideMeta(both)}\n\`\`\``);
    const html = `<meta http-equiv="Content-Security-Policy" content="script-src 'self'">`;
    const mixed = analyze(`Content-Security-Policy: img-src 'self'\n${html}`, [{ vendor: abTasty, features: tag }]);
    const kept = metaBesideHeaders(mixed, 'nginx');
    expect(kept.count).toBe(1);
    expect(developerReport(mixed, t, 'nginx')).toContain(`${t('report.developer.metaKept', { count: 1 })}\n\n\`\`\`\n${kept.tags}\n\`\`\``);
  });

  it('says where to look when a tool needing a nonce documents no how-to', () => {
    const quiet = { ...abTasty, nonce: undefined };
    const strict = analyze("script-src 'nonce-abc' 'strict-dynamic'", [{ vendor: quiet, features: tag }]);
    expect(strict.vendors[0]!.verdict).toBe('needs-nonce');
    expect(developerReport(strict, t)).toContain(`**AB Tasty**: ${t('report.needsNonceNoHow')}`);
  });
});

describe('security report', () => {
  it('lists current and introduced findings', () => {
    const report = securityReport(analyze(POLICY, [{ vendor: abTasty, features: tag }]), t);
    expect(report).toContain('Security review');
    expect(report).toContain('script-src');
    expect(report).not.toContain('{high}');
    // The policy as it is first, then what the change would add.
    expect(report.indexOf(t('report.security.current'))).toBeLessThan(report.indexOf(t('report.security.introduced')));
  });
});

describe('summaryLine', () => {
  const findings = (...levels: SecurityFinding['level'][]) => levels.map((level) => ({ level }) as SecurityFinding);

  it('counts each level in English as before', () => {
    const t = translator('en');
    expect(summaryLine(t, findings('high', 'high', 'medium'))).toBe('2 high, 1 medium, 0 low findings');
    expect(summaryLine(t, findings('high', 'info'))).toBe('1 high, 0 medium, 0 low findings, plus 1 for information');
  });

  it('gives each French count its own plural, 0 and 1 being singular, never apart from its number', () => {
    const t = translator('fr');
    // `_` is a non-breaking space: it keeps each number on the same line as its word.
    const fr = (text: string) => text.replaceAll('_', '\u00a0');
    expect(summaryLine(t, findings('high', 'high', 'medium'))).toBe(fr('Constats_: 2_élevés, 1_moyen, 0_faible'));
    expect(summaryLine(t, findings('medium', 'medium', 'low', 'low', 'info'))).toBe(fr('Constats_: 0_élevé, 2_moyens, 2_faibles, plus 1 pour information'));
  });
});

describe('toolNote', () => {
  const gtm = vendor('google-tag-manager');
  const hotjar = vendor('hotjar');
  const a = analyze(
    "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://cdn.example.net; object-src 'none'",
    [
      { vendor: gtm, features: gtm.features.filter((f) => f.id === 'container') },
      { vendor: hotjar, features: hotjar.features },
    ],
    'https://shop.example.com',
  );
  const finding = (value: string) => a.findings.find((f) => f.value === value)!;

  it('names the picked tools that need the flagged value, and the nonce way out for those that support it', () => {
    // Hotjar's documentation doesn't offer a nonce: the way out names Google Tag Manager only.
    expect(toolNote(t, finding("'unsafe-inline'"), a)).toBe(
      'Your tools need it: Google Tag Manager and Hotjar. A nonce removes this risk and works with Google Tag Manager.',
    );
  });

  it('says nothing about a value no picked tool asked for', () => {
    expect(toolNote(t, finding('https://cdn.example.net'), a)).toBeUndefined();
  });

  it('goes into the Markdown review too', () => {
    expect(securityReport(a, t)).toContain('Your tools need it: Google Tag Manager and Hotjar.');
  });
});

describe('findingKey', () => {
  // Policies that trigger every check we run, and each variant of the checks that say several things.
  const POLICIES = [
    "script-src 'unsafe-inline' 'unsafe-eval' 'unsafe-hashes' data: https: http://x.example *",
    "script-src 'nonce-abcdefgh1234'",
    "img-src 'self'",
    "script-src https://www.google.com; object-src 'none'; base-uri 'none'",
    "script-src 'self' https://cdn.example.com; object-src https://x.example https://ajax.googleapis.com",
    "script-src http://127.0.0.1 https://10.0.0.1",
    "script-src 'nonce-abc'",
    'reflected-xss block',
    "script-src: 'self'; foo-src x",
    "script-src 'self' object-src 'none'",
    'script-src self',
    "script-src 'nonce-abcdefgh1234' 'unsafe-inline' 'strict-dynamic' https://x.example",
    "default-src 'self'; report-uri http://r.example",
    "script-src 'self' https://unpkg.com; object-src 'none'",
    // Every domain that changed hands, so each one needs its explanation.
    ...CHANGED_HANDS.map((d) => `script-src 'self' https://${d.domain}; object-src 'none'; base-uri 'none'`),
  ];
  const produced = new Set(POLICIES.flatMap((p) => evaluateSecurity(parse(p)).map((f) => findingKey(f))));

  it('has a message for every finding', () => {
    expect([...produced].filter((key) => !t.has(`findings.${key}`))).toEqual([]);
  });

  it('has no message for a finding that never happens', () => {
    // Our parser drops these values before the evaluator sees them; the messages stay in case it changes. A check
    // that crashes has no known policy left to cause it (csp/security-failed-check.test.ts makes one crash).
    const unreachable = ['invalid-keyword.invalid', 'nonce-charset', 'check-failed'];
    const messages = t.keys('findings').flatMap((k) => (t.has(k) ? [k] : t.keys(k))).map((k) => k.slice('findings.'.length));
    expect(messages.filter((k) => !produced.has(k) && !unreachable.includes(k))).toEqual([]);
  });

  it('says every finding Things to check lists in plain words for everyone, and only those', () => {
    const high = new Set(POLICIES.flatMap((p) => risksToCheck(evaluateSecurity(parse(p))).map((f) => findingKey(f))));
    expect([...high].filter((key) => !t.has(`risks.${key}`))).toEqual([]);
    const plain = t.keys('risks').flatMap((k) => (t.has(k) ? [k] : t.keys(k))).map((k) => k.slice('risks.'.length));
    expect(plain.filter((k) => !high.has(k))).toEqual([]);
  });

  it('keeps the security wording for developers and security teams', () => {
    const f = evaluateSecurity(parse("script-src 'unsafe-inline'; object-src 'none'"))[0]!;
    expect(riskText(t, f, 'simple')).toBe(t('risks.script-unsafe-inline', { directive: 'script-src', value: "'unsafe-inline'" }));
    expect(riskText(t, f, 'security')).toBe(findingText(t, f));
  });

  it('falls back to the evaluator text for a kind of finding we have no message for', () => {
    const f = { ...evaluateSecurity(parse("script-src 'unsafe-inline'"))[0]!, id: 'future-check', description: 'From the evaluator.' };
    expect(findingText(t, f)).toBe('From the evaluator.');
  });
});

describe('a report-only policy', () => {
  const a = analyze("Content-Security-Policy-Report-Only: script-src 'self' 'unsafe-inline'", []);

  it('is said to block nothing yet at the top of the developer and security reports', () => {
    for (const report of [developerReport(a, t), securityReport(a, t)]) {
      expect(report.split('\n').slice(0, 5).join('\n')).toContain(`> ${t('report.reportOnly')}`);
    }
  });

  it("doesn't advise testing with a report-only header when the policy already is one", () => {
    expect(developerReport(a, t)).not.toContain(t('report.developer.verify'));
  });

  it('is not mentioned when a policy is enforced', () => {
    const both = analyze("Content-Security-Policy: script-src 'self'\nContent-Security-Policy-Report-Only: default-src 'none'", []);
    expect(securityReport(both, t)).not.toContain(t('report.reportOnly'));
    expect(developerReport(both, t)).toContain(t('report.developer.verify'));
  });
});

describe('risksToCheck', () => {
  const keys = (policy: string) => risksToCheck(evaluateSecurity(parse(policy))).map((f) => `${f.level} ${findingKey(f)}`);

  it("lists medium findings after the high ones, such as 'unsafe-eval', shown as risky in the policy", () => {
    expect(keys("script-src 'self' 'unsafe-inline' 'unsafe-eval'; object-src 'none'; base-uri 'none'")).toEqual([
      'high script-unsafe-inline',
      'medium script-unsafe-eval',
    ]);
  });

  it("leaves possible weaknesses of 'self' or a host to the security review, and syntax to the parser's own list", () => {
    expect(keys("script-src 'self' https://cdn.example.com; object-src 'none'; base-uri 'none'")).toEqual([]);
    // The colon makes browsers drop script-src: that is the high finding; the colon itself is the parser's to say.
    expect(keys("script-src: 'self'; foo-src x; object-src 'none'; base-uri 'none'")).toEqual(['high missing-directives.script-src']);
  });
});

describe('suggestsStrictPolicy', () => {
  const suggests = (policy: string) => suggestsStrictPolicy({ parsed: parse(policy) });

  it("suggests a strict policy until one of the policies uses 'strict-dynamic'", () => {
    expect(suggests("script-src 'self' https://cdn.example.com")).toBe(true);
    expect(suggests("script-src 'nonce-abcdefgh12345678' 'strict-dynamic'")).toBe(false);
    expect(suggests("Content-Security-Policy: script-src 'self'\nContent-Security-Policy-Report-Only: script-src 'nonce-abcdefgh12345678' 'strict-dynamic'")).toBe(false);
  });

  it('is what the security review ends with', () => {
    const t = translator('en');
    expect(securityReport(analyze("script-src 'self'", []), t)).toContain(t('report.security.strictHint'));
    expect(securityReport(analyze("script-src 'nonce-abcdefgh12345678' 'strict-dynamic'", []), t)).not.toContain(t('report.security.strictHint'));
  });
});
