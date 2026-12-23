/** Every page: header, theme, links, metadata, our own CSP, phone widths and accessibility. */
import type { Page } from '@playwright/test';
import { violationRecord } from '../../src/own-violations';
import { test, expect, watchErrors, openAnalyzer, openBuilder, openComparator, inEveryLanguage, CONSOLE, POLICY, FORMER_POLICY, accessibilityProblems, invisibleStates, splitWords, tooWide, COMPARE_EXAMPLE, openReader } from './helpers';

test('no word is glued to a link or inline code on any page', async ({ page }) => {
  // About 150 pages: more than the default 30 seconds on CI's two-core runners.
  test.setTimeout(90_000);
  // Astro drops a line break between an inline element and the next word ("<a>…</a>\nlibrary" → "…library").
  await page.goto('/vendors');
  const vendorPages = await page.locator('main a[href^="/vendors/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  await page.goto('/directives');
  const directivePages = await page.locator('main a[href^="/directives/"], main a[href^="/keywords/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  const paths = ['/404', ...inEveryLanguage(['/', '/build', '/compare', '/reports', '/find-my-csp', '/reporting', '/trusted-types', '/nonces', '/learn', '/vendors', '/directives', '/about', '/developers', '/cli', '/mcp', ...vendorPages, ...directivePages])];

  const glued: string[] = [];
  for (const path of paths) {
    await page.goto(path);
    const found = await page.evaluate(() =>
      [...document.querySelectorAll('main :is(p, li, dd, dt, td, figcaption, summary, h1, h2, h3) > :is(a, code, strong, em, kbd)')].flatMap((el) => {
        const next = el.nextSibling;
        const prev = el.previousSibling;
        const out: string[] = [];
        if (next?.nodeType === Node.TEXT_NODE && /^[\p{L}\p{N}(]/u.test(next.textContent ?? '')) out.push(`${el.textContent}|${next.textContent?.slice(0, 15)}`);
        if (prev?.nodeType === Node.TEXT_NODE && /[\p{L}\p{N},.:;)]$/u.test(prev.textContent ?? '')) out.push(`${prev.textContent?.slice(-15)}|${el.textContent}`);
        return out;
      }),
    );
    glued.push(...found.map((f) => `${path}: ${f}`));
  }
  expect(glued).toEqual([]);
});

test('the colour theme can be chosen and is remembered', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/learn');
  const html = page.locator('html');
  await expect(page.getByRole('radio', { name: 'Match my system' })).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(39, 40, 34)');

  await page.getByRole('radio', { name: 'Match my system' }).click();
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  expect(errors).toEqual([]);
});

test('the header leads to every page, Learn and Menu opening one at a time', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/nonces');
  const banner = page.getByRole('banner');
  const learn = banner.getByRole('button', { name: 'Learn' });
  const menu = banner.getByRole('button', { name: 'Menu' });
  const panel = page.getByRole('navigation', { name: 'Menu' });

  if (isMobile) {
    // Phones get the brand and Menu only.
    await expect(learn).toBeHidden();
  } else {
    await learn.click();
    await expect(learn).toHaveAttribute('aria-expanded', 'true');
    await expect(banner.locator('#nav-learn').getByRole('link', { name: /^Moving to nonces/ })).toHaveAttribute('aria-current', 'page');
    await menu.click();
    await expect(learn).toHaveAttribute('aria-expanded', 'false');
    await expect(banner.locator('#nav-learn')).toBeHidden();
  }
  if (isMobile) await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  const pages = ['Analyzer', 'Build a policy', 'Find my CSP', 'What is a CSP?', 'Directives and keywords', 'Moving to nonces', 'Violation reports', 'Trusted Types', 'Tool catalogue', 'About', 'For developers', 'The command line'];
  for (const name of pages) await expect(panel.getByRole('link', { name: new RegExp(`^${name.replace('?', '\\?')} `) })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(menu).toBeFocused();

  // In French, the page under a guide marks it current, and links stay in French.
  await page.goto('/fr/directives/script-src');
  await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click();
  await expect(panel.getByRole('link', { name: /^Directives et mots-clés / })).toHaveAttribute('aria-current', 'page');
  await expect(panel.getByRole('link', { name: /^Catalogue des outils / })).toHaveAttribute('href', '/fr/vendors');
  await panel.getByRole('link', { name: /^Passer aux nonces / }).click();
  await expect(page).toHaveURL(/\/fr\/nonces$/);
  expect(errors).toEqual([]);
});

test("the header's row names the five tools, marks the one you're on, and stays on one line", async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones get the brand and Menu only.');
  const errors = watchErrors(page);
  // French names are longer: its row shows from 66rem, English from 60rem (Menu alone below).
  for (const [path, names, from] of [
    ['/reports', ['Analyzer', 'Build', 'Compare', 'Find my CSP', 'Reports'], 964],
    ['/fr/reports', ['Analyseur', 'Construire', 'Comparer', 'Trouver ma CSP', 'Rapports'], 1060],
  ] as const) {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto(path);
    const row = page.getByRole('banner').locator('.tasks > ul > li:not(.learn) > a');
    await expect(row).toHaveText([...names]);
    await expect(row.last()).toHaveAttribute('aria-current', 'page');
    // From the narrowest width that shows the row: every item on one line, between the brand and Menu.
    await page.setViewportSize({ width: from - 4, height: 700 });
    await expect(row.first()).toBeHidden();
    for (let width = from; width <= 1400; width += 8) {
      await page.setViewportSize({ width, height: 700 });
      const fits = await page.evaluate(() => {
        const items = [...document.querySelectorAll('.tasks > ul > li')].map((li) => li.getBoundingClientRect());
        const brand = document.querySelector('.brand')!.getBoundingClientRect();
        const menu = document.querySelector('.menu-button')!.getBoundingClientRect();
        // Menu keeps its place inside the page's margin, rather than being pushed past it.
        const inside = menu.right <= document.documentElement.clientWidth - brand.left + 1;
        return items.every((r) => Math.abs(r.top - items[0]!.top) < 2 && r.height < 48) && items[0]!.left > brand.right && items.at(-1)!.right < menu.left && inside;
      });
      expect(fits, `${path} at ${width}px`).toBe(true);
    }
  }
  // The menu keeps the full names.
  await page.goto('/reports');
  await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: /^Read reports / })).toHaveAttribute('aria-current', 'page');
  expect(errors).toEqual([]);
});

