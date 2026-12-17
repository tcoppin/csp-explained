/** The analyzer (home page): reading a policy, its views, tools, reports, links and history. */
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { test, expect, said, literally, watchErrors, openAnalyzer, pickTool, policyAction, readAloud, announced, tooWide, paste, stubPrint, printed, CONSOLE, POLICY, FORMER_POLICY, HELLO, HELLO_HASH } from './helpers';

test('explains a policy, checks a tool and writes the IT request', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);

  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await expect(page.locator('.policy .line')).toHaveCount(4);

  // Clicking a token explains it.
  await page.locator('.policy').getByRole('button', { name: "'self'" }).first().click();
  await expect(page.locator('.explanation')).toContainText('Your own site');

  // The editor folds into a summary once done.
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Your policy' })).toBeVisible();
  await expect(page.locator('.summary')).toContainText('4 rules');

  // Check a tool: the tab shows how many are blocked.
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Google Tag Manager');
  await expect(page.locator('.vendor-result')).toContainText('Blocked by this policy');
  await expect(page.getByRole('tab', { name: /Will my tools work/ })).toContainText('1 blocked');

  // The message for IT contains the missing domain and can be copied.
  await page.getByRole('button', { name: 'Write the request to IT' }).click();
  await expect(page.getByRole('tab', { name: 'Report' })).toHaveAttribute('aria-selected', 'true');
  const message = page.locator('textarea.message');
  await expect(message).toHaveValue(literally(said('report.simple.changeCreate', { directive: 'connect-src', values: 'https://www.googletagmanager.com' })));
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();

  // Other audiences get their own report.
  await page.getByRole('radio', { name: /Developers/ }).click();
  await expect(page.locator('pre.diff')).toContainText('+ connect-src');

  // Server snippets use the same in-box copy control as other code blocks.
  const snippetBox = page.locator('.code-block', { hasText: 'Add to your nginx server block' });
  await snippetBox.getByRole('button', { name: 'Copy this' }).click();
  await expect(snippetBox.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^add_header Content-Security-Policy ".*googletagmanager.*" always;$/);
  await page.getByRole('radio', { name: /Security/ }).click();
  await expect(page.locator('.findings').first()).toBeVisible();

  expect(errors).toEqual([]);
});

test('a tool the enforced policy allows but the report-only policy would report shows as such', async ({ page }) => {
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill("Content-Security-Policy: default-src * data: 'unsafe-inline'\nContent-Security-Policy-Report-Only: default-src 'self'");
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Google Tag Manager');
  await expect(page.locator('.vendor-result')).toContainText('Works, but would be reported');
  await expect(page.locator('.vendor-result')).toContainText('It works, but the report-only policy would still report it.');
  await expect(page.getByRole('tab', { name: /Will my tools work/ })).toContainText('1 reported');
});

test('counts usage without ever sending the policy', async ({ page, context, sent }) => {
  await openAnalyzer(page);
  await expect.poll(sent).toEqual(['n=visit&page=%2F']);

  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect.poll(sent).toContain('n=example');

  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await expect.poll(sent).toContain('n=analyze');

  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Google Tag Manager');
  await expect.poll(sent).toContain('n=tool&tool=google-tag-manager');

  await page.getByRole('button', { name: 'Write the request to IT' }).click();
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect.poll(sent).toContain('n=copy-report&audience=simple&kind=message');

  // A share link opened elsewhere counts as such; moving within the site isn't a new visit.
  const other = await context.newPage();
  await openAnalyzer(other, page.url().replace(/^.*?\/\/[^/]+/, ''));
  await expect.poll(sent).toContain('n=shared');
  await policyAction(other, 'button', 'Clear');
  const starts = other.getByRole('region', { name: 'Other ways to start' });
  await expect(starts.getByRole('link')).toHaveText(['Find my CSP', 'Build a policy', 'Read reports']);
  await expect(starts.getByRole('link', { name: 'Read reports' })).toHaveAttribute('href', '/reports');
  await starts.getByRole('link', { name: 'Find my CSP' }).click();
  await other.locator('.code-block', { has: other.locator('#snippet') }).getByRole('button', { name: 'Copy this' }).click();
  await expect.poll(sent).toContain('n=copy-snippet');

  expect(sent().filter((q) => q.startsWith('n=visit'))).toHaveLength(2);
  expect(sent().filter((q) => q === 'n=analyze')).toHaveLength(1);
  for (const q of sent()) expect(q).not.toMatch(/self|googletagmanager\.com|src/);
});

test('a pasted console is explained message by message, with the tool behind each address and the line to use', async ({ page, sent }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(CONSOLE);
  await expect(page.locator('.issue')).toHaveText('This is a message from the browser console, not a policy. What it means is below.');
  await expect(page.getByRole('heading', { name: 'What the 6 messages say' })).toBeVisible();
  await expect(page.locator('.policy')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Other ways to start' })).toHaveCount(0);
  const item = (name: string) => page.locator('.violation', { has: page.getByRole('heading', { name, exact: true }) });

  // One line per rule first, with everything the messages under it need: copying one never drops another.
  const lines = page.locator('.violation-lines');
  await expect(lines.getByRole('heading', { name: 'What to change in your policy' })).toBeVisible();
  // Never 'unsafe-eval': it weakens the policy for everyone, so it waits under its message, folded.
  await expect(lines.locator('figcaption > span')).toHaveText(['Replace your script-src rule with', 'Add this rule to your policy']);
  await expect(lines.locator('pre')).toHaveText([
    "script-src 'self' 'nonce-REPLACE_PER_PAGE' https://cdn.us.heap-api.com 'sha256-+8XQnhHQWnHaF/HSXaiQd7BngX+tkgoz78JBKQfBTRg='",
    "connect-src 'self' https://*.google-analytics.com",
  ]);
  await lines.getByRole('button', { name: 'Copy this' }).first().click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "script-src 'self' 'nonce-REPLACE_PER_PAGE' https://cdn.us.heap-api.com 'sha256-+8XQnhHQWnHaF/HSXaiQd7BngX+tkgoz78JBKQfBTRg='",
  );
  await expect(lines).toContainText('Your policy has no connect-src yet, so the browser used default-src.');

  // A tool's address: the tool, and the line that allows it.
  const heap = item(said('violations.what.script', { host: 'cdn.us.heap-api.com' }));
  await expect(heap.locator('.violation-status')).toHaveText('Blocked by script-src.');
  await expect(heap.getByRole('link', { name: 'Contentsquare' })).toHaveAttribute('href', '/vendors/contentsquare');
  await expect(heap).toContainText('The script-src line above allows it.');

  // Blocked by default-src, repeats counted once.
  await expect(item(said('violations.what.connect', { host: 'region1.google-analytics.com' })).locator('.violation-status')).toHaveText('Blocked by default-src. Seen 2 times.');

  // Inline code with the hash the browser gave; eval only reported, with its cost; an extension set apart.
  await expect(item(said('violations.what.inline-script', { count: 1 })).first()).toContainText('The script-src line above allows it.');
  const evalItem = item(said('violations.what.eval'));
  await expect(evalItem.locator('.violation-status')).toHaveText('Not blocked: your report-only policy reported it under script-src.');
  await expect(evalItem).toContainText("The safest way is code that doesn't build code from text");
  await expect(evalItem.locator('.violation-risk')).toBeHidden();
  await evalItem.getByText('A quicker way, less safe').click();
  await expect(evalItem.locator('.violation-risk')).toContainText("'unsafe-eval' lets every script on the page run code built from text");
  await expect(evalItem.locator('figcaption > span')).toHaveText('If you accept that, replace your script-src rule in your report-only policy with');
  await expect(evalItem.locator('pre')).toHaveText("script-src 'self' 'nonce-REPLACE_PER_PAGE' 'unsafe-eval'");
  await expect(item(said('violations.what.extension'))).toContainText('Nothing to change in your policy.');
  await expect(item(said('violations.what.extension')).locator('.code-block')).toHaveCount(0);

  // Safari gives no hash: the code pasted here gets the same one Chrome computed.
  const safari = item(said('violations.what.inline-script', { count: 1 })).last();
  await safari.getByRole('textbox').fill("console.log('inline ran')");
  await safari.getByRole('button', { name: 'Get the hash' }).click();
  await expect(safari.locator('.code-block', { hasText: 'Add to your script-src rule' }).locator('pre')).toHaveText("'sha256-+8XQnhHQWnHaF/HSXaiQd7BngX+tkgoz78JBKQfBTRg='");

  // Counted once, never with the messages.
  await expect.poll(sent).toContain('n=explain-error');
  for (const q of sent()) expect(q).not.toMatch(/heap|google|sha256|script/);
  expect(errors).toEqual([]);
});

