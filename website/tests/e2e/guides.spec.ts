/** The guides and reference pages: Find my CSP, nonces, reporting, the catalogue, directive pages. */
import { test, expect, watchErrors, openAnalyzer, readAloud, announced } from './helpers';
import { reference } from '@csp-explained/cli/reference';
import { TOOLS } from '@csp-explained/mcp/reference';

test("the find-my-csp snippet's \"no policy\" answer points to the builder", async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill('No Content-Security-Policy found on https://www.example.com/');
  await expect(page.locator('.issue')).toContainText("This site doesn't send a policy yet");
  await expect(page.locator('.policy')).toHaveCount(0);
  await page.locator('.issue').getByRole('link', { name: 'Build one from a blank policy' }).click();
  await expect(page).toHaveURL(/\/build$/);
});

test('the snippet shows its first lines, all of it on demand, and copies all of it', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/find-my-csp');
  const box = page.locator('.code-block', { has: page.locator('#snippet') });
  // A few lines in sight: the rest of the code waits behind a fold, so the step doesn't look like programming.
  await expect(box.locator('.snippet-preview')).toBeVisible();
  expect((await box.locator('.snippet-preview').innerText()).split('\n')).toHaveLength(4);
  const all = box.getByText(/^Show all \d+ lines$/);
  await expect(box.locator('.snippet-all pre')).toBeHidden();
  await all.click();
  await expect(box.locator('.snippet-all pre')).toBeVisible();
  // The whole code replaces the first lines rather than repeating them.
  await expect(box.locator('.snippet-preview')).toBeHidden();
  const full = await box.locator('#snippet').textContent();
  expect(await box.locator('.snippet-all pre').textContent()).toBe(full);

  await box.getByRole('button', { name: 'Copy this' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(full);
  expect(full!.split('\n').length).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test('HTML without a policy says so, and points to the headers, where most sites send theirs', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill('<!doctype html>\n<html><head><title>Shop</title></head><body></body></html>');
  await expect(page.locator('.issue')).toContainText('This HTML has no policy in a <meta> tag.');
  await expect(page.locator('.policy')).toHaveCount(0);
  await expect(page.getByText("isn't a CSP directive")).toHaveCount(0);
  await page.locator('.issue').getByRole('link', { name: 'Find your policy in the headers' }).click();
  await expect(page).toHaveURL(/\/find-my-csp$/);
});

test('guides list their sections, jump to them, and say what to read next', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto('/nonces');
  const section = page.getByRole('heading', { name: 'Rolling it out' });

  if (isMobile) {
    // Phones and narrower screens: a bar under the header, its list opened on demand.
    await expect(page.locator('.margin-nav')).toBeHidden();
    const bar = page.locator('.toc-bar');
    await bar.locator('summary').click();
    await bar.getByRole('link', { name: 'Rolling it out' }).click();
    await expect(bar).not.toHaveAttribute('open');
    await expect(section).toBeInViewport();
    await expect(bar.locator('[data-toc-current]')).toHaveText('Rolling it out');
  } else {
    // Wide screens: the contents stay in the margin and mark the section being read.
    await expect(page.locator('.toc-bar')).toBeHidden();
    const side = page.getByRole('complementary', { name: 'On this page' });
    await side.getByRole('link', { name: 'Rolling it out' }).click();
    await expect(section).toBeInViewport();
    await expect(side.getByRole('link', { name: 'Rolling it out' })).toHaveAttribute('aria-current', 'location');
  }

  const next = page.getByRole('complementary', { name: 'Read next' });
  await expect(next.getByRole('link', { name: /^Violation reports/ })).toHaveAttribute('href', '/reporting');
  await page.goto('/fr/nonces');
  await expect(page.getByRole('complementary', { name: 'À lire ensuite' }).getByRole('link', { name: /^Rapports de violation/ })).toHaveAttribute(
    'href',
    '/fr/reporting',
  );
  expect(errors).toEqual([]);
});

test('the catalogue keeps its search in sight, and a link to a category opens it', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto('/vendors');
  // The folds name every category: no second list of them in the margin.
  await expect(page.getByRole('complementary', { name: 'Categories' })).toHaveCount(0);

  // Far down the list, the search is still there, right under the header.
  const find = page.getByRole('searchbox', { name: 'Find a tool or an address' });
  await page.locator('#missing').scrollIntoViewIfNeeded();
  await expect(find).toBeInViewport();
  const [header, box] = await Promise.all([page.locator('.site-header').boundingBox(), page.locator('.finder').boundingBox()]);
  expect(Math.abs(box!.y - (header!.y + header!.height))).toBeLessThan(2);
  await find.fill('hotjar');
  await expect(page.getByRole('link', { name: 'Hotjar', exact: true })).toBeInViewport();

  // A link from elsewhere (/vendors#category-…) opens its category, below the header and the search.
  await find.fill('');
  await page.goto('/vendors#category-payments');
  const payments = page.locator('#category-payments');
  await expect(payments.locator('details')).toHaveAttribute('open', '');
  const [heading, bar] = await Promise.all([payments.locator('summary').boundingBox(), page.locator('.finder').boundingBox()]);
  expect(heading!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  expect(errors).toEqual([]);
});

test('Find my CSP uses the full width, for its tabs and drawings and for its text', async ({ page, isMobile }) => {
  test.skip(isMobile, 'one column on phones');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/find-my-csp#devtools');
  const steps = (await page.locator('#browser-chrome .steps').boundingBox())!;
  const drawing = (await page.locator('#browser-chrome figure').boundingBox())!;
  // Side by side: the drawing starts right of the steps, at the same height.
  expect(drawing.x).toBeGreaterThan(steps.x + steps.width);
  expect(Math.abs(drawing.y - steps.y)).toBeLessThan(40);
  const tabs = (await page.getByRole('tablist', { name: 'Ways to find your policy' }).boundingBox())!;
  expect(tabs.width).toBeGreaterThan(1100);
  // Text runs the column's width too, down to the last list.
  for (const text of ['.lead', '.pitfalls dl']) expect((await page.locator(text).boundingBox())!.width).toBeGreaterThan(1100);
});

test('tabs on static pages are in place from the first paint, so the panels never collapse under the reader', async ({ page, browser, baseURL }) => {
  // The page's scripts are held: the tab list and a single panel show anyway.
  await page.route('**/_astro/*.js', () => {});
  await page.goto('/find-my-csp', { waitUntil: 'commit' });
  const methods = page.getByRole('tablist', { name: 'Ways to find your policy' });
  await expect(methods).toBeVisible();
  await expect(page.locator('#console')).toBeVisible();
  await expect(page.locator('#terminal')).toBeHidden();
  // The panel the address names, when there is one.
  await page.goto('/find-my-csp#terminal', { waitUntil: 'commit' });
  await expect(page.locator('#terminal')).toBeVisible();
  await expect(page.locator('#console')).toBeHidden();
  await page.goto('/reporting', { waitUntil: 'commit' });
  await expect(page.locator('#current')).toBeVisible();
  await expect(page.locator('#legacy')).toBeHidden();

  // Without JavaScript the page reads top to bottom: every panel, no tab list.
  const noJs = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const plain = await noJs.newPage();
  await plain.goto('/find-my-csp');
  await expect(plain.locator('.methods > [role=tablist]')).toBeHidden();
  for (const id of ['console', 'devtools', 'source', 'terminal', 'errors']) await expect(plain.locator(`#${id}`)).toBeVisible();
  await noJs.close();
});

test('the catalogue search field is there from the first paint, so it never pushes the tools down', async ({ page, browser, baseURL }) => {
  // Hold the page's scripts: the field shows anyway, so nothing moves when they arrive.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/_astro/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/vendors', { waitUntil: 'commit' });
  const find = page.getByRole('searchbox', { name: 'Find a tool or an address' });
  await expect(find).toBeVisible();
  // What was typed before the script loaded is searched once it runs.
  await find.fill('goo');
  release();
  await expect(page.locator('[data-name="hotjar"]')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Google Tag Manager' })).toBeVisible();

  // Without JavaScript the field can't work: it stays hidden, and every tool shows.
  const noJs = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const plain = await noJs.newPage();
  await plain.goto('/vendors');
  await expect(plain.locator('[data-finder]')).toBeHidden();
  await expect(plain.locator('[data-name="hotjar"]')).toBeAttached();
  await noJs.close();
});

test('the catalogue finds a tool, and a tool page shows each line once with what it is for', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/vendors');
  const hotjar = page.locator('[data-name="hotjar"]');
  // The date the entry was last checked, written out (it changes with each check).
  await expect(hotjar).toContainText(/Checked [A-Z][a-z]{2} \d{1,2}, \d{4}/);
  await expect(hotjar.locator('.chip.unsafe')).toHaveText("'unsafe-inline'");

  await page.getByRole('searchbox', { name: 'Find a tool or an address' }).fill('goo');
  await expect(hotjar).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Session replay & heatmaps' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Google Tag Manager' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Find a tool or an address' }).fill('nothing like this');
  await expect(page.getByText('No tool matches.')).toBeVisible();

  await page.goto('/vendors/hotjar');
  const box = page.locator('.code-block', { hasText: 'Add to your policy' });
  await expect(box.locator('.annotated li').first()).toContainText('Loads the tracking script.');
  await box.getByRole('button', { name: 'Copy this' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^script-src https:\/\/static\.hotjar\.com https:\/\/script\.hotjar\.com 'unsafe-inline';\n/);
  await expect(page.locator('table')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a tool's page gives the lines first, says which are optional, then what is good to know", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/vendors/adyen');
  const headings = await page.locator('article h2').allTextContents();
  // The lines to add come before the notes on how the entry was checked.
  expect(headings.indexOf('Good to know')).toBeGreaterThan(headings.indexOf('Click to Pay'));
  expect(headings[0]).toBe('Drop-in and Components');
  const section = (name: string) => page.locator('section', { has: page.getByRole('heading', { name, exact: true }) });
  await expect(section('Google Pay')).toContainText('Add these lines only if you use it.');
  await expect(section('Drop-in and Components')).not.toContainText('only if you use it');
  await expect(section('Good to know')).toContainText('Checked by hand');

  await page.goto('/fr/vendors/adyen');
  await expect(page.getByRole('heading', { name: 'Bon à savoir' })).toBeVisible();
  await expect(page.locator('section', { has: page.getByRole('heading', { name: 'Google Pay', exact: true }) })).toContainText("N'ajoutez ces lignes que si vous l'utilisez.");
  expect(errors).toEqual([]);
});

test('the catalogue finds the tool behind an address, and the lines that cover it', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/vendors');
  const find = page.getByRole('searchbox', { name: 'Find a tool or an address' });
  const contentsquare = page.locator('[data-name="contentsquare"]');

  // An address copied from a console message: only the tool and the line that cover it show.
  await find.fill("'https://cdn.us.heap-api.com/js/heap.js'.");
  await expect(page.locator('[data-name]:not([hidden])')).toHaveCount(1);
  await expect(contentsquare.locator('.uses li:not([hidden])')).toHaveText([
    'https://cdn.us.heap-api.com in script-src, for Product Analytics (Heap), US data centre.',
    'https://cdn.us.heap-api.com in script-src, for Product Analytics (Heap), EU data centre.',
  ]);
  await expect(page.locator('.near')).toBeHidden();

  // One address in several directives of one feature reads as one line.
  await find.fill('heapanalytics.com');
  await expect(contentsquare.locator('.uses li:not([hidden])')).toContainText([
    'https://heapanalytics.com in connect-src, for Heap SDK v4 (older).',
    'https://heapanalytics.com in script-src, connect-src, img-src, style-src, and font-src, for Heap Visual Labeler.',
  ]);

  // A domain no tool uses itself: the tools using addresses under it, said so.
  await find.fill('google.com');
  await expect(page.locator('.near')).toHaveText('No tool uses google.com itself. These tools use addresses under it.');
  await expect(page.locator('[data-name="google ads"] .uses li:not([hidden])').first()).toContainText('https://www.google.com in');
  await expect(contentsquare).toBeHidden();

  // An address the catalogue doesn't know.
  await find.fill('cdn.my-own-site.com');
  await expect(page.locator('[data-name]:not([hidden])')).toHaveCount(0);
  await expect(page.getByText("No tool in the catalogue uses cdn.my-own-site.com. It may belong to your own site")).toBeVisible();

  // Back to a name: no address lines.
  await find.fill('content');
  await expect(contentsquare).toBeVisible();
  await expect(contentsquare.locator('.uses')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the address search speaks French on French pages', async ({ page }) => {
  await page.goto('/fr/vendors');
  await page.getByRole('searchbox', { name: 'Trouver un outil ou une adresse' }).fill('csxd.contentsquare.net');
  // Its own frame line, and the wildcard lines that cover it too.
  await expect(page.locator('[data-name="contentsquare"] .uses li:not([hidden])')).toContainText([
    '*.contentsquare.net dans script-src et connect-src, pour Experience Analytics.',
    'csxd.contentsquare.net dans frame-src, pour Suivi entre domaines (cadre hébergé par Contentsquare).',
  ]);
});

test('a screen reader hears which tools use an address, once typing pauses, and the line that covers it', async ({ page }) => {
  await page.goto('/vendors');
  const find = page.getByRole('searchbox', { name: 'Find a tool or an address' });
  const live = async (action: () => Promise<void>) => (await announced(page, action)).filter((p) => /^(polite|assertive):/.test(p));
  expect(await live(async () => {
    await find.fill('t.contentsquare.net');
    await page.waitForTimeout(600);
  })).toEqual(['polite: t.contentsquare.net is used by Contentsquare.']);
  expect(await live(async () => {
    await find.fill('google.com');
    await page.waitForTimeout(600);
  })).toEqual(['polite: No tool uses google.com itself. Addresses under it are used by Google Tag Manager, Google Analytics 4, Google Ads, Adyen Web (Drop-in and Components), Google reCAPTCHA, and Google Maps JavaScript API.']);
  expect(await live(async () => {
    await find.fill('goo');
    await page.waitForTimeout(600);
  })).toEqual(['polite: Found: Google Tag Manager, Google Analytics 4, Google Ads, Google reCAPTCHA, Google Fonts, Google Hosted Libraries, and Google Maps JavaScript API.']);
  await expect(find).toBeFocused();

  await find.fill('csxd.contentsquare.net');
  // The virtual reader marks where code starts and ends; the words come in the order of the sentence.
  const heard = (await readAloud(page, '[data-name="contentsquare"]')).join(' ').replace(/\s*(?:code|end of code)\s*/g, ' ').replace(/ ,/g, ',');
  expect(heard).toContain('csxd.contentsquare.net in frame-src, for Cross-domain tracking (frame hosted by Contentsquare).');
});

test('the catalogue folds each category, naming its tools, and a search opens those with a match', async ({ page }) => {
  await page.goto('/vendors');
  const fold = (name: string) => page.locator('section[data-group]').filter({ has: page.getByRole('heading', { name, exact: true }) }).locator('details');
  const analytics = fold('Analytics');
  const libraries = fold('Libraries & frameworks');

  // Folded: the category stays a heading, said with its count and the names of its tools.
  const heard = await readAloud(page, 'section[data-group]:nth-of-type(2) summary');
  expect(heard).toEqual(expect.arrayContaining(['heading, Analytics, level 2', '9 tools', 'Amplitude, Cloudflare Web Analytics, Google Analytics 4, HubSpot, Matomo (on your own server), Piano Analytics, Piwik PRO, PostHog, and Segment (Analytics.js)']));
  await expect(page.getByRole('link', { name: 'Amplitude' })).toBeHidden();

  // Opened from the keyboard.
  await analytics.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(analytics).toHaveAttribute('open');
  await expect(page.getByRole('link', { name: 'Amplitude' })).toBeVisible();

  // A search opens the categories with a match, and only those show.
  const find = page.getByRole('searchbox', { name: 'Find a tool or an address' });
  await find.fill('jquery');
  await expect(libraries).toHaveAttribute('open');
  await expect(page.getByRole('link', { name: 'jQuery' })).toBeVisible();
  await expect(analytics.locator('xpath=..')).toBeHidden();

  // Cleared: what the visitor opened stays open, what the search opened folds back.
  await find.fill('');
  await expect(analytics).toHaveAttribute('open');
  await expect(libraries).not.toHaveAttribute('open');
});

test("a tool page shows an account address as its example, and says to replace it", async ({ page }) => {
  await page.goto('/vendors/matomo');
  await expect(page.locator('.field-note')).toContainText('Your Matomo address: in the lines below, matomo.example.com stands for it.');
  await expect(page.locator('.code-block').first()).toContainText('script-src https://matomo.example.com');
  // The Tools page names what it needs, though the lines wait on the address.
  await page.goto('/vendors');
  await expect(page.locator('[data-name="matomo (on your own server)"] .needs')).toContainText('script-src');
});

test('an address a tool no longer documents still finds it, said as such, and its page sets the lines apart', async ({ page }) => {
  await page.goto('/vendors');
  await page.getByRole('searchbox', { name: 'Find a tool or an address' }).fill('acme.containers.piwik.pro');
  const uses = page.locator('[data-name="piwik pro"] [data-uses]');
  await expect(uses).toContainText('https://*.containers.piwik.pro in script-src and connect-src, an address the tool no longer documents.');
  // Search engines don't quote them; the current lines stay quotable.
  await expect(uses.locator('.former [data-nosnippet]')).toHaveCount(2);
  await expect(page.locator('[data-uses] li:not(.former) [data-nosnippet]')).toHaveCount(0);
  await page.goto('/vendors/piwik-pro');
  // The lines to add use the account's own domains; the old ones follow, under their own heading, with nothing to copy.
  await expect(page.locator('.code-block').first()).toContainText('script-src https://containers.example.com');
  const former = page.locator('section.former[data-nosnippet]');
  await expect(page.locator('[data-nosnippet]')).toHaveCount(1);
  await expect(former.getByRole('heading', { level: 2 })).toHaveText('Addresses Piwik PRO no longer documents');
  await expect(former).toContainText('connect-src https://*.containers.piwik.pro https://*.piwik.pro');
  await expect(former.getByRole('button', { name: 'Copy this' })).toHaveCount(0);
  const heard = (await readAloud(page, 'section.former')).join(' ');
  expect(heard).toContain('No longer documented');
  await page.goto('/fr/vendors/piwik-pro');
  await expect(page.locator('section.former h2')).toHaveText('Adresses que Piwik PRO ne documente plus');
});

test('the address search knows every intake address a tool lists to pick from', async ({ page }) => {
  await page.goto('/vendors');
  await page.getByRole('searchbox', { name: 'Find a tool or an address' }).fill('browser-intake-datadoghq.eu');
  await expect(page.locator('[data-name="datadog rum"]')).toBeVisible();
  await expect(page.locator('[data-name="datadog rum"] [data-uses]')).toContainText('https://browser-intake-datadoghq.eu in connect-src');
  await page.goto('/vendors/datadog-rum');
  await expect(page.locator('.field-options')).toContainText('EU1 (datadoghq.eu): browser-intake-datadoghq.eu');
});

test("the address search finds any of Google's country domains, and the tool's page folds the list", async ({ page }) => {
  await page.goto('/vendors');
  const ads = page.locator('[data-name="google ads"] [data-uses]');
  const search = page.getByRole('searchbox', { name: 'Find a tool or an address' });
  const heard = await announced(page, async () => {
    await search.fill('www.google.co.uk');
    await page.waitForTimeout(600);
  });
  expect(heard).toContain('polite: www.google.co.uk is used by Google Analytics 4 and Google Ads.');
  // The line shows the address searched for, not the list's first one, and follows the next search.
  await expect(ads).toContainText('https://www.google.co.uk in img-src and connect-src');
  await search.fill('www.google.fr');
  await expect(ads).toContainText('https://www.google.fr in img-src and connect-src');
  await expect(page.locator('[data-name="google analytics 4"] [data-uses]')).toContainText('https://*.google.fr');

  await page.goto('/vendors/google-ads');
  await expect(page.locator('.code-block').first()).toContainText('https://www.google.fr');
  const values = page.locator('.field-values');
  await expect(values.locator('p')).toBeHidden();
  await values.getByText('The 187 domains it can be').click();
  await expect(values).toContainText('google.co.uk');
  expect((await readAloud(page, '.field-values')).join(' ')).toContain('The 187 domains it can be');
});

test('a tool that puts the site at risk says so in words, in the catalogue and on its page', async ({ page }) => {
  await page.goto('/vendors');
  // The highlight repeats what the words say.
  expect((await readAloud(page, '[data-name="jsdelivr"]')).join(' ')).toContain('Risky for your site');
  expect((await readAloud(page, '[data-name="hotjar"]')).join(' ')).not.toContain('Risky');

  await page.goto('/vendors/jsdelivr');
  const heard = (await readAloud(page, 'main')).join(' ').replace(/\s*(?:strong|end of strong)\s*/g, ' ').replace(/ :/g, ':');
  expect(heard).toContain('Risk: Allowing all of jsDelivr lets code from anyone run on your site.');
  // Heard before the button to check a policy against the tool.
  expect(heard.indexOf('Risk:')).toBeLessThan(heard.indexOf('Check jsDelivr against my policy'));
});

test('find my CSP shows one method at a time', async ({ page }) => {
  await page.goto('/find-my-csp');
  await expect(page.locator('#console')).toBeVisible();
  await expect(page.locator('#terminal')).toBeHidden();

  // The snippet is visible and copied from inside its box.
  const snippetBox = page.locator('.code-block', { has: page.locator('#snippet') });
  await expect(snippetBox.locator('.snippet-preview')).toBeVisible();
  await snippetBox.getByRole('button', { name: 'Copy this' }).click();
  await expect(snippetBox.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await snippetBox.locator('#snippet').textContent());

  await page.getByRole('tab', { name: /Network tab/ }).click();
  await expect(page).toHaveURL(/#devtools$/);
  await expect(page.locator('#console')).toBeHidden();
  // Chromium: the Chrome & Edge steps are selected for the reader.
  await expect(page.getByRole('tab', { name: 'Chrome & Edge' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#browser-firefox')).toBeHidden();

  // Deep links open the right method.
  await page.goto('/find-my-csp#terminal');
  await expect(page.locator('#terminal')).toBeVisible();
});

test("find my CSP's terminal method points to the command line tool, with a command it has", async ({ page }) => {
  for (const [path, locale] of [['/find-my-csp#terminal', 'en'], ['/fr/find-my-csp#terminal', 'fr']] as const) {
    await page.goto(path);
    const terminal = page.locator('#terminal');
    const command = (await terminal.locator('.code-block pre').last().textContent())!.trim();
    const [, , name, ...rest] = command.split(/\s+/);
    const check = reference(locale).commands.find((c) => c.name === name)!;
    expect(check, command).toBeDefined();
    for (const option of rest.filter((w) => w.startsWith('--'))) {
      expect(check.options.map((o) => o.name), command).toContain(option.slice(2));
    }
    // The link stays in the page's language.
    await expect(terminal.locator('.note a[href$="/cli"]')).toHaveAttribute('href', locale === 'fr' ? '/fr/cli' : '/cli');
  }
});

test('the find-my-csp snippet works in the DevTools console, copy() included', async ({ page }) => {
  // Serve a page with a known header and meta policy, then run the snippet shown on /find-my-csp.
  await page.route('http://fixture.test/', (route) =>
    route.fulfill({
      headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'" },
      body: `<html><head><meta http-equiv="Content-Security-Policy" content="img-src *"></head><body></body></html>`,
    }),
  );
  await page.goto('/find-my-csp');
  const snippet = await page.locator('#snippet').textContent();
  await page.goto('http://fixture.test/');

  // Evaluate it the way the DevTools console does: with the console helpers (copy, $0…) in scope.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Runtime.enable');
  const copied: unknown[] = [];
  const logs: string[] = [];
  cdp.on('Runtime.inspectRequested', (e) => e.hints?.copyToClipboard && copied.push(e.object.value));
  cdp.on('Runtime.consoleAPICalled', (e) => logs.push(e.args.map((a) => a.value).join(' ')));
  const { result } = await cdp.send('Runtime.evaluate', { expression: snippet!, includeCommandLineAPI: true, replMode: true });
  // Firefox only honours copy() calls made before the pasted code ends: the snippet must not wait for anything.
  expect(result.type).toBe('string');

  // What the user sees: the policy printed, then copied to the clipboard by DevTools.
  const expected = `Content-Security-Policy: default-src 'self'\n<meta http-equiv="Content-Security-Policy" content="img-src *">`;
  await expect.poll(() => copied).toEqual([expected]);
  expect(logs).toEqual([expected, 'Copied to your clipboard.']);
});

test('the reporting guide shows one report format at a time', async ({ page }) => {
  await page.goto('/reporting');
  await expect(page.locator('.code-block')).toContainText('Reporting-Endpoints: csp="https://reports.example.com/csp"');
  await expect(page.locator('#current')).toContainText('"type": "csp-violation"');
  await expect(page.locator('#legacy')).toBeHidden();
  await page.getByRole('tab', { name: 'report-uri (older)' }).click();
  await expect(page.locator('#legacy')).toContainText('"csp-report"');
  await expect(page.locator('#current')).toBeHidden();
});

test('every keyword has its page, linked from the directives', async ({ page }) => {
  await page.goto('/directives');
  const keywords = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Keywords', exact: true }) });
  await expect(keywords.getByRole('link', { name: "'unsafe-eval'" })).toHaveAttribute('href', '/keywords/unsafe-eval');
  const addresses = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Kinds of address', exact: true }) });
  await expect(addresses.getByRole('link', { name: 'https:', exact: true })).toHaveAttribute('href', '/keywords/https');
  expect(await page.locator('main a[href^="/keywords/"]').count()).toBe(22);

  await page.getByRole('link', { name: "'unsafe-eval'" }).click();
  await expect(page.locator('h1')).toHaveText("'unsafe-eval'");
  await expect(page.locator('.title')).toHaveText('Code from text');
  await expect(page.getByRole('heading', { name: 'For developers' })).toBeVisible();
  await expect(page.getByText('Allows eval(), new Function()')).toBeVisible();
  await expect(page.getByRole('link', { name: 'All directives and keywords' })).toHaveAttribute('href', '/directives');
  // A keyword page belongs to the reference in the menu.
  await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('banner').getByRole('link', { name: /^Directives and keywords / }).last()).toHaveAttribute('aria-current', 'page');

  await page.goto('/fr/keywords/unsafe-eval');
  await expect(page.locator('h1')).toHaveText("'unsafe-eval'");
  await expect(page.getByRole('heading', { name: 'Pour les développeurs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Toutes les directives et tous les mots-clés' })).toHaveAttribute('href', '/fr/directives');

  // Keywords a guide is about point to it; the glossary points to its keyword.
  await page.goto('/fr/keywords/nonce');
  await expect(page.getByRole('link', { name: 'passer aux nonces' })).toHaveAttribute('href', '/fr/nonces');
  await page.goto('/learn');
  await expect(page.getByRole('link', { name: 'What it allows' })).toHaveAttribute('href', '/keywords/unsafe-inline');
});

test('rules browsers dropped or never shipped wait in one folded group, which a search opens', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/directives');
  const section = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const old = section('Old or never shipped');
  await expect(old.locator('[data-entry] dt code')).toHaveText(['prefetch-src', 'block-all-mixed-content', 'plugin-types', 'navigate-to', 'require-sri-for']);
  await expect(old.getByRole('link', { name: 'navigate-to' })).toBeHidden();
  // Deprecated but still how Firefox and Safari report: with the current rules.
  await expect(section('Reporting').getByRole('link', { name: 'report-uri' })).toBeVisible();
  await expect(section('What the page can load').getByRole('link', { name: 'prefetch-src' })).toHaveCount(0);

  await old.getByText('Show the 5 rules').click();
  await expect(old.getByRole('link', { name: 'navigate-to' })).toBeVisible();
  await page.reload();
  await page.getByRole('searchbox', { name: 'Find a directive, a keyword or a word' }).fill('navigate-to');
  await expect(old.getByRole('link', { name: 'navigate-to' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the directives and keywords can be searched, by name, title or a word of their explanations', async ({ page, browser, baseURL }) => {
  const errors = watchErrors(page);
  await page.goto('/directives');
  const find = page.getByRole('searchbox', { name: 'Find a directive, a keyword or a word' });
  const entries = page.locator('main [data-group] [data-entry]:visible dt code');
  const guides = page.getByRole('navigation', { name: 'Guides about it' });
  const contents = page.getByRole('complementary', { name: 'On this page' });

  // However the keyword is typed, its own entries only, not every explanation that mentions it.
  for (const query of ['unsafe-eval', "'unsafe eval'", 'UNSAFE-EVAL']) {
    await find.fill(query);
    await expect(entries).toHaveText(["'unsafe-eval'", "'wasm-unsafe-eval'"]);
  }
  await expect(page.getByRole('heading', { name: 'Keywords', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What the page can load' })).toBeHidden();
  await expect(guides.getByRole('link', { name: 'Trusted Types' })).toHaveAttribute('href', '/trusted-types');
  if (await contents.isVisible()) {
    await expect(contents.getByRole('link', { name: 'Keywords' })).toBeVisible();
    await expect(contents.getByRole('link', { name: 'Reporting' })).toBeHidden();
  }

  // A word that is no name nor title finds the explanations that use it; a guide's subject finds the guide.
  await find.fill('innerHTML');
  await expect(entries).toHaveText(['require-trusted-types-for']);
  await find.fill('nonce');
  await expect(guides.getByRole('link', { name: 'Moving to nonces' })).toBeVisible();
  await expect(guides.getByRole('link', { name: 'Trusted Types' })).toBeHidden();
  await find.fill('nothing like this');
  await expect(entries).toHaveCount(0);
  await expect(guides).toBeHidden();
  await expect(page.getByText('No directive or keyword matches.')).toBeVisible();
  await find.fill('');
  // Every row is back, the old rules among them, whether their fold is open or not.
  expect(await page.locator('main [data-group] [data-entry]:not([hidden])').count()).toBeGreaterThan(50);
  await expect(page.getByText('No directive or keyword matches.')).toBeHidden();

  // In French, accents or not.
  await page.goto('/fr/directives');
  const trouver = page.getByRole('searchbox', { name: 'Trouver une directive, un mot-clé ou un mot' });
  await trouver.fill('empreinte');
  await expect(entries.first()).toHaveText("'sha256-…'");
  await trouver.fill('genere');
  await expect(entries).toContainText(['blob:']);
  expect(errors).toEqual([]);

  // Without JavaScript the field can't work: it stays hidden, and every row shows.
  const noJs = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const plain = await noJs.newPage();
  await plain.goto('/directives');
  await expect(plain.locator('[data-finder]')).toBeHidden();
  await expect(plain.getByRole('link', { name: "'unsafe-eval'" })).toBeVisible();
  await noJs.close();
});

test('a screen reader hears what the directives search found, once typing pauses', async ({ page }) => {
  await page.goto('/directives');
  const find = page.getByRole('searchbox', { name: 'Find a directive, a keyword or a word' });
  const live = async (action: () => Promise<void>) => (await announced(page, action)).filter((p) => /^(polite|assertive):/.test(p));
  expect(await live(async () => {
    await find.fill('unsafe-eval');
    await page.waitForTimeout(600);
  })).toEqual(["polite: Found: 'unsafe-eval' and 'wasm-unsafe-eval'. Guides: Trusted Types."]);
  expect(await live(async () => {
    await find.fill('nothing like this');
    await page.waitForTimeout(600);
  })).toEqual(['polite: No directive or keyword matches. Try another word.']);
  await expect(find).toBeFocused();
});

test('the reporting directives point to the reporting guide', async ({ page }) => {
  for (const name of ['report-to', 'report-uri']) {
    await page.goto(`/fr/directives/${name}`);
    await expect(page.getByRole('link', { name: 'voir ce que bloque votre politique' })).toHaveAttribute('href', '/fr/reporting');
  }
});

test('the nonce guide shows one stack at a time, and the analyzer points to it', async ({ page }) => {
  await page.goto('/nonces');
  await expect(page.locator('#node')).toContainText("crypto.randomBytes(16).toString('base64')");
  await expect(page.locator('#django')).toBeHidden();
  await page.getByRole('tab', { name: 'Django' }).click();
  await expect(page.locator('#django')).toContainText('CSP.STRICT_DYNAMIC');
  await expect(page.locator('#node')).toBeHidden();
  await expect(page).toHaveURL(/#django$/);

  await page.goto('/fr/directives/script-src');
  await expect(page.getByRole('link', { name: 'passer aux nonces' })).toHaveAttribute('href', '/fr/nonces');

  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("default-src 'self'; script-src 'self' 'unsafe-inline'");
  await page.getByRole('tab', { name: /Report/ }).click();
  await page.getByRole('radio', { name: 'Security' }).click();
  await expect(page.getByRole('link', { name: 'move to nonces' }).first()).toHaveAttribute('href', '/nonces');
});

test("the command line's page lists every command and option the command has, with the version that added it", async ({ page }) => {
  const errors = watchErrors(page);
  for (const locale of ['en', 'fr'] as const) {
    const { commands, global } = reference(locale);
    await page.goto(locale === 'en' ? '/cli' : '/fr/cli');
    const since = (version: string) => (locale === 'en' ? `Since ${version}` : `Depuis la ${version}`);
    for (const command of commands) {
      const section = page.getByRole('region', { name: command.name, exact: true });
      await expect(section.getByRole('heading', { level: 3 })).toHaveText(command.name);
      await expect(section.locator('.usage')).toHaveText(command.usage);
      await expect(section.getByText(command.text)).toContainText(since(command.since));
      for (const option of command.options) {
        await expect(section.locator('dt', { hasText: option.usage })).toHaveCount(1);
        await expect(section.locator(`dt:has-text("${option.usage}") + dd`)).toHaveText(`${option.text} ${since(option.since)}`);
      }
    }
    const every = page.getByRole('region', { name: locale === 'en' ? 'Every command' : 'Toutes les commandes' });
    for (const option of global) await expect(every.locator(`dt:has-text("${option.usage}") + dd`)).toHaveText(`${option.text} ${since(option.since)}`);
    // Options wrap after a separator, never inside a word.
    expect(await page.locator('.options dt code wbr').count()).toBeGreaterThan(5);
  }
  // The developers' page leads to it, in the page's language.
  await page.goto('/fr/developers');
  await expect(page.getByRole('link', { name: "Comment l'utiliser, et toutes ses options" })).toHaveAttribute('href', '/fr/cli');
  await page.goto('/developers');
  await expect(page.getByRole('complementary', { name: 'Read next' }).getByRole('link', { name: /^The command line/ })).toHaveAttribute('href', '/cli');
  expect(errors).toEqual([]);
});

test("the MCP server's page explains every tool the server has, with the version that added it, in each language", async ({ page }) => {
  const errors = watchErrors(page);
  for (const [path, since, heading] of [
    ['/mcp', 'Since', 'What leaves your machine'],
    ['/fr/mcp', 'Depuis la', 'Ce qui quitte votre machine'],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('.tools dt')).toHaveText(Object.keys(TOOLS));
    for (const [i, version] of Object.values(TOOLS).entries()) await expect(page.locator('.tools dd').nth(i)).toHaveText(new RegExp(`^.{40,} ${since} ${version.replaceAll('.', '\\.')}$`));
    await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
  }
  // One command per box: copying one never brings another assistant's.
  await page.goto('/mcp');
  await page.locator('.code-block', { hasText: 'for Codex' }).getByRole('button', { name: 'Copy this' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('codex mcp add csp-explained -- npx -y @csp-explained/mcp');
  // The developers' page and the command line's lead to it, in the page's language.
  await page.goto('/fr/developers');
  await expect(page.getByRole('link', { name: "Comment l'ajouter, et ce qui quitte votre machine" })).toHaveAttribute('href', '/fr/mcp');
  await page.goto('/cli');
  await expect(page.getByRole('complementary', { name: 'Read next' }).getByRole('link', { name: /^For AI assistants/ })).toHaveAttribute('href', '/mcp');
  expect(errors).toEqual([]);
});