test("the tools' pages open with the same heading: size, place and space below", async ({ page }) => {
  const heading = async (path: string) => {
    await page.goto(path);
    return page.locator('h1').evaluate((h) => {
      const next = h.nextElementSibling!.getBoundingClientRect().top - h.getBoundingClientRect().bottom;
      return { size: getComputedStyle(h).fontSize, top: Math.round(h.getBoundingClientRect().top), next: Math.round(next) };
    });
  };
  const build = await heading('/build');
  for (const path of ['/', '/compare', '/reports', '/find-my-csp']) expect(await heading(path), path).toEqual(build);
});

test('on a short page the footer sits at the bottom of the window', async ({ page }) => {
  for (const path of ['/compare', '/reports', '/fr/compare']) {
    await page.goto(path);
    const bottom = await page.locator('.site-footer').evaluate((f) => [Math.round(f.getBoundingClientRect().bottom), innerHeight, document.documentElement.scrollHeight]);
    // Shorter than the window: the footer ends where the window does.
    if (bottom[2]! <= bottom[1]!) expect(bottom[0], path).toBe(bottom[1]);
    else expect(bottom[0], path).toBeGreaterThanOrEqual(bottom[1]!);
  }
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto('/compare');
  expect(await page.locator('.site-footer').evaluate((f) => Math.round(f.getBoundingClientRect().bottom))).toBe(1400);
});