test('a Trusted Types message is explained without being read as a policy, with the tool behind the code pasted with it', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(
    [
      "const s = document.createElement('script');",
      's.src = "https://try.abtasty.com/0123abcd.js";',
      'document.head.appendChild(s);',
      "VM309:2 This document requires 'TrustedScriptURL' assignment. The action has been blocked.",
      "VM309:2 Uncaught TypeError: Failed to set the 'src' property on 'HTMLScriptElement': This document requires 'TrustedScriptURL' assignment.",
      '    at <anonymous>:2:7',
    ].join('\n'),
  );
  await expect(page.locator('.policy')).toHaveCount(0);
  const tt = page.locator('.violation', { has: page.getByRole('heading', { name: said('violations.what.trusted.TrustedScriptURL') }) });
  await expect(tt.locator('.violation-status')).toHaveText('Blocked by require-trusted-types-for.');
  await expect(tt).toContainText('There is nothing to add to your policy for it');
  await expect(tt).toContainText('Where it happened: HTMLScriptElement.src.');
  await expect(tt.getByRole('link', { name: 'AB Tasty' })).toHaveAttribute('href', '/vendors/ab-tasty');
  await expect(tt.getByRole('link', { name: 'how Trusted Types work' })).toHaveAttribute('href', '/trusted-types');
  await expect(page.locator('.violation-lines')).toHaveCount(0);
});

test("a Trusted Types message that doesn't say the kind of value gets the general heading", async ({ page }) => {
  await openAnalyzer(page);
  // Firefox's, without the error that names the sink.
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill('Content-Security-Policy: The page’s settings blocked assigning to an injection sink because it violates the following directive: “require-trusted-types-for ’script’“ debugger eval code:2:1');
  await expect(page.getByRole('heading', { name: said('violations.what.trusted.unknown') })).toBeVisible();
  await expect(page.locator('.violation-status')).toHaveText('Blocked by require-trusted-types-for.');
});

test('a console message cut short still gets the one-line answer', async ({ page }) => {
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill('Refused to load the script because it violates the following Content Security Policy directive');
  await expect(page.locator('.issue')).toContainText('This is an error message, not your policy');
  await expect(page.locator('.violations')).toHaveCount(0);
});

test("a blocked event handler offers its hash, folded after the safer way, with 'unsafe-hashes' in its own rule", async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill(
      "Executing inline event handler violates the following Content Security Policy directive 'script-src 'self' 'nonce-n0nce''. Either the 'unsafe-inline' keyword, a hash ('sha256-...'), or a nonce ('nonce-...') is required to enable inline execution. Note that hashes do not apply to event handlers, style attributes and javascript: navigations unless the 'unsafe-hashes' keyword is present. The action has been blocked.",
    );
  const handler = page.locator('.violation');
  await expect(handler).toContainText('The safest way is to move this code into a script');
  await handler.getByText('Get the hash from the code').click();
  await handler.getByRole('textbox', { name: /Paste the elements with onclick/ }).fill(`<button onclick="${HELLO}">Hi</button>`);
  await handler.getByRole('button', { name: 'Get the hash' }).click();
  await expect(handler.locator('.code-block', { hasText: 'Add to your script-src-attr rule' }).locator('pre')).toHaveText(`'unsafe-hashes' ${HELLO_HASH}`);
  expect(errors).toEqual([]);
});

test('console messages are explained in French on French pages', async ({ page }) => {
  await openAnalyzer(page, '/fr');
  await page.getByRole('textbox', { name: 'Collez une Content-Security-Policy' }).fill(CONSOLE);
  const heap = page.locator('.violation', { has: page.getByRole('heading', { name: 'Un script de cdn.us.heap-api.com' }) });
  await expect(heap.locator('.violation-status')).toHaveText('Bloqué par script-src.');
  await expect(heap.getByRole('link', { name: 'Contentsquare' })).toHaveAttribute('href', '/fr/vendors/contentsquare');
  await expect(heap).toContainText("La ligne script-src ci-dessus l'autorise.");
  await expect(page.locator('.violation-lines figcaption > span').first()).toHaveText('Remplacez votre règle script-src par');
});

test('a screen reader hears how many messages were explained, and what each one blocked and why', async ({ page }) => {
  await openAnalyzer(page);
  const input = page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' });
  const live = async (action: () => Promise<void>) => (await announced(page, action)).filter((p) => /^(polite|assertive):/.test(p));
  expect(await live(() => input.fill(CONSOLE))).toEqual(['polite: 6 messages explained.']);
  // Typing on doesn't steal the focus.
  await expect(input).toBeFocused();
  // The colour of the block says "only reported"; the words say it too.
  const heard = (await readAloud(page, '.violation:nth-child(4)')).join(' ');
  expect(heard).toContain(`heading, ${said('violations.what.eval')}, level 3`);
  expect(heard).toMatch(/Not blocked: your report-only policy reported it under (?:code )?script-src/);
  // The safe way first, then the fold with what the quicker way costs before its line.
  expect(heard).toMatch(/The safest way.*A quicker way, less safe.*'unsafe-eval' (?:end of code )?lets every script on the page run code built from text.*'unsafe-eval' end of code end of figure/);
});

test('restores the analysis from a share link', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Intercom Messenger');
  await page.getByRole('radio', { name: 'Developers' }).click();
  const url = page.url();
  expect(url).toContain('#p=');

  // Opens on the same tab, audience and tools, with the editor folded.
  const other = await page.context().newPage();
  await openAnalyzer(other, url);
  await expect(other.getByRole('tab', { name: /Will my tools work/ })).toHaveAttribute('aria-selected', 'true');
  await expect(other.getByRole('radio', { name: 'Developers' })).toHaveAttribute('aria-checked', 'true');
  await expect(other.locator('.vendor-result h3')).toHaveText('Intercom Messenger');
  await other.getByRole('button', { name: 'Edit' }).click();
  await expect(other.getByRole('textbox', { name: 'Paste a Content-Security-Policy' })).toHaveValue(POLICY);
});

test("a site address we can't read says so, a mistyped scheme doesn't", async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByText('Your site address (optional)').click();
  const site = page.locator('.site-field input');
  const warning = page.getByText("We can't read this address");

  await site.fill('shop example');
  await expect(warning).toBeVisible();
  await expect(site).toHaveAttribute('aria-invalid', 'true');

  for (const typed of ['http:/shop.example.com', 'https:shop.example.com', 'http://shop.example.com']) {
    await site.fill(typed);
    await expect(warning).toBeHidden();
    await expect(site).toHaveAttribute('aria-invalid', 'false');
  }
});

test("a share link with a scheme typed wrong still opens, says the address can't be read, and checks 'self' against the example", async ({ page }) => {
  const errors = watchErrors(page);
  // Google tag gateway goes through the site itself: it asks for 'self'.
  const policy = Buffer.from("script-src 'self'", 'utf8').toString('base64url');
  await openAnalyzer(page, `/#p=${policy}&s=${encodeURIComponent('htps://shop.example.com')}&v=google-tag-manager:tag-gateway&t=tools`);
  await expect(page.locator('.vendor-result h3')).toHaveText('Google Tag Manager');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByText('Your site address (optional)').click();
  await expect(page.locator('.site-field input')).toHaveValue('htps://shop.example.com');
  await expect(page.getByText("We can't read this address")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a tool shows what's missing first, and folds what already works", async ({ page }) => {
  await openAnalyzer(page);
  // Google Tag Manager's script host is listed; its inline snippet, image and data hosts are not.
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Google Tag Manager');
  const gtm = page.getByRole('region', { name: 'Google Tag Manager' });
  const working = gtm.locator('details.working');
  await expect(gtm.locator('.req-blocked').first()).toBeVisible();
  await expect(working.locator('summary')).toHaveText('Show the one that already works');
  await expect(working.locator('.req-allowed')).toBeHidden();
  await working.locator('summary').click();
  await expect(working.locator('.req-allowed', { hasText: 'https://www.googletagmanager.com' })).toBeVisible();

  // A policy that restricts none of it: nothing to fix, everything folded.
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("object-src 'none'");
  await expect(gtm.locator('> .requirements')).toHaveCount(0);
  await expect(gtm.locator('details.working summary')).toHaveText(/^Show the \d+ that already work$/);
});

test('a tool that puts the site at risk says so first, even when the policy allows it', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self' https://cdnjs.cloudflare.com; style-src 'self' https://cdnjs.cloudflare.com");
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'cdnjs');
  const heard = (await readAloud(page, '[aria-labelledby="v-cdnjs"]')).join(' ').replace(/\s*(?:strong|end of strong)\s*/g, ' ').replace(/ :/g, ':');
  expect(heard).toContain('Risk: Allowing all of cdnjs lets thousands of libraries run on your site');
  // Said right after the tool's name and verdict, before its features and lines.
  expect(heard.indexOf('Risk:')).toBeLessThan(heard.indexOf('Polyfill service'));
});

test('allowing all of a CDN anyone can publish to is a risk, said in plain words and as a high finding', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self' https://unpkg.com; object-src 'none'");
  const heard = (await readAloud(page, '.findings')).join(' ');
  expect(heard).toContain('https://unpkg.com serves files anyone can publish, so an attacker could put their own code there');
  expect(heard).toMatch(/High.*https:\/\/unpkg\.com serves files/);
});

test('a domain that changed hands is a high risk, said with what happened and what to use instead', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self' https://cdn.polyfill.io; object-src 'none'; base-uri 'none'");
  const heard = (await readAloud(page, '.findings')).join(' ');
  expect(heard).toMatch(/High.*Your policy still trusts polyfill\.io \(https:\/\/cdn\.polyfill\.io in script-src\)/);
  expect(heard).toContain('its new owner used it to send visitors to other websites');
  expect(heard).toContain("Cloudflare's or Fastly's copy");
  // The policy marks it risky, and picking it says what happened before what a host means.
  expect(await readAloud(page, '.policy')).toContain('button, https://cdn.polyfill.io, risky, not pressed');
  await page.locator('.policy').getByRole('button', { name: 'https://cdn.polyfill.io' }).click();
  await expect(page.locator('#explanation .changed-hands')).toContainText('The address was sold in 2024');
});

test("a tool's account name fills in its lines, and every account is allowed while it is empty", async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("default-src 'self'; script-src 'self' https://abc123def4.kameleoon.eu");
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Kameleoon');
  const card = page.getByRole('region', { name: 'Kameleoon' });
  await expect(card).toContainText('https://*.kameleoon.eu');
  await card.getByRole('textbox', { name: 'Your site code' }).fill('abc123def4.kameleoon.eu');
  await expect(card).toContainText('https://abc123def4.kameleoon.eu');
  await expect(card).not.toContainText('https://*.kameleoon.eu');
});

test('addresses a tool no longer documents are a thing to check, with its documentation and its page', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(FORMER_POLICY);
  const item = page.locator('.issues .former-address');
  await expect(item).toHaveCount(1);
  // Read out in order: what to do, which addresses, and why, with both ways to go further.
  const heard = (await readAloud(page, '.issues')).join(' ');
  expect(heard).toContain(
    'Check code https://acme-corporation-international.containers.piwik.pro https://acme-corporation-international.piwik.pro https://*.containers.piwik.pro end of code Piwik PRO no longer documents these addresses, and yours may have changed.',
  );
  expect(heard).toContain('then update the policy: link, the Piwik PRO page shows what to add.');
  await expect(item.getByRole('link', { name: /Piwik PRO's documentation/ })).toHaveAttribute('href', 'https://developers.piwik.pro/docs/content-security-policy-csp');
  await expect(item.getByRole('link', { name: /Piwik PRO's documentation/ })).toHaveAttribute('target', '_blank');
  // The site's own address isn't one of them, and the count of things to check includes it.
  await expect(item).not.toContainText('analytics.a-very-long-subdomain-name.example.com');
  await expect(page.getByRole('tab', { name: /Read it/ })).toContainText(/to check/);
  await item.getByRole('link', { name: 'the Piwik PRO page' }).click();
  await expect(page).toHaveURL(/\/vendors\/piwik-pro$/);
  await expect(page.getByRole('heading', { name: 'Addresses Piwik PRO no longer documents' })).toBeVisible();
});

test("addresses a tool no longer documents aren't offered to pick, in the analyzer or the builder", async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(FORMER_POLICY);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Piwik PRO');
  const card = page.getByRole('region', { name: 'Piwik PRO' });
  await expect(card.getByRole('checkbox', { name: 'Tag Manager and tracking' })).toBeChecked();
  await expect(card.getByRole('checkbox', { name: /piwik\.pro/ })).toHaveCount(0);
  await expect(card.getByRole('textbox', { name: 'Your static resources domain' })).toBeVisible();
  await expect(card).not.toContainText('piwik.pro');
});

test("Optimizely's account ID goes after its fixed letter, with a wildcard for the whole part while empty", async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("default-src 'self'");
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Optimizely');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  const card = page.getByRole('region', { name: 'Optimizely' });
  await card.getByRole('checkbox', { name: 'Cross-domain behavioral targeting', exact: true }).check();
  await expect(card).toContainText('https://*.cdn.optimizely.com');
  const field = card.getByRole('textbox', { name: 'Your Optimizely account ID' });
  await expect(field).toHaveAccessibleDescription(/adds an "a" before it/);
  await field.fill('a0123456789');
  await expect(card).toContainText('https://a0123456789.cdn.optimizely.com');
  await expect(card).not.toContainText('https://*.cdn.optimizely.com');
});

test("an encoded domain name that isn't valid is a thing to check, heard with its address and in its explanation", async ({ page }) => {
  await openAnalyzer(page);
  const value = 'https://xn--a.example';
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(`script-src 'self' ${value}; object-src 'none'; base-uri 'none'`);
  const message = said('issues.invalid-idn', { value, directive: 'script-src' });
  const heard = (await readAloud(page, '.issue-list')).join(' ');
  expect(heard).toMatch(/Check.*script-src https:\/\/xn--a\.example/);
  expect(heard).toContain(message);
  // The directive is marked, and picking the value says what is wrong with it.
  await expect(page.locator('.policy .flag').first()).toBeVisible();
  await page.locator('.policy').getByRole('button', { name: value }).click();
  await expect(page.locator('#explanation')).toContainText(message);
});

test("an address with a query still allows its tool, and the part browsers ignore is said", async ({ page, isMobile }) => {
  await openAnalyzer(page);
  const value = 'https://static.cloudflareinsights.com/beacon.min.js?token=abc';
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(`script-src ${value}; connect-src https://cloudflareinsights.com`);

  // Heard with its level and the value, then what it means; the value itself isn't said to be invalid.
  const heard = (await readAloud(page, '.issue-list')).join(' ');
  expect(heard).toMatch(/Check.*script-src https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\?token=abc.*Browsers ignore everything from the first "\?" or "#"/);
  expect(heard).not.toContain("isn't a valid value");

  // A long address wraps, in the list and in the explanation: the page doesn't scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.locator('button.tok', { hasText: 'beacon.min.js' }).click();
  const explanation = page.locator('#explanation');
  await expect(explanation.getByRole('note')).toContainText('Browsers ignore everything from the first');
  expect(await explanation.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await page.keyboard.press('Escape');

  // At any width, side by side or stacked: where lines break depends on the width and on the system's text rendering.
  if (!isMobile) expect(await tooWide(page, 'explanation', { selector: '#explanation' })).toEqual([]);

  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await page.getByRole('combobox', { name: 'Add a tool' }).fill('cloudflare web');
  await page.getByRole('option', { name: /Cloudflare Web Analytics/ }).click();
  await expect(page.locator('.vendor-result')).toContainText('Works with this policy');
});

test('tools are picked from a searchable multi-select', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();

  const combo = page.getByRole('combobox', { name: 'Add a tool' });
  const picked = page.getByRole('list', { name: 'Selected tools' });

  // Abbreviations work, Enter picks the highlighted option and the list stays open.
  await combo.fill('gtm');
  await expect(page.getByRole('option')).toHaveCount(1);
  await combo.press('Enter');
  await expect(picked.getByRole('button', { name: 'Remove Google Tag Manager' })).toBeVisible();
  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(combo).toHaveValue('');

  // Arrow keys move through the full list; picked options are marked selected.
  await combo.press('ArrowDown');
  await combo.press('Enter');
  await expect(page.getByRole('option', { name: 'Google Tag Manager' })).toHaveAttribute('aria-selected', 'true');
  await expect(picked.getByRole('listitem')).toHaveCount(2);

  // Backspace in the empty field removes the last tool; Escape closes the list.
  await combo.press('Backspace');
  await expect(picked.getByRole('listitem')).toHaveCount(1);
  await combo.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();

  // Chips remove their tool; unknown tools offer a suggestion link.
  await picked.getByRole('button', { name: 'Remove Google Tag Manager' }).click();
  await expect(page.locator('.vendor-result')).toHaveCount(0);
  await combo.fill('no such tool');
  await expect(page.getByText('No tool matches')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Missing a tool? Suggest it' })).toBeVisible();
});

test('views can be switched with the keyboard', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Read it/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'What it allows' })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Scripts');
});

test('options are chosen with the arrow keys', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  const everyone = page.getByRole('radio', { name: 'Everyone' });
  await everyone.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Developers' })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Developers' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await expect(everyone).toBeFocused();
  await expect(everyone).toHaveAttribute('aria-checked', 'true');
  // Only the chosen option is in the tab order.
  await expect(page.getByRole('radio', { name: 'Security' })).toHaveAttribute('tabindex', '-1');
});