test('pages describe themselves for link previews', async ({ page, request }) => {
  await page.goto('/find-my-csp');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://csp-explained.com/find-my-csp');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /^Find your website's CSP/);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://csp-explained.com/og-image.png');
  const image = await request.get('/og-image.png');
  expect(image.headers()['content-type']).toBe('image/png');
});

test('search engines get a sitemap of the pages, and robots.txt points to it', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Sitemap: https://csp-explained.com/sitemap-index.xml');
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  expect(sitemap).toContain('<loc>https://csp-explained.com/find-my-csp</loc>');
  expect(sitemap).toContain('<loc>https://csp-explained.com/directives/script-src</loc>');
  expect(sitemap).toContain('<loc>https://csp-explained.com/keywords/unsafe-eval</loc>');
  expect(sitemap).not.toContain('404');
  // Each page lists its other language.
  expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="fr" href="https://csp-explained.com/fr/find-my-csp"/>');
});

test('security researchers find where to report, in a security.txt that is still valid', async ({ request }) => {
  const res = await request.get('/.well-known/security.txt');
  expect(res.ok()).toBe(true);
  const text = await res.text();
  expect(text).toContain('Contact: https://github.com/tcoppin/csp-explained/security/advisories/new');
  // RFC 9116: a file past its date is to be ignored. This fails a month before, as a reminder to renew it.
  const expires = new Date(/^Expires: (.+)$/m.exec(text)![1]!);
  expect(expires.getTime() - Date.now(), 'renew public/.well-known/security.txt').toBeGreaterThan(30 * 24 * 3600 * 1000);
});

test("the tools' pages stay light: their content is a cached file, not written into each page", async ({ request }) => {
  for (const path of inEveryLanguage(['/', '/build', '/compare', '/reports'])) {
    const html = await (await request.get(path)).text();
    // 305 KB when the catalogue was a prop of the island; about 65 KB without it.
    expect(html.length, path).toBeLessThan(100_000);
  }
});

test('every page loads without errors under our own CSP', async ({ page, violations }) => {
  const errors = watchErrors(page);
  for (const path of inEveryLanguage(['/', '/build', '/compare', '/reports', COMPARE_EXAMPLE, '/build#b=nonce&v=hotjar:tracking&step=review', '/find-my-csp', '/reporting', '/trusted-types', '/nonces', '/learn', '/vendors', '/vendors/ab-tasty', '/directives', '/directives/script-src', '/keywords/unsafe-eval', '/about', '/developers', '/cli', '/mcp'])) {
    const res = await page.goto(path);
    expect(res?.ok(), path).toBe(true);
    await expect(page.locator('h1')).toBeVisible();
  }
  expect(errors).toEqual([]);
  expect(violations()).toEqual([]);
});

test('what our own policy blocks is sent, without code samples, query strings or extensions', async ({ page, violations }) => {
  await page.goto('/learn?q=jane#secret');
  // Our pages trigger none: the test above fails on any.
  expect(violations()).toEqual([]);
  // Code written into an attribute, twice (Trusted Types refuses it), then an image from elsewhere.
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) {
      try {
        document.body.setAttribute('onclick', 'window.ran = true');
      } catch {
        // Refused: this document requires Trusted Types for code.
      }
    }
    new Image().src = 'https://tracker.example/p.gif?user=jane';
  });
  await expect.poll(() => violations().length).toBe(2);
  const [attribute, image] = violations().map((q) => new URLSearchParams(q));
  expect(Object.fromEntries(attribute!)).toMatchObject({ d: 'require-trusted-types-for', b: 'trusted-types-sink', p: '/learn' });
  expect(image!.get('d')).toBe('img-src');
  expect(image!.get('b')).toMatch(/^https:\/\/tracker\.example\/(p\.gif)?$/);
  expect(violations().join('\n')).not.toMatch(/jane|secret/);
  // What the Lambda keeps: the same checks, since anyone can call it.
  for (const q of violations()) expect(violationRecord(Object.fromEntries(new URLSearchParams(q))), q).toBeDefined();

  // An extension's, then more than five: only up to five in all (the second attribute above wasn't sent either).
  await page.evaluate(() => {
    const report = (blockedURI: string, sourceFile = '') =>
      document.dispatchEvent(
        new SecurityPolicyViolationEvent('securitypolicyviolation', {
          blockedURI,
          sourceFile,
          effectiveDirective: 'script-src-elem',
          violatedDirective: 'script-src-elem',
          originalPolicy: '',
          disposition: 'enforce',
          statusCode: 200,
        }),
      );
    report('chrome-extension://abcdefghijklmnop/content.js');
    report('inline', 'moz-extension://abcdefghijklmnop/inject.js');
    for (const n of [1, 2, 3, 4, 5]) report(`https://evil.example/${n}.js`);
  });
  await expect.poll(() => violations().length).toBe(5);
  expect(violations().slice(2).map((q) => new URLSearchParams(q).get('b'))).toEqual(['https://evil.example/1.js', 'https://evil.example/2.js', 'https://evil.example/3.js']);
});

test('text fits a 360px phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  // Optimizely has the longest tool name, the learn page a long host in its example policy.
  for (const path of inEveryLanguage(['/', '/build', '/compare', '/reports', COMPARE_EXAMPLE, `${COMPARE_EXAMPLE}&t=tools`, '/build#b=allowlist&v=hotjar:tracking&step=tools', '/find-my-csp', '/reporting', '/trusted-types', '/nonces', '/learn', '/vendors', '/vendors/optimizely', '/directives', '/directives/script-src', '/keywords/unsafe-eval', '/about', '/developers', '/cli', '/mcp'])) {
    await page.goto(path);
    // Islands render their results once hydrated: check what the visitor ends up seeing, not the first paint.
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    // No text may run past the right edge of the screen (code boxes scroll on purpose and are skipped).
    const overflowing = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const clipped = (el: Element | null): boolean =>
        el !== null && (getComputedStyle(el).clipPath === 'inset(50%)' || clipped(el.parentElement));
      const found: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || node.parentElement?.closest('pre, .visually-hidden, [hidden]')) continue;
        // Text kept for screen readers only (clipped to nothing, like the views' full names on phones) isn't seen.
        if (clipped(node.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some((r) => r.right > width + 1)) found.push(node.textContent.trim());
      }
      return found;
    });
    expect(overflowing, path).toEqual([]);
  }
});