test('a directive written three times is one thing to check', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self'; script-src https://a.example; script-src 'none'; object-src 'none'");
  await expect(page.locator('.issue-list li')).toHaveCount(1);
  await expect(page.getByRole('tab', { name: /Read it/ })).toContainText('1 to check');
  // The copy the browser uses carries no warning; the ignored copies do.
  await expect(page.locator('.policy .line').nth(0).locator('.flag')).toHaveCount(0);
  await expect(page.locator('.policy .line').nth(2).locator('.flag')).toHaveCount(1);
});

test("values a strict policy keeps for old browsers are heard as ignored, and explained, not called risky", async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill("script-src 'nonce-r4nd0mR4nd0mR4nd0m' 'strict-dynamic' https: 'unsafe-inline'; object-src 'none'; base-uri 'none'");
  const heard = await readAloud(page, '.policy');
  expect(heard).toEqual(
    expect.arrayContaining(["button, https:, ignored by current browsers, not pressed", "button, 'unsafe-inline', ignored by current browsers, not pressed"]),
  );
  expect(heard.join(' ')).not.toContain('risky');
  await page.locator('.policy').getByRole('button', { name: 'https:' }).click();
  await expect(page.locator('#explanation .skipped')).toHaveText(/https: in script-src is ignored because of 'strict-dynamic'/);
  expect(errors).toEqual([]);
});

test("a value's explanation links to its keyword's page, or its kind of address's", async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill("script-src 'nonce-r4nd0mR4nd0mR4nd0m' 'unsafe-eval' https://cdn.example.com wss:");
  const explanation = page.locator('#explanation');
  const pick = (name: string) => page.locator('.policy').getByRole('button', { name }).click();

  await pick("'unsafe-eval'");
  await expect(explanation.getByRole('link', { name: "More about 'unsafe-eval'" })).toHaveAttribute('href', '/keywords/unsafe-eval');
  // A nonce by its short form, not its random part.
  await pick("'nonce-r4nd0mR4nd0mR4nd0m'");
  await expect(explanation.getByRole('link', { name: "More about 'nonce-…'" })).toHaveAttribute('href', '/keywords/nonce');
  // An address by its kind: the page is about every host.
  await pick('https://cdn.example.com');
  await expect(explanation.getByRole('link', { name: 'More about this kind of address' })).toHaveAttribute('href', '/keywords/host');
  await pick('wss:');
  await expect(explanation.getByRole('link', { name: 'More about this kind of address' })).toHaveAttribute('href', '/keywords/scheme');
  await explanation.getByRole('link', { name: 'More about this kind of address' }).click();
  await expect(page.locator('h1')).toHaveText('wss:');

  await openAnalyzer(page, '/fr');
  await page.getByRole('textbox', { name: 'Collez une Content-Security-Policy' }).fill("script-src 'unsafe-eval'");
  await page.locator('.policy').getByRole('button', { name: "'unsafe-eval'" }).click();
  await expect(explanation.getByRole('link', { name: "En savoir plus sur 'unsafe-eval'" })).toHaveAttribute('href', '/fr/keywords/unsafe-eval');
  expect(errors).toEqual([]);
});

test('a report-only policy is said to block nothing, above every view and in what it allows', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("Content-Security-Policy-Report-Only: default-src 'none'");
  // While the box is still open, before "Done".
  await expect(page.getByRole('note').filter({ hasText: 'Report only: this policy blocks nothing.' })).toBeVisible();
  await page.getByRole('tab', { name: 'What it allows' }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Report only' })).toBeVisible();
  const map = page.locator('.allow-map');
  await expect(map.getByRole('row', { name: /^Scripts/ })).toContainText('Would be blocked entirely (only reported for now)');
  await expect(map).not.toContainText(/(^|\s)Blocked entirely/);
  expect(errors).toEqual([]);
});

test('what it allows states each fact plainly, and tags the risks the security review found', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'");
  await page.getByRole('tab', { name: 'What it allows' }).click();
  const map = page.locator('.allow-map');
  const inline = map.getByRole('row', { name: /^Inline code/ });
  await expect(inline).toContainText('Allowed');
  await expect(inline.locator('.risk-tag')).toHaveText('High risk');
  // Blocking eval is no risk: the fact stands alone.
  const evalRow = map.getByRole('row', { name: /^Code from text/ });
  await expect(evalRow).toContainText('Blocked');
  await expect(evalRow.locator('.risk-tag')).toHaveCount(0);
  // Allowed and blocked are facts, in the ink of the text around them: green or red would read as safe or risky.
  const ink = await map.locator('th').first().evaluate((e) => getComputedStyle(e).color);
  for (const verdict of await map.locator('.verdict').all()) expect(await verdict.evaluate((e) => getComputedStyle(e).color)).toBe(ink);
  const heard = await readAloud(page, '.allow-map');
  expect(heard.join(' ')).toMatch(/Inline code.*Allowed.*High risk/);
  expect(errors).toEqual([]);
});

test('without tools, the report for everyone asks the IT team about what the review flags', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'");
  await page.getByRole('tab', { name: 'Report' }).click();
  const message = page.getByRole('textbox', { name: 'Your report' });
  await expect(message).toHaveValue(/^Subject: Website security policy: points to check/);
  await expect(message).toHaveValue(/- High, script-src 'unsafe-inline': /);
  await page.getByRole('radio', { name: 'Slack / Teams' }).click();
  await expect(message).toHaveValue(/^\*Website security policy: points to check\*/);

  // The tools can be added: the focus goes to their search, not to the top of the page.
  await page.getByRole('button', { name: 'Pick my tools' }).click();
  await expect(page.getByRole('tab', { name: /Will my tools work/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('combobox')).toBeFocused();

  // Nothing flagged: nothing to ask about, the report waits for the tools.
  await page.goto('/about');
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self'; object-src 'none'; base-uri 'none'");
  await page.getByRole('tab', { name: 'Report' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('This report is built from the tools you want to use.');
  await expect(message).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('keeps Edit and Share in sight, and the other actions under More', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('button', { name: 'Try an example' }).click();
  const bar = page.locator('.summary-actions');
  // The same at every width: two actions and More, so Clear doesn't weigh as much as Share.
  await expect(bar.locator(':scope > :visible')).toHaveCount(3);
  await expect(bar.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Copy share link' })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Open in the builder' })).toBeHidden();

  const more = bar.locator('.menu summary');
  await more.click();
  await expect(bar.getByRole('link', { name: 'Open in the builder' })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Compare with another policy' })).toBeVisible();
  await bar.getByRole('link', { name: 'Open in the builder' }).focus();
  // Escape closes the menu: the focus goes back to More, not to the top of the page.
  await page.keyboard.press('Escape');
  await expect(bar.getByRole('link', { name: 'Open in the builder' })).toBeHidden();
  await expect(more).toBeFocused();
  // A click elsewhere closes it too.
  await more.click();
  await page.getByRole('heading', { name: 'Your policy' }).click();
  await expect(bar.getByRole('button', { name: 'Clear' })).toBeHidden();

  // In French on a narrow phone, More wraps to the start of a line: its menu still opens on the screen.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/fr');
  await page.waitForSelector('astro-island:not([ssr])');
  await page.getByRole('button', { name: 'Essayer un exemple' }).click();
  await bar.locator('.menu summary').click();
  expect((await bar.locator('.menu-list').boundingBox())?.x).toBeGreaterThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('offers the tools the policy seems set up for, and checks them in one go', async ({ page, sent }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  const panel = page.getByRole('tabpanel');
  await expect(panel).toContainText('This policy seems set up for Google Analytics 4, Google Fonts, and Google Tag Manager.');
  // The intro says what to do once: no second line repeating it.
  await expect(panel).not.toContainText('Add the tools you use');

  await page.getByRole('button', { name: 'Check them' }).click();
  await expect(page.locator('.vendor-result h3')).toHaveText(['Google Analytics 4', 'Google Fonts', 'Google Tag Manager']);
  // The button went away with the offer: the focus goes to the first result, not the top of the page.
  await expect(page.locator('.vendor-result h3').first()).toBeFocused();
  await expect(panel).not.toContainText('seems set up for');
  await expect.poll(sent).toEqual(expect.arrayContaining(['n=tool&tool=google-tag-manager', 'n=tool&tool=google-analytics', 'n=tool&tool=google-fonts']));

  // Nothing to recognise: nothing offered.
  await page.goto('/about');
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self'; img-src 'self' data:");
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await expect(page.locator('.tool-guess')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a screen reader hears what the colours and marks of the policy show', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill("script-src 'self' 'unsafe-inline' https://a.example; script-src 'none'; img-src * data: ht!tp; foo-src x");
  const heard = await readAloud(page, '.policy');
  expect(heard).toEqual(
    expect.arrayContaining([
      'button, script-src, pressed',
      "button, 'self', not pressed",
      "button, 'unsafe-inline', risky, not pressed",
      'button, script-src, ignored: this rule is repeated, something to check, not pressed',
      'button, *, risky, not pressed',
      'button, ht!tp, not valid, not pressed',
      'button, foo-src, ignored: unknown rule, something to check, not pressed',
    ]),
  );
  // Values whose colour only tells their kind apart say nothing more.
  expect(heard).toContain('button, https://a.example, not pressed');
  expect(heard).toContain('button, data:, not pressed');
  expect(errors).toEqual([]);
});

test('a screen reader hears one line naming what is explained, not the whole explanation', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY.replace("'self' https", "'self' 'unsafe-inline' https"));
  const live = async (action: () => Promise<void>) => (await announced(page, action)).filter((p) => /^(polite|assertive):/.test(p));
  // On phones the explanation is a sheet that opens with the pick: the line is still heard.
  expect(await live(() => page.getByRole('button', { name: /unsafe-inline/ }).click())).toEqual(["polite: 'unsafe-inline' in script-src: Inline code"]);
  expect(await live(() => page.getByRole('button', { name: 'img-src' }).click())).toEqual(['polite: img-src: Images']);
  // The explanation itself is still there to read on.
  await expect(page.locator('.explanation h3')).toHaveText('Images');
});

test('on phones, the status under the views takes the focus to the things to check, without motion if asked', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The status under the views is shown on phones only.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self' 'unsafe-inline'; object-src 'none'");
  await page.locator('.view-status').getByRole('button', { name: '1 to check' }).click();
  const heading = page.getByRole('heading', { name: said('issues.title') });
  await expect(heading).toBeFocused();
  // No smooth scrolling: the heading is in sight straight away.
  expect(await heading.evaluate((h) => h.getBoundingClientRect().top >= 0 && h.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
});

test('the focus follows the editor and the summary as they take each other\'s place', async ({ page }) => {
  await openAnalyzer(page);
  const box = page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' });
  const heading = page.getByRole('heading', { name: 'Your policy', level: 1 });
  await box.focus();
  // A paste folds the editor away: the focus goes to the start of the result, not back to the top of the page.
  expect(await announced(page, () => paste(page, POLICY))).toContain('heading, Your policy, level 1');
  await expect(heading).toBeFocused();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(box).toBeFocused();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(heading).toBeFocused();
  await policyAction(page, 'button', 'Clear');
  await expect(box).toBeFocused();
  // Typing never moves the focus away.
  await box.fill(POLICY);
  await expect(box).toBeFocused();
});

test('with the keyboard, the policy is one stop: arrows move, Enter explains, Tab goes to the explanation', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  const policy = page.getByRole('list', { name: /^Policy 1: arrow keys move between its parts/ });
  const parts = policy.getByRole('button');
  // Only one part takes Tab: the one picked.
  await expect(policy.locator('button[tabindex="0"]')).toHaveCount(1);
  await policy.locator('button[tabindex="0"]').focus();
  await expect(page.getByText('With the keyboard: arrow keys move between the parts')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(parts.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(policy.getByRole('button', { name: 'script-src' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(policy.getByRole('button', { name: "'none'" })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(policy.getByRole('button', { name: 'img-src' })).toBeFocused();
  expect(await announced(page, () => page.keyboard.press('Enter'))).toContain('polite: img-src: Images');
  await expect(policy.getByRole('button', { name: 'img-src' })).toHaveAttribute('aria-pressed', 'true');

  // Tab leaves the policy for the explanation, which a screen reader then reads out.
  const heard = (await announced(page, () => page.keyboard.press('Tab'))).join(' ');
  await expect(page.locator('.explanation-slot')).toBeFocused();
  expect(heard).toContain('Images Which places images can come from.');
  // And Shift+Tab goes back to the part it explains.
  await page.keyboard.press('Shift+Tab');
  await expect(policy.getByRole('button', { name: 'img-src' })).toBeFocused();
});

test('serious weaknesses are things to check for everyone, in plain words', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self' 'unsafe-inline'; object-src 'none'");
  await expect(page.getByRole('tab', { name: /Read it/ })).toContainText('1 to check');
  const issues = page.locator('.issues');
  await expect(issues.locator('.finding')).toHaveCount(1);
  await expect(issues).toContainText('Code written directly in the page is allowed to run');

  // Developers get the security review's words; the link opens the review without changing the reader kept for later.
  await page.getByRole('radio', { name: 'Developers' }).click();
  await expect(issues).toContainText('removes most of the protection against XSS');
  await page.getByRole('radio', { name: 'Everyone' }).click();
  await issues.getByRole('button', { name: said('issues.securityReview') }).click();
  await expect(page.getByRole('tab', { name: 'Report' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('radio', { name: 'Security' })).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('csp-explained:audience'))).toBe('simple');
});

test('everything shown as risky is a thing to check, each with its level, and report-uri is only a note', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill("script-src 'self' 'unsafe-eval'; object-src 'none'; base-uri 'none'; report-uri /csp");
  const issues = page.locator('.issues');
  await expect(issues.locator('.finding')).toHaveCount(2);
  await expect(issues.locator('.finding').filter({ hasText: "'unsafe-eval'" }).locator('.level')).toHaveText('Medium (possible)');
  await expect(issues.locator('.finding').filter({ hasText: 'report-uri' }).locator('.level')).toHaveText('Note');
  // Heard in order: the level first, then where, then what it means.
  const heard = (await readAloud(page, '.issue-list')).join(' ');
  expect(heard).toMatch(/Note.*report-uri.*still works/);
  // The mark beside report-uri is a note, not a warning.
  const line = page.locator('.policy .line').filter({ hasText: 'report-uri' });
  await expect(line.locator('.flag-note')).toHaveCount(1);
  await expect(line.getByRole('button', { name: /^report-uri/ })).toHaveAccessibleName(/a note/);
  expect(errors).toEqual([]);
});

test('switching policy on another view still explains the policy shown', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'self', img-src 'self'");
  await page.locator('.policy').getByRole('button', { name: "'self'" }).click();
  await expect(page.locator('.explanation')).toContainText('script-src');
  await page.getByRole('tab', { name: 'What it allows' }).click();
  await page.getByRole('radio', { name: 'Policy 2' }).click();
  await page.getByRole('tab', { name: /Read it/ }).click();
  await expect(page.locator('.explanation')).toContainText('img-src');
});

test('on phones, the sheet never hides the part of the policy that has the focus', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  await openAnalyzer(page);
  const long = Array.from({ length: 14 }, (_, i) => `${['script-src', 'img-src', 'font-src', 'connect-src', 'media-src', 'frame-src', 'style-src'][i % 7]} https://a${i}.example https://b${i}.example`);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(long.join('; '));
  const parts = page.locator('.policy button');
  await parts.first().click();
  const sheet = page.locator('.sheet.open');
  await expect(sheet).toBeVisible();
  // Moving through the whole policy with the keyboard: each part in turn stays above the sheet.
  const count = await parts.count();
  for (let i = 1; i < count; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(parts.nth(i)).toBeFocused();
    const [part, top] = await Promise.all([parts.nth(i).boundingBox(), sheet.boundingBox()]);
    expect(part!.y + part!.height, `part ${i} above the sheet`).toBeLessThanOrEqual(top!.y);
  }
  // The footer comes above it too.
  const footer = page.locator('footer a').last();
  await footer.focus();
  const [link, top] = await Promise.all([footer.boundingBox(), sheet.boundingBox()]);
  expect(link!.y + link!.height).toBeLessThanOrEqual(top!.y);
  // Closing the sheet gives the focus back to the part it explained.
  await page.getByRole('button', { name: 'Close the explanation' }).click();
  await expect(parts.first()).toBeFocused();
});

test('on phones, the views show numbers, and the explanation opens as a sheet', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('button', { name: 'Try an example' }).click();

  // The row shows "1"; screen readers and the line under the row get the full badge.
  const read = page.getByRole('tab', { name: /Read it/ });
  // The example has one serious weakness ('unsafe-inline' in script-src). Its report-uri is a note, not counted.
  await expect(read).toHaveAccessibleName(/^Read it\s*1 to check$/);
  await expect(read.locator('.count .view-short')).toHaveText('1');
  const status = page.locator('.view-status');
  await expect(status).toHaveText('1 to check');
  // Said once on screen: the open view's tab doesn't repeat the line under the row as a number.
  const width = () => read.locator('.count').evaluate((c) => c.getBoundingClientRect().width);
  expect(await width()).toBeLessThanOrEqual(1);

  const sheet = page.locator('.sheet');
  await expect(sheet).toBeHidden();
  await page.locator('.tok', { hasText: "'unsafe-inline'" }).first().click();
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Inline code');
  await page.getByRole('button', { name: 'Close the explanation' }).click();
  await expect(sheet).toBeHidden();

  await status.getByRole('button', { name: '1 to check' }).click();
  await expect(page.getByRole('heading', { name: said('issues.title') })).toBeInViewport();
  await page.getByRole('tab', { name: 'What it allows' }).click();
  await expect(status).toBeHidden();
  // Another view open: the number is back on Read it's tab.
  expect(await width()).toBeGreaterThan(10);
  expect(errors).toEqual([]);
});

test('a semicolon stays on the line of the value before it, however the addresses wrap', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill(`script-src 'self' https://www.googletagmanager.com https://a-very-long-subdomain-name-for-testing.cdn.some-analytics-vendor-with-a-long-name.example.com; connect-src https://*.google-analytics.com; upgrade-insecure-requests`);
  await page.locator('.policy').waitFor();
  for (let width = 320; width <= 800; width += 6) {
    await page.setViewportSize({ width, height: 800 });
    const lone = await page.locator('.policy .semi').evaluateAll((semis) =>
      semis.filter((s) => s.getBoundingClientRect().top >= s.previousElementSibling!.getBoundingClientRect().bottom - 2).length,
    );
    expect(lone, `at ${width}px`).toBe(0);
    // Keeping it there never squeezes a short value onto two lines.
    const broken = await page.locator('.policy .tok').evaluateAll((toks) =>
      toks.filter((t) => t.textContent!.length < 20 && t.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(t).fontSize) * 1.6).map((t) => t.textContent),
    );
    expect(broken, `at ${width}px`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('on tablets, the rule column wraps so that an address keeps one line, never breaking a rule name', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page
    .getByRole('textbox', { name: 'Paste a Content-Security-Policy' })
    .fill("script-src 'self' https://www.googletagmanager.com; connect-src https://*.google-analytics.com; frame-ancestors 'self'");
  await page.getByRole('tab', { name: 'What it allows' }).click();
  await page.locator('.allow-map').waitFor();
  for (let width = 700; width <= 960; width += 4) {
    await page.setViewportSize({ width, height: 800 });
    // An address on more than one line is taller than 'self' beside it.
    const broken = await page.locator('.allow-map .chips .tok').evaluateAll((toks) => {
      const line = toks.find((t) => t.textContent === "'self'")!.getBoundingClientRect().height;
      return toks.filter((t) => t.getBoundingClientRect().height > line * 1.5).map((t) => t.textContent);
    });
    expect(broken, `at ${width}px`).toEqual([]);
    const split = await page.locator('.allow-map .rule-ref').evaluateAll((names) => names.filter((n) => n.getClientRects().length > 1).map((n) => n.textContent));
    expect(split, `at ${width}px`).toEqual([]);
  }
  // Phones stack the columns: the rule's line takes the whole width again.
  await page.setViewportSize({ width: 390, height: 800 });
  const narrow = await page.locator('.allow-map .via').evaluateAll((cells) => {
    const row = cells[0]!.closest('tr')!.getBoundingClientRect().width;
    return cells.filter((c) => c.textContent && c.getBoundingClientRect().width < row - 1).length;
  });
  expect(narrow).toBe(0);
  expect(await tooWide(page, 'what it allows', { selector: '.allow-map' })).toEqual([]);
  expect(errors).toEqual([]);
});

test("the allow map shows the sources 'strict-dynamic' makes the browser ignore", async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("script-src 'nonce-abc' 'strict-dynamic' https://cdn.vendor.test");
  await page.getByRole('tab', { name: 'What it allows' }).click();
  const scripts = page.getByRole('row', { name: /^Scripts/ });
  await expect(scripts.locator('.chip-ignored')).toContainText('https://cdn.vendor.test');
  await expect(scripts.locator('.chip-ignored')).toContainText('ignored by the browser here');
  await expect(scripts.locator('.chip-ignored')).toHaveCount(1);
});

test('the allow map says which websites can show yours in a frame', async ({ page }) => {
  await openAnalyzer(page);
  const box = page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' });
  await box.fill("default-src 'self'; frame-ancestors 'self' https://partner.example");
  await page.getByRole('tab', { name: 'What it allows' }).click();
  const embed = page.getByRole('row', { name: /^Who can embed your site/ });
  await expect(embed).toContainText("'self'");
  await expect(embed).toContainText('https://partner.example');
  await box.fill("default-src 'self'");
  await expect(embed).toContainText('any website can show yours in a frame');
  // default-src doesn't cover it, and a <meta> tag can't set it.
  await box.fill(`<meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'">`);
  await expect(embed).toContainText('any website can show yours in a frame');
  await expect(embed).toContainText('ignored in a <meta> tag');
});

test('the analyzer speaks French, and the IT message can be written in English', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page, '/fr');
  await page.getByRole('textbox', { name: 'Collez une Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Mes outils fonctionneront-ils/ }).click();
  await page.getByRole('combobox', { name: 'Ajouter un outil' }).fill('Hotjar');
  await page.getByRole('option', { name: 'Hotjar' }).click();
  await expect(page.getByText('Bloqué par cette politique')).toBeVisible();

  await page.getByRole('button', { name: "Rédiger la demande à l'informatique" }).click();
  const message = page.getByRole('textbox', { name: 'Votre rapport' });
  await expect(message).toHaveValue(/^Objet\u00a0: Politique de sécurité du site/);
  await expect(message).toHaveValue(/Code de suivi|Charge le script de suivi|Hotjar est bloqué/);

  await page.getByRole('radio', { name: 'English' }).click();
  await expect(message).toHaveValue(/^Subject: Website security policy: request to allow Hotjar/);
  await expect(message).toHaveValue(/https:\/\/csp-explained\.com\/(?!fr)/);
  // The page itself stays in French.
  await expect(page.getByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('tab', { name: 'Rapport' })).toBeVisible();
  expect(errors).toEqual([]);
});

/** A French page with Hotjar picked, its IT message open. */
async function frenchMessage(page: Page) {
  await openAnalyzer(page, '/fr');
  await page.getByRole('textbox', { name: 'Collez une Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Mes outils fonctionneront-ils/ }).click();
  await page.getByRole('combobox', { name: 'Ajouter un outil' }).fill('Hotjar');
  await page.getByRole('option', { name: 'Hotjar' }).click();
  await page.getByRole('button', { name: "Rédiger la demande à l'informatique" }).click();
  return page.getByRole('textbox', { name: 'Votre rapport' });
}

test("the home page carries only its own language's tool texts; another language's load when the message needs them", async ({ page, request }) => {
  // Every language's catalogue in the page made it 487 KB; the other languages' now load on demand.
  const html = await (await request.get('/')).text();
  expect(html).not.toContain('otherVendors');
  const fetched: string[] = [];
  page.on('request', (r) => r.url().includes('/data/vendors-') && fetched.push(new URL(r.url()).pathname));

  const message = await frenchMessage(page);
  await expect(message).toHaveValue(/^Objet/);
  expect(fetched).toEqual([]);
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(message).toHaveValue(/^Subject: Website security policy: request to allow Hotjar/);
  // Back and forth: fetched once.
  await page.getByRole('radio', { name: 'Français' }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(message).toHaveValue(/^Subject:/);
  expect(fetched).toEqual(['/data/vendors-en.json']);
});

test('while the tool texts load, the message waits and a screen reader hears why', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/data/vendors-en.json', async (route) => {
    await held;
    await route.continue();
  });
  const message = await frenchMessage(page);
  const heard = await announced(page, () => page.getByRole('radio', { name: 'English' }).click());
  expect(heard).toContain('polite: Chargement des textes des outils pour le message (English)…');
  // No half-French message to copy meanwhile; the focus stays on the language picked.
  await expect(message).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Copier', exact: true })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'English' })).toBeFocused();
  release();
  await expect(message).toHaveValue(/^Subject:/);
  await expect(page.locator('.message-language-note')).toBeEmpty();
});

test("when another language's tool texts can't load, the message keeps the page's and says so, then tries again", async ({ page }) => {
  await page.route('**/data/vendors-en.json', (route) => route.abort());
  const message = await frenchMessage(page);
  const heard = await announced(page, () => page.getByRole('radio', { name: 'English' }).click());
  const failed = "Les textes des outils pour le message (English) n'ont pas pu être chargés : ils restent dans la langue de cette page. Vérifiez votre connexion, puis choisissez à nouveau English.";
  expect(heard).toContain(`polite: ${failed}`);
  // The message is in English, with the tools' texts in French: still something to send.
  await expect(message).toHaveValue(/^Subject:/);
  await expect(page.getByRole('button', { name: 'Copier', exact: true })).toBeVisible();

  await page.unroute('**/data/vendors-en.json');
  await page.getByRole('radio', { name: 'Français' }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(page.locator('.message-language-note')).toBeEmpty();
  await expect(message).toHaveValue(/^Subject:/);
});

test("the analyzer offers hashes in place of 'unsafe-inline', also from the security report", async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("default-src 'self'; script-src 'self' 'unsafe-inline'");
  await page.getByRole('radio', { name: 'Security' }).click();
  await page.getByRole('tab', { name: /Report/ }).click();
  await page.getByRole('button', { name: 'Replace it with hashes' }).first().click();

  await expect(page.locator('.hash-fix')).toHaveAttribute('open', '');
  await page.getByRole('textbox', { name: /Paste an inline script/ }).fill(HELLO);
  await page.getByRole('button', { name: 'Get the hash' }).click();
  await expect(page.locator('.code-block', { hasText: 'Your policy with the hashes' })).toContainText(
    `default-src 'self'; script-src 'self' 'unsafe-inline' ${HELLO_HASH}`,
  );
  await expect(page.locator('.hash-warning')).toContainText('Every other inline script');
  expect(errors).toEqual([]);
});

test("the hashes offer takes onclick attributes and external scripts too, each where browsers look for it", async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("default-src 'self'; script-src 'self' 'unsafe-inline'");
  await page.locator('.policy').getByRole('button', { name: "'unsafe-inline'" }).click();
  await page.getByText('Replace it with hashes').click();
  const sha384 = 'sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC';
  await page
    .getByRole('textbox', { name: /or elements with onclick/ })
    .fill(`<script>${HELLO}</script>\n<button onclick="${HELLO}">Hi</button>\n<script src="/lib.js" integrity="${sha384}"></script>`);
  await page.getByRole('button', { name: 'Get the hash' }).click();
  const list = page.getByRole('list', { name: 'Hashes' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  // One code, two kinds: the same hash serves the block and the attribute.
  await expect(list.getByRole('listitem').nth(0)).toContainText('a script');
  await expect(list.getByRole('listitem').nth(1)).toContainText('an event handler');
  await expect(list.getByRole('listitem').nth(2)).toContainText('<script src="/lib.js">');
  await expect(page.getByRole('note').filter({ hasText: 'keep the attribute on the tag' })).toBeVisible();
  await expect(page.locator('.code-block', { hasText: 'Your policy with the hashes' }).locator('pre')).toHaveText(
    `default-src 'self'; script-src 'self' 'unsafe-inline' ${HELLO_HASH} '${sha384}'; script-src-attr 'unsafe-hashes' ${HELLO_HASH}`,
  );
  await expect(page.locator('.hash-warning').filter({ hasText: 'Event handlers go in script-src-attr' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('tools picked under a policy that enforces Trusted Types come with a note', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(`${POLICY}; require-trusted-types-for 'script'`);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await expect(page.locator('.trusted-types-note')).toHaveCount(0);
  await pickTool(page, 'Hotjar');
  await expect(page.locator('.trusted-types-note')).toContainText("don't say in their documentation");
  await expect(page.locator('.trusted-types-note').getByRole('link', { name: 'What Trusted Types change' })).toHaveAttribute('href', '/trusted-types');
});

test('recent analyses are kept only once asked for, reopen where they were left, and can be turned off', async ({ page }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  // Nothing is stored before the visitor asks for a history.
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.waitForTimeout(1300);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('csp-explained:recent')))).toEqual([]);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill('');
  await page.getByRole('button', { name: 'Keep a history on this device' }).click();
  await expect(page.getByText('History on: your next analyses will be listed here')).toBeVisible();

  // Nothing listed before a first analysis, nor for the example.
  await expect(page.locator('.recent')).toHaveCount(0);
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.waitForTimeout(1300);
  await policyAction(page, 'button', 'Clear');
  await expect(page.locator('.recent')).toHaveCount(0);

  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Hotjar');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('csp-explained:recent') ?? '')).toContain('hotjar');

  // Survives a reload; reopening brings back the tools and the view.
  await openAnalyzer(page);
  const item = page.locator('.recent-item');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("default-src 'self'; script-src");
  await expect(item).toContainText('Tools: Hotjar');
  await item.locator('.recent-open').click();
  await expect(page.getByRole('tab', { name: /Will my tools work/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.vendor-result')).toContainText('Hotjar');

  // A second analysis comes first; deleting one leaves the other.
  await policyAction(page, 'button', 'Clear');
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill("img-src 'self'");
  await page.getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(1300);
  await policyAction(page, 'button', 'Clear');
  await expect(item).toHaveCount(2);
  await expect(item.first()).toContainText("img-src 'self'");
  await item.first().getByRole('button', { name: /Delete the analysis from/ }).click();
  await expect(item).toHaveCount(1);

  // Turning the history off forgets it, and is remembered.
  await page.getByRole('button', { name: 'Stop keeping a history' }).click();
  await expect(page.locator('.recent')).toHaveCount(0);
  await openAnalyzer(page);
  await expect(page.getByRole('button', { name: 'Keep a history on this device' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('csp-explained:recent')))).toEqual([]);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(1300);
  expect(await page.evaluate(() => localStorage.getItem('csp-explained:recent'))).toBeNull();
  expect(errors).toEqual([]);
});

test('a history kept before it became opt-in carries on, unless it was turned off', async ({ page }) => {
  await openAnalyzer(page);
  const entry = { id: 'old', policy: POLICY, site: '', vendors: {}, view: 'read', audience: 'simple', savedAt: 1 };
  await page.evaluate((e) => localStorage.setItem('csp-explained:recent', JSON.stringify([e])), entry);
  await openAnalyzer(page);
  await expect(page.locator('.recent-item')).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem('csp-explained:recent-on'))).toBe('1');

  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('csp-explained:recent-off', '1');
  });
  await openAnalyzer(page);
  await expect(page.getByRole('button', { name: 'Keep a history on this device' })).toBeVisible();
  // The button is in the server-rendered page; the old key goes once the island's effects have run.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test('a report prints alone, with what the visitor chose to include, and the page comes back after', async ({ page, sent }) => {
  const errors = watchErrors(page);
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByText('Your site address (optional)').click();
  await page.locator('.site-field input').fill('https://shop.example.com/cart');
  await page.getByRole('radio', { name: 'Security' }).click();
  await page.getByRole('tab', { name: /Report/ }).click();
  const title = await page.title();

  // By default: the report and the policy it is about, not the rules explained.
  const save = page.getByRole('group', { name: 'Save a copy' });
  await expect(save.getByRole('checkbox', { name: 'Include the analysed policy' })).toBeChecked();
  await expect(save.getByRole('checkbox', { name: 'Include what each rule means' })).not.toBeChecked();
  await save.getByRole('checkbox', { name: 'Include what each rule means' }).check();
  await stubPrint(page);
  await save.getByRole('button', { name: 'Print or save as PDF' }).click();

  const doc = (await printed(page))!;
  expect(doc.printing).toBe(true);
  // The suggested PDF name: the report and the site.
  expect(doc.title).toBe(`${said('report.security.title')} – shop.example.com`);
  expect(doc.text).toContain('shop.example.com');
  expect(doc.text).toContain('Analysed policy');
  expect(doc.text).toContain(POLICY);
  expect(doc.text).toContain(said('report.security.current'));
  expect(doc.text).toContain('What each rule means');
  // In the reader's voice: the security one here.
  expect(doc.text).toContain('The most important directive against cross-site scripting');
  await expect.poll(sent).toContain('n=export-report&audience=security&format=pdf');

  // Once the print window closes, the page is as it was, the focus still on the button.
  await expect(page.locator('.print-host')).toHaveCount(0);
  await expect(save.getByRole('button', { name: 'Print or save as PDF' })).toBeFocused();
  expect(await page.title()).toBe(title);
  expect(await page.evaluate(() => document.documentElement.classList.contains('printing'))).toBe(false);

  // Without the policy, on another reader's report: the choices stay.
  await save.getByRole('checkbox', { name: 'Include the analysed policy' }).uncheck();
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Google Tag Manager');
  await page.getByRole('radio', { name: 'Developers' }).click();
  await page.getByRole('button', { name: 'See the change to make' }).click();
  await expect(save.getByRole('checkbox', { name: 'Include the analysed policy' })).not.toBeChecked();
  await save.getByRole('button', { name: 'Print or save as PDF' }).click();
  const change = (await printed(page))!;
  expect(change.text).toContain(said('report.developer.title'));
  expect(change.text).not.toContain('Analysed policy');
  expect(change.text).toContain('Add to your nginx server block');
  expect(errors).toEqual([]);
});

test('on paper, only the report shows, in dark ink on white even in the dark theme', async ({ page }) => {
  const errors = watchErrors(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await openAnalyzer(page);
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.getByRole('radio', { name: 'Security' }).click();
  await page.getByRole('tab', { name: /Report/ }).click();
  await stubPrint(page, true);
  await page.getByRole('button', { name: 'Print or save as PDF' }).click();

  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  await expect(page.locator('.report-doc')).toBeVisible();
  for (const hidden of ['.site-header', 'main', '.site-footer']) await expect(page.locator(hidden).first()).toBeHidden();
  const colours = await page.locator('.report-doc').evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
  expect(colours).toEqual(['rgb(42, 29, 46)', 'rgb(255, 255, 255)']);

  // On screen, the document never shows.
  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('.report-doc')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a report downloads as a standalone .html file, and the IT message as text', async ({ page, sent }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Google Tag Manager');
  await page.getByRole('button', { name: 'Write the request to IT' }).click();
  const save = page.getByRole('group', { name: 'Save a copy' });

  const [txt] = await Promise.all([page.waitForEvent('download'), save.getByRole('button', { name: 'Download .txt' }).click()]);
  expect(txt.suggestedFilename()).toBe('csp-request-to-it.txt');
  expect(readFileSync((await txt.path())!, 'utf8')).toBe(await page.locator('textarea.message').inputValue());

  const [html] = await Promise.all([page.waitForEvent('download'), save.getByRole('button', { name: 'Download .html' }).click()]);
  expect(html.suggestedFilename()).toBe('csp-request-to-it.html');
  const file = readFileSync((await html.path())!, 'utf8');
  expect(file).toMatch(/^<!doctype html>\n<html lang="en">/);
  expect(file).toContain('<title>Request to IT</title>');
  // Its styles are inside: it opens anywhere, without the site.
  expect(file).toMatch(/<style>[^<]*\.report-doc \{/);
  expect(file).toContain(said('report.simple.changeCreate', { directive: 'connect-src', values: 'https://www.googletagmanager.com' }));
  expect(file).toContain('Open this analysis');

  // Opened on its own, it shows the same document.
  const opened = await page.context().newPage();
  await opened.setContent(file);
  await expect(opened.getByRole('heading', { level: 1 })).toHaveText('Request to IT');
  await expect(opened.getByRole('heading', { name: 'Analysed policy' })).toBeVisible();
  expect(sent()).toEqual(expect.arrayContaining(['n=export-report&audience=simple&format=txt', 'n=export-report&audience=simple&format=html']));
});

test('the French report saves in French, the IT message in the language picked for it', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('textbox', { name: 'Paste a Content-Security-Policy' }).fill(POLICY);
  await page.getByRole('tab', { name: /Will my tools work/ }).click();
  await pickTool(page, 'Google Tag Manager');
  await page.getByRole('button', { name: 'Write the request to IT' }).click();
  await openAnalyzer(page, `/fr${new URL(page.url()).hash}`);
  await page.getByRole('tab', { name: /^Rapport/ }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await stubPrint(page);
  await page.getByRole('button', { name: 'Imprimer ou enregistrer en PDF' }).click();
  const doc = (await printed(page))!;
  expect(doc.text).toContain("Demande à l'équipe informatique");
  expect(doc.text).toContain('Politique analysée');
  expect(doc.text).toContain(said('report.simple.intro', { vendors: 'Google Tag Manager', site: '{site}' }).split(' {site}')[0]);
  await expect(page.locator('.print-host')).toHaveCount(0);
});