test('links to other websites open in a new tab and say so', async ({ page }) => {
  let checked = 0;
  for (const path of inEveryLanguage(['/', '/build', '/compare', '/reports', '/find-my-csp', '/reporting', '/trusted-types', '/nonces', '/learn', '/about', '/developers', '/cli', '/mcp', '/vendors', '/vendors/ab-tasty', '/directives', '/directives/script-src', '/keywords/nonce'])) {
    await page.goto(path);
    const links = page.locator('a[href^="http"]:not([href^="http://localhost"])');
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(link.locator('svg.new-tab-icon')).toBeVisible();
      await expect(link).toHaveAccessibleName(/\((opens in a new tab|s'ouvre dans un nouvel onglet)\)$/);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(5);

  // Inside the analyzer island too: the "suggest a tool" link of the tool picker.
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await page.getByRole('combobox', { name: 'Add a tool' }).fill('no such tool');
  const suggest = page.getByRole('link', { name: 'Missing a tool? Suggest it (opens in a new tab)' });
  await expect(suggest).toHaveAttribute('target', '_blank');
  await expect(suggest.locator('svg.new-tab-icon')).toBeVisible();
});

test('the footer reports an issue about the page, never about a shared policy', async ({ page }) => {
  await page.goto('/fr/learn#p=secret-policy');
  const link = page.getByRole('link', { name: "Signaler un problème (s'ouvre dans un nouvel onglet)" });
  const url = new URL((await link.getAttribute('href'))!);
  expect(url.origin + url.pathname).toBe('https://github.com/tcoppin/csp-explained/issues/new');
  expect(url.searchParams.get('body')).toContain('Page : https://csp-explained.com/fr/learn\n');
  expect(url.href).not.toContain('secret-policy');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: "Code source (s'ouvre dans un nouvel onglet)" })).toHaveAttribute(
    'href',
    'https://github.com/tcoppin/csp-explained',
  );
});

/**
 * Every page in both languages, then the analysis and each of its views, the comparator's views and layouts, the
 * builder's last step and the open menu: `check` runs on each, named by `where`.
 */
type Check = (where: string) => Promise<void>;
const PAGES = ['/', '/build', '/compare', '/reports', '/find-my-csp', '/learn', '/directives', '/directives/script-src', '/keywords/unsafe-eval', '/nonces', '/reporting', '/trusted-types', '/vendors', '/vendors/hotjar', '/about', '/developers', '/cli', '/mcp'];

async function eachPage(page: Page, paths: string[], check: Check) {
  for (const path of paths) {
    await page.goto(path);
    await check(path);
  }
}

/**
 * Every page and view, in groups that tests run one by one so the workers share them. A new view goes in a group
 * (or a new one): the WCAG, high-contrast and width checks all go through it.
 */
const everyView: Record<string, (page: Page, check: Check) => Promise<void>> = {
  'pages in English': (page, check) => eachPage(page, PAGES, check),
  'pages in French': (page, check) => eachPage(page, PAGES.map((p) => (p === '/' ? '/fr' : `/fr${p}`)), check),
  'catalogue search, console messages and reports': async (page, check) => {
    // The catalogue searched by address: the lines that cover it, and the note when only addresses under it match.
    await page.goto('/vendors');
    await page.getByRole('searchbox', { name: 'Find a tool or an address' }).fill('google.com');
    await page.locator('.near').waitFor();
    await check('catalogue searched by address');
    // An address a tool no longer documents, found in the catalogue, on the tool's page and in a pasted policy.
    await page.getByRole('searchbox', { name: 'Find a tool or an address' }).fill('acme.containers.piwik.pro');
    await page.locator('[data-uses] .former').first().waitFor();
    await check('catalogue searched by a former address');
    await page.goto('/vendors/piwik-pro');
    await check('tool page with former addresses');
    await openAnalyzer(page);
    await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(FORMER_POLICY);
    await page.locator('.former-address').waitFor();
    await check('analyzer with a former address');
    // The directives and keywords searched: the guides about it, and the rows left.
    await page.goto('/directives');
    await page.getByRole('searchbox', { name: 'Find a directive, a keyword or a word' }).fill('report');
    await page.getByRole('navigation', { name: 'Guides about it' }).waitFor();
    await check('directives searched');
    // Console messages pasted in place of a policy, explained.
    await openAnalyzer(page);
    await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(CONSOLE);
    await page.locator('.violations').waitFor();
    await check('analyzer explaining console messages');
    // A batch of violation reports read, every row and fold open (what is set apart, the policies).
    await openReader(page);
    await page.getByRole('button', { name: 'Try an example' }).click();
    for (const summary of await page.locator('.report-row > details > summary, .report-quotes > summary, .report-noise > summary, .report-policies > summary, .report-policies li summary, .violation-weaker > summary').all()) await summary.click();
    await page.locator('.report-pages summary').first().click();
    // From the top, like the other views: scrolled, the sticky header covers whatever is under it.
    await page.evaluate(() => window.scrollTo(0, 0));
    await check('reports read');
  },
  'analysis and comparison': async (page, check) => {
    await openAnalyzer(page);
    await page.getByRole('button', { name: 'Try an example' }).click();
    for (const tab of ['Read it', 'What it allows', 'Will my tools work?', 'Report']) {
      await page.getByRole('tab', { name: new RegExp(tab.replace('?', '\\?')) }).click();
      await check(`analysis ${tab}`);
    }
    // The security review: the full report, with its choices for saving a copy.
    await page.getByRole('radio', { name: 'Security' }).click();
    await check('analysis Report for security');
    await page.getByRole('radio', { name: 'Everyone' }).click();
    await openComparator(page, COMPARE_EXAMPLE);
    for (const tab of ['What changes', 'Both policies', 'Security', 'Your tools']) {
      await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
      await check(`comparison ${tab}`);
    }
    await page.getByRole('tab', { name: /^Both policies/ }).click();
    const columns = page.getByRole('radio', { name: 'Side by side' });
    if (await columns.isVisible()) {
      await columns.click();
      await check('comparison in columns');
    }
  },
  'builder and menu': async (page, check) => {
    await page.goto('/build#b=allowlist&v=hotjar:tracking&step=review');
    await page.locator('astro-island:not([ssr])').first().waitFor({ state: 'attached' });
    await check('builder review');
    await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click();
    await check('menu');
  },
};

for (const [group, views] of Object.entries(everyView)) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${group} pass the automated WCAG 2.2 AA checks (${theme} theme)`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.emulateMedia({ colorScheme: theme });
      const problems: string[] = [];
      await views(page, async (where) => {
        problems.push(...(await accessibilityProblems(page, `${theme} ${where}`)));
      });
      expect(problems).toEqual([]);
    });

    test(`${group}: in high-contrast mode, every chosen tab, option, page and part still shows (${theme} theme)`, async ({ page }) => {
      test.setTimeout(60_000);
      // Windows high-contrast replaces our colours with the system's: a state shown only by colour disappears.
      await page.emulateMedia({ forcedColors: 'active', colorScheme: theme, reducedMotion: 'reduce' });
      const hidden: string[] = [];
      const seen = new Set<string>();
      await views(page, async (where) => {
        hidden.push(...(await invisibleStates(page, `${theme} ${where}`, seen)));
      });
      expect(hidden).toEqual([]);
    });
  }

  test(`${group}: no view scrolls sideways, at any width`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'It sets the width itself, phones included.');
    test.setTimeout(90_000);
    const found: string[] = [];
    await views(page, async (where) => {
      found.push(...(await tooWide(page, where)));
    });
    expect(found).toEqual([]);
  });
}

// Nothing in it lets a line break, as in real addresses of tags. The second one is read without its query.
const LONG = `https://${'long-subdomain-'.repeat(3)}name.example.com/${'averylongfoldername'.repeat(3)}/script.min.js`;
const LONG_POLICY = `default-src 'self'; script-src ${LONG} ${LONG}?token=1 'unsafe-inline'; connect-src ${LONG}; not-a-directive ${LONG}`;
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

/** Each tool with the long address, in each view it has, for each audience where it has them. */
const longAddressViews: Record<string, (page: Page, lang: string, check: (where: string, selector?: string) => Promise<void>) => Promise<void>> = {
  analyzer: async (page, lang, check) => {
    // jsDelivr has a long address in its warning, PostHog a long name in its notes.
    await openAnalyzer(page, `${lang || '/'}#p=${b64(LONG_POLICY)}&v=jsdelivr:whole-host,posthog:tracking`);
    await everyTab(page, 'analyzer', check);
    await page.getByRole('tab').first().click();
    await page.locator('button.tok', { hasText: 'token=1' }).click();
    await check('analyzer, explanation', '#explanation');
    await page.getByRole('tab').nth(2).click();
    await expect(page.locator('.vendor-result')).toHaveCount(2);
    // Another page first: a link to the same page with another fragment doesn't load it again.
    await page.goto(`${lang}/about`);
    await openAnalyzer(page, lang || '/');
    await page.locator('textarea').first().fill(`Refused to load the script '${LONG}' because it violates the following Content Security Policy directive: "script-src 'self'".`);
    await page.locator('.violations').waitFor();
    await check('analyzer, console message');
  },
  comparator: async (page, lang, check) => {
    await openComparator(page, `${lang}/compare#b=${b64("default-src 'self'")}&a=${b64(LONG_POLICY)}`);
    await page.locator('.change-map').first().waitFor();
    await everyTab(page, 'comparator', check);
  },
  builder: async (page, lang, check) => {
    await openBuilder(page, `${lang}/build#b=policy&p=${b64(LONG_POLICY)}&v=hotjar:tracking&step=review`);
    await page.locator('.decoded-grid button.tok', { hasText: 'token=1' }).click();
    await check('builder, review');
    await check('builder, review', '.explanation');
  },
};

/**
 * Every tab, for each audience: some texts are only there for developers and security teams. The panel too: a value
 * can stick out of it into the page's margin, which the page alone doesn't show.
 */
async function everyTab(page: Page, where: string, check: (where: string, selector?: string) => Promise<void>) {
  const audiences = page.getByRole('radio', { name: /^(Everyone|Developers|Security|Tout le monde|Développeurs|Sécurité)$/ });
  await expect(audiences).toHaveCount(3);
  for (const audience of await audiences.all()) {
    await audience.click();
    for (const tab of await page.getByRole('tab').all()) {
      await tab.click();
      const view = `${where}, ${await audience.innerText()}, ${await tab.innerText()}`;
      await check(view);
      await check(view, '[role="tabpanel"]:not([hidden])');
    }
  }
}

for (const lang of ['', '/fr']) {
  for (const [tool, views] of Object.entries(longAddressViews)) {
    test(`the ${tool} keeps a long address within the page, at any width (${lang || '/en'})`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'It sets the width itself, phones included.');
      test.setTimeout(90_000);
      const found: string[] = [];
      await views(page, lang, async (where, selector) => {
        found.push(...(await tooWide(page, where, selector ? { selector } : {})));
      });
      expect(found).toEqual([]);
    });
  }
}

test('no word is cut in two on phones and tablets', async ({ page, isMobile }) => {
  test.skip(isMobile, 'It sets the width itself, phones included.');
  test.setTimeout(120_000);
  const analysis = `/#p=${b64(POLICY)}`;
  const pages = ['/', analysis, '/build', '/build#b=allowlist&v=hotjar:tracking&step=review', '/compare', COMPARE_EXAMPLE, '/reports', '/find-my-csp', '/learn', '/directives', '/directives/script-src', '/keywords/unsafe-webtransport-hashes', '/nonces', '/reporting', '/trusted-types', '/vendors', '/vendors/optimizely', '/about', '/developers', '/cli', '/mcp'];
  const found: string[] = [];
  for (const path of pages.flatMap((p) => [p, `/fr${p === '/' ? '' : p.replace(/^\/#/, '#')}`])) {
    // Another page first: a link to the same page with another fragment doesn't load it again.
    await page.goto('/404');
    await page.goto(path);
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    if (path.includes('#')) await page.getByRole('tab').or(page.locator('.decoded-grid')).first().waitFor();
    for (const width of [320, 344, 360, 390, 768]) {
      await page.setViewportSize({ width, height: 800 });
      found.push(...(await splitWords(page)).map((word) => `${path.slice(0, 25)} at ${width}px: ${word}`));
    }
  }
  expect(found).toEqual([]);
});

// Each list, and the pages it links to under a path: the directives' list also links the keywords.
for (const [list, under, least] of [['/vendors', '/vendors', 50], ['/directives', '/directives', 25], ['/directives', '/keywords', 20]] as const) {
  for (const lang of ['', '/fr']) {
    test(`no page under ${under} scrolls sideways (${lang || '/en'})`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'It sets the width itself, phones included.');
      test.setTimeout(90_000);
      await page.goto(`${lang}${list}`);
      const paths = await page.locator(`main a[href^="${lang}${under}/"]`).evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!))]);
      expect(paths.length).toBeGreaterThan(least);
      const found: string[] = [];
      for (const path of paths) {
        await page.goto(path);
        found.push(...(await tooWide(page, path, { widths: [320, 360, 390, 480, 600, 768, 960, 1280] })));
      }
      expect(found).toEqual([]);
    });
  }
}
