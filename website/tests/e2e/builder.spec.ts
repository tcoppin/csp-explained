/** The builder (/build): its steps, what each choice adds to the policy, and the way back to the analyzer. */
import { test, expect, watchErrors, openAnalyzer, openBuilder, pickTool, policyAction, readAloud, announced, HELLO, HELLO_HASH } from './helpers';

test('starts from a blank policy, so Next works without a choice first', async ({ page }) => {
  await openBuilder(page);
  await expect(page.getByRole('radio', { name: /^A blank policy/ })).toBeChecked();
  await page.getByRole('button', { name: 'Next: your site' }).click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeFocused();
  // The default isn't written into the address.
  expect(new URL(page.url()).hash).not.toContain('b=');
});

test('builds a policy from nothing, with a catalogue tool and one of our own', async ({ page, context, sent }) => {
  const errors = watchErrors(page);
  await openBuilder(page);
  await page.getByRole('radio', { name: /^A blank policy/ }).check();
  await page.getByRole('radio', { name: /^No, or not sure/ }).check();
  await page.getByRole('button', { name: 'Next: your site' }).click();

  await page.getByRole('checkbox', { name: /Have styles written directly in the page/ }).check();
  const preview = page.getByRole('complementary', { name: 'Your policy so far' });
  await expect(preview).toContainText("style-src 'self' 'unsafe-inline'");
  await page.getByRole('button', { name: 'Next: your tools' }).click();

  await pickTool(page, 'Hotjar');
  await expect(page.locator('details.tool[open] summary')).toContainText('Hotjar');
  await expect(preview).toContainText('wss://*.hotjar.com');

  // A tool the catalogue doesn't know, described from what was typed in the picker.
  await page.getByRole('combobox', { name: 'Add a tool' }).fill('Our CDN');
  await page.getByRole('button', { name: 'Describe “Our CDN” yourself' }).click();
  await page.getByRole('combobox', { name: 'Kind of resource' }).selectOption('img');
  await page.getByRole('textbox', { name: 'Addresses, separated by spaces' }).fill('cdn.example.org self');
  await expect(page.getByText('Not understood by browsers: self.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Addresses, separated by spaces' }).fill('https://cdn.example.org');
  await page.getByRole('button', { name: 'Add this tool' }).click();
  await expect(page.getByRole('list', { name: 'Selected tools' })).toContainText('Our CDN');
  await expect(preview).toContainText('https://cdn.example.org');

  await page.getByRole('button', { name: 'See your policy' }).click();
  await page.locator('.policy').getByRole('button', { name: 'https://cdn.example.org' }).click();
  await expect(page.locator('.who-asked')).toContainText('Our CDN: You added it for Our CDN.');
  await page.getByRole('tab', { name: /Put it live/ }).click();
  await page.locator('.code-block', { hasText: 'The policy on its own' }).getByRole('button', { name: 'Copy this' }).click();
  await expect.poll(sent).toContain('n=copy-build&kind=policy');
  expect(sent()).toContain('n=build&start=allowlist');
  expect(sent()).toContain('n=tool&tool=hotjar');
  for (const q of sent()) expect(q).not.toMatch(/cdn|example|Our/i);

  // The link keeps everything, and the tool we described is remembered in this browser.
  const again = await context.newPage();
  await openBuilder(again, page.url().replace(/^.*?\/\/[^/]+/, ''));
  await expect(again.locator('.policy')).toContainText('https://cdn.example.org');
  const fresh = await context.newPage();
  await openBuilder(fresh, '/build#b=allowlist&step=tools');
  await fresh.getByRole('combobox', { name: 'Add a tool' }).click();
  await expect(fresh.getByRole('group', { name: 'Your own tools' }).getByRole('option', { name: 'Our CDN' })).toBeVisible();
  await fresh.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  await fresh.getByRole('button', { name: 'Forget the tools saved in this browser' }).click();
  await fresh.getByRole('combobox', { name: 'Add a tool' }).click();
  await expect(fresh.getByRole('group', { name: 'Your own tools' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the policy so far says how many values were added only once there are some', async ({ page }) => {
  const errors = watchErrors(page);
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await expect(page.getByText('Your policy so far')).toBeVisible();
  await expect(page.getByText(/added for your site and tools/)).toHaveCount(0);
  await pickTool(page, 'Hotjar');
  await expect(page.getByText(/^Values added for your site and tools: \d+\. They're highlighted\.$/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a screen reader hears which values were added for the site or its tools', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await pickTool(page, 'Hotjar');
  await page.getByRole('button', { name: 'See your policy' }).click();
  const heard = await readAloud(page, '.policy');
  expect(heard).toContain('button, wss://*.hotjar.com, added for your site or tools, not pressed');
  // The strict start isn't highlighted, so it says nothing more.
  expect(heard).toContain("button, 'self', not pressed");
  // The policy is one Tab stop; Tab goes on to who asked for the part and what it means.
  await page.locator('.policy button[tabindex="0"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.explanation-slot')).toBeFocused();
  // Picking a part announces one line, not the whole explanation.
  const live = (await announced(page, () => page.locator('.policy').getByRole('button', { name: /^wss:/ }).click())).filter((p) => p.startsWith('polite:'));
  expect(live).toEqual([expect.stringMatching(/^polite: wss:\/\/\*\.hotjar\.com in connect-src: /)]);
});

test('each step takes the focus to its question, and the tool picker says what it added or removed', async ({ page }) => {
  await openBuilder(page);
  await page.getByRole('radio', { name: /^A blank policy/ }).check();
  await page.getByRole('radio', { name: /^No, or not sure/ }).check();
  const heard = await announced(page, () => page.getByRole('button', { name: 'Next: your site' }).click());
  expect(heard.at(-1)).toMatch(/^heading, .+, level 2$/);
  await expect(page.locator('#step-title')).toBeFocused();
  await page.getByRole('button', { name: 'Next: your tools' }).click();
  await expect(page.locator('#step-title')).toBeFocused();

  const picker = page.getByRole('combobox', { name: 'Add a tool' });
  await picker.fill('Hotjar');
  expect(await announced(page, () => picker.press('Enter'))).toContain('polite: Hotjar added');
  // Removing it takes its button away: the focus goes back to the search.
  expect(await announced(page, () => page.getByRole('button', { name: 'Remove Hotjar' }).click())).toContain('polite: Hotjar removed');
  await expect(picker).toBeFocused();
});

test('a tool that puts the site at risk says so when it is offered and once it is picked', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await page.getByRole('combobox', { name: 'Add a tool' }).fill('unpkg');
  await expect(page.getByRole('option', { name: 'unpkg' })).toHaveAccessibleName('unpkg risky');
  await page.getByRole('option', { name: 'unpkg' }).click();
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  const heard = (await readAloud(page, '.tool-list')).join(' ').replace(/\s*(?:strong|end of strong)\s*/g, ' ').replace(/ :/g, ':');
  expect(heard).toContain('Risk: Allowing all of unpkg lets code from anyone run on your site.');
});

test('a partly verified tool says what is missing once picked, and the review asks to check it first', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await pickTool(page, 'Tealium iQ');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  const heard = (await readAloud(page, '.tool-list')).join(' ').replace(/\s*(?:strong|end of strong|code|end of code)\s*/g, ' ').replace(/ :/g, ':');
  expect(heard).toContain("Partly verified: Be careful with this entry: Tealium's page lists domains without saying which directive");
  expect(heard).toContain('Put the policy live with Content-Security-Policy-Report-Only first');
  // A fully verified tool has no such note.
  await pickTool(page, 'Hotjar');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  await expect(page.locator('.tool', { hasText: 'Hotjar' }).locator('.tool-partial')).toHaveCount(0);

  await page.getByRole('button', { name: 'See your policy' }).click();
  const notes = page.getByRole('tab', { name: /Things to know/ });
  await notes.click();
  const note = page.locator('.companion-note', { has: page.getByRole('heading', { name: 'Check these tools before you enforce the policy' }) });
  await expect(note).toContainText("Their official documentation doesn't say everything they need: Tealium iQ.");
});

test('an address of your own account is typed once, fills the tool in, and travels in the link', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await pickTool(page, 'Matomo');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  const preview = page.locator('.preview-policy');
  // Nothing to add until the address is known.
  await expect(preview).not.toContainText('matomo');

  const field = page.getByRole('textbox', { name: 'Your Matomo address' });
  await expect(field).toHaveAccessibleDescription(/The address of your Matomo server/);
  await field.fill('stats shop');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(/This doesn't look like an address/);
  await expect(preview).not.toContainText('stats');

  await field.fill('https://stats.shop.example/index.php');
  await expect(field).not.toHaveAttribute('aria-invalid');
  await expect(preview).toContainText('script-src');
  await expect(preview).toContainText('https://stats.shop.example');
  await expect(page).toHaveURL(/matomo%3Atracking%2Bserver%3D/);

  // The link brings the address back.
  const fresh = await page.context().newPage();
  await openBuilder(fresh, page.url());
  await fresh.locator('details.tool summary', { hasText: 'Matomo' }).click();
  await expect(fresh.getByRole('textbox', { name: 'Your Matomo address' })).toHaveValue('https://stats.shop.example/index.php');
  await expect(fresh.locator('.preview-policy')).toContainText('https://stats.shop.example');
});

test('a Datadog site is picked from a list, and adds its own intake address', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await pickTool(page, 'Datadog RUM');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  const preview = page.locator('.preview-policy');
  await expect(preview).not.toContainText('browser-intake');
  const site = page.getByRole('combobox', { name: 'Your Datadog site' });
  await expect(site).toHaveAccessibleDescription(/The site in your Datadog address/);
  await site.selectOption({ label: 'EU1 (datadoghq.eu)' });
  await expect(preview).toContainText('connect-src');
  await expect(preview).toContainText('https://browser-intake-datadoghq.eu');
  await expect(preview).not.toContainText('https://browser-intake-datadoghq.com');
});

test("Google's country domains are typed in one field, and only those on Google's list are added", async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await pickTool(page, 'Google Ads');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  const preview = page.locator('.preview-policy');
  await expect(preview).toContainText('https://www.google.com');
  await expect(preview).not.toContainText('https://www.google.fr');

  const field = page.getByRole('textbox', { name: "Google's country domains" });
  await expect(field).toHaveAccessibleDescription(/separated by commas, such as fr, de, co\.uk/);
  await field.fill('fr, uk, google.zz');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(/Not on the list: google\.zz\./);
  // What was understood is added all the same.
  await expect(preview).toContainText('https://www.google.fr');
  await expect(preview).toContainText('https://www.google.co.uk');
  await expect(preview).not.toContainText('google.zz');
  await field.fill('fr, uk');
  await expect(field).not.toHaveAttribute('aria-invalid');
  expect((await readAloud(page, '.tool-fields')).join(' ')).toContain("Google's country domains");

  const fresh = await page.context().newPage();
  await openBuilder(fresh, page.url());
  await expect(fresh.locator('.preview-policy')).toContainText('https://www.google.co.uk');
});

test("Contentsquare's frames on the site's own domains get a value each", async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await pickTool(page, 'Contentsquare');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  await page.getByRole('checkbox', { name: 'Cross-domain tracking (frames on your own domains)' }).check();
  const preview = page.locator('.preview-policy');
  await expect(preview).not.toContainText('csxd.');
  const field = page.getByRole('textbox', { name: 'Your cross-domain tracking domains' });
  await expect(field).toHaveAccessibleDescription(/"csxd\." is added before each/);
  await field.fill('https://www.one.example/, csxd.two.example, shop');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(/Not a domain: shop\./);
  await expect(preview).toContainText('csxd.one.example');
  await expect(preview).toContainText('csxd.two.example');
  await expect(preview).not.toContainText('csxd.csxd.');
  await field.fill('one.example, two.example');
  await expect(field).not.toHaveAttribute('aria-invalid');
  expect((await readAloud(page, '.tool-fields')).join(' ')).toContain('Your cross-domain tracking domains');
});

for (const tool of ['Google Analytics 4', 'Google Ads']) {
  test(`${tool} sends to a tagging server on a subdomain once its address is typed`, async ({ page }) => {
    await openBuilder(page, '/build#b=allowlist&step=tools');
    await pickTool(page, tool);
    await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
    await page.getByRole('checkbox', { name: 'Server-side tagging, on a subdomain' }).check();
    const field = page.getByRole('textbox', { name: "Your tagging server's address" });
    await expect(field).toHaveAccessibleDescription(/on a subdomain of your site/);
    await field.fill('sgtm.shop.example');
    for (const directive of ['img-src', 'connect-src', 'frame-src']) {
      await expect(page.locator('.preview-policy')).toContainText(new RegExp(`${directive} [^;]*https://sgtm\\.shop\\.example`));
    }
  });
}

test('with a nonce, the builder explains the placeholder and what waits on it', async ({ page }) => {
  await openBuilder(page, '/build#b=nonce&n=inline-scripts&step=review');
  await expect(page.locator('.policy')).toContainText("'nonce-REPLACE_PER_PAGE' 'strict-dynamic'");
  await expect(page.locator('.policy')).not.toContainText("'unsafe-inline'");
  await page.getByRole('tab', { name: /Things to know/ }).click();
  await expect(page.getByRole('heading', { name: 'Replace the nonce placeholder' })).toBeVisible();
  await expect(page.locator('.companion-note', { hasText: 'Waiting on the nonce' })).toContainText('Have code written directly in the page');
});

test("with a nonce, older browsers can get the usual fallback, kept in the link", async ({ page }) => {
  await openBuilder(page, '/build#b=nonce');
  const older = page.getByRole('checkbox', { name: /Older browsers too/ });
  await expect(older).not.toBeChecked();
  const preview = page.locator('.preview-policy');
  await expect(preview).not.toContainText("'unsafe-inline'");
  await older.check();
  await expect(preview).toContainText("'unsafe-inline'");
  await expect(preview).toContainText('https:');
  await expect(page).toHaveURL(/[#&]o=1(&|$)/);
  // Only the nonce start offers it.
  await page.getByRole('radio', { name: /^No/ }).check();
  await expect(older).toHaveCount(0);
  await expect(page).not.toHaveURL(/[#&]o=1/);
});

test('the analyzer opens its policy in the builder, and the builder sends it back', async ({ page }) => {
  await openAnalyzer(page);
  await page.getByRole('button', { name: 'Try an example' }).click();
  await policyAction(page, 'link', 'Open in the builder');
  await expect(page).toHaveURL(/\/build#/);
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await expect(page.getByRole('radio', { name: /^Your current policy/ })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Paste your policy' })).toHaveValue(/default-src/);

  await page.getByRole('button', { name: /Your policy$/ }).click();
  await page.getByRole('link', { name: 'Analyze this policy' }).click();
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { name: 'Your policy' })).toBeVisible();
});

test('the builder lists inline scripts by hash, and keeps them in the link', async ({ page, context }) => {
  const errors = watchErrors(page);
  await openBuilder(page, '/build#b=allowlist&step=site');
  await page.getByRole('checkbox', { name: /Have code written directly in the page/ }).check();
  await page.getByRole('radio', { name: 'Only the ones I list' }).click();
  await page.getByRole('textbox', { name: /Paste an inline script/ }).fill(`<script>${HELLO}</script>\n<style>p {}</style>`);
  await page.getByRole('button', { name: 'Get the hash' }).click();
  await expect(page.getByRole('list', { name: 'Hashes' })).toContainText(HELLO_HASH);
  await expect(page.getByText("A <style> block was left out: it doesn't go in this list.")).toBeVisible();
  const preview = page.getByRole('complementary', { name: 'Your policy so far' });
  await expect(preview).toContainText(`script-src 'self' ${HELLO_HASH}`);
  await expect(preview).not.toContainText("'unsafe-inline'");

  const again = await context.newPage();
  await openBuilder(again, page.url().replace(/^.*?\/\/[^/]+/, ''));
  await expect(again.getByRole('list', { name: 'Hashes' })).toContainText(HELLO_HASH);
  expect(errors).toEqual([]);
});

test("the builder lists onclick attributes by hash, in their own rule with 'unsafe-hashes', and keeps them in the link", async ({ page, context }) => {
  const errors = watchErrors(page);
  await openBuilder(page, '/build#b=allowlist&step=site');
  await page.getByRole('checkbox', { name: /Use onclick="…" attributes/ }).check();
  const choice = page.locator('.inline-choice');
  await choice.getByRole('radio', { name: 'Only the ones I list' }).click();
  await choice.getByRole('textbox', { name: /Paste the elements with onclick/ }).fill(`<button onclick="${HELLO}">Hi</button>\n<a href="javascript:void(0)">x</a>`);
  await choice.getByRole('button', { name: 'Get the hash' }).click();
  await expect(choice.getByRole('list', { name: 'Hashes' })).toContainText(HELLO_HASH);
  await expect(choice.getByRole('note').filter({ hasText: 'A javascript: link was left out' })).toBeVisible();
  const preview = page.getByRole('complementary', { name: 'Your policy so far' });
  await expect(preview).toContainText(`script-src-attr 'unsafe-hashes' ${HELLO_HASH}`);
  await expect(preview).not.toContainText("'unsafe-inline'");

  const again = await context.newPage();
  await openBuilder(again, page.url().replace(/^.*?\/\/[^/]+/, ''));
  await expect(again.getByRole('list', { name: 'Hashes' })).toContainText(HELLO_HASH);
  expect(errors).toEqual([]);
});

test('the builder says when hashes change nothing because no directive restricts scripts', async ({ page }) => {
  const policy = Buffer.from("object-src 'none'; base-uri 'none'").toString('base64url');
  await openBuilder(page, `/build#b=policy&p=${policy}&n=inline-scripts&hi=&step=site`);
  await page.getByRole('textbox', { name: /Paste an inline script/ }).fill(HELLO);
  await page.getByRole('button', { name: 'Get the hash' }).click();
  await expect(page.getByRole('note').filter({ hasText: 'nothing restricts scripts' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Your policy so far' })).not.toContainText(HELLO_HASH);
});

test('tools picked under a policy that enforces Trusted Types come with a note', async ({ page }) => {
  await openBuilder(page, `/build#b=policy&p=${Buffer.from("default-src 'self'; require-trusted-types-for 'script'").toString('base64url')}&v=hotjar:tracking&step=tools`);
  await expect(page.locator('.trusted-types-note')).toBeVisible();
});

test('the steps open in order, can be revisited, and the link keeps the step', async ({ page }) => {
  const errors = watchErrors(page);
  await openBuilder(page);
  const steps = page.getByRole('navigation', { name: 'Steps' });
  // Building on your own policy waits for it to be pasted.
  await page.getByRole('radio', { name: /^Your current policy/ }).check();
  await expect(page.getByRole('button', { name: 'Next: your site' })).toBeDisabled();
  await expect(steps.getByRole('button', { name: /Your tools$/ })).toBeDisabled();

  await page.getByRole('radio', { name: /^A blank policy/ }).check();
  await expect(page.getByRole('button', { name: 'Next: your site' })).toBeEnabled();
  await steps.getByRole('button', { name: /Your tools$/ }).click();
  await expect(page.getByRole('heading', { name: 'Which tools should your site allow?' })).toBeVisible();
  await expect(steps.getByRole('button', { name: /Your tools$/ })).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'How are your own pages written?' })).toBeVisible();

  // A reload, or the link sent to someone, opens the same step.
  await expect(page).toHaveURL(/step=site/);
  await openBuilder(page, page.url().replace(/^.*?\/\/[^/]+/, ''));
  await expect(page.getByRole('heading', { name: 'How are your own pages written?' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('hints follow the chosen audience, which the analyzer then keeps', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=site');
  const evalChoice = page.locator('label.choice', { hasText: 'Run code built from text' });
  await expect(evalChoice).toContainText('Some older libraries and templates do this.');
  await page.getByRole('radio', { name: 'Developers' }).click();
  await expect(evalChoice).toContainText("Needs 'unsafe-eval'.");

  await openAnalyzer(page);
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(page.getByRole('radio', { name: 'Developers' })).toBeChecked();
});

test('from the current policy, the builder keeps what it allows and says what each tool changes', async ({ page }) => {
  const errors = watchErrors(page);
  await openBuilder(page);
  await page.getByRole('radio', { name: /^Your current policy/ }).check();
  await expect(page.getByRole('button', { name: 'Next: your site' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Paste your policy' }).fill("default-src 'self'; script-src 'self' https://www.googletagmanager.com");
  await page.getByRole('button', { name: 'Next: your site' }).click();
  await page.getByRole('button', { name: 'Next: your tools' }).click();
  await page.getByRole('radio', { name: 'Developers' }).click();

  await pickTool(page, 'Google Tag Manager');
  await page.getByRole('combobox', { name: 'Add a tool' }).press('Escape');
  const tool = page.locator('details.tool', { hasText: 'Google Tag Manager' });
  await expect(tool.locator('summary')).toContainText(/\d+ added/);
  await expect(tool).toContainText('Already allowed by https://www.googletagmanager.com');
  await expect(tool).toContainText('Added to connect-src');

  // A feature ticked adds what it needs; unticked, it goes away.
  const preview = page.getByRole('complementary', { name: 'Your policy so far' });
  await expect(preview).not.toContainText("'unsafe-eval'");
  await tool.getByRole('checkbox', { name: 'Custom JavaScript variables' }).check();
  await expect(preview).toContainText("'unsafe-eval'");
  await tool.getByRole('checkbox', { name: 'Custom JavaScript variables' }).uncheck();
  await expect(preview).not.toContainText("'unsafe-eval'");

  // What came from the pasted policy says so.
  await page.getByRole('button', { name: 'See your policy' }).click();
  await page.locator('.policy').getByRole('button', { name: "'self'" }).first().click();
  await expect(page.locator('.who-asked')).toContainText('It was in your starting point.');

  // Removing the tool takes back what it added.
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('list', { name: 'Selected tools' }).getByRole('button', { name: 'Remove Google Tag Manager' }).click();
  await expect(page.locator('details.tool')).toHaveCount(0);
  await expect(preview).not.toContainText('connect-src');
  expect(errors).toEqual([]);
});

test('a tool of our own can be edited and removed', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&step=tools');
  await page.getByRole('combobox', { name: 'Add a tool' }).fill('Our CDN');
  await page.getByRole('button', { name: 'Describe “Our CDN” yourself' }).click();
  await page.getByRole('combobox', { name: 'Kind of resource' }).selectOption('img');
  await page.getByRole('textbox', { name: 'Addresses, separated by spaces' }).fill('https://cdn.example.org');
  await page.getByRole('button', { name: 'Add this tool' }).click();
  const preview = page.getByRole('complementary', { name: 'Your policy so far' });
  await expect(preview).toContainText('https://cdn.example.org');

  // Added folded, since its needs were just typed.
  const tool = page.locator('details.tool', { hasText: 'Our CDN' });
  await tool.locator('summary').click();
  await tool.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Addresses, separated by spaces' }).fill('https://images.example.org');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(preview).toContainText('https://images.example.org');
  await expect(preview).not.toContainText('https://cdn.example.org');

  await tool.locator('summary').click();
  await tool.getByRole('button', { name: 'Remove Our CDN' }).click();
  await expect(page.locator('details.tool')).toHaveCount(0);
  await expect(preview).not.toContainText('example.org');
});

test('things to know list the findings, and offer hashes for inline scripts', async ({ page }) => {
  await openBuilder(page, '/build#b=allowlist&n=inline-scripts&step=review');
  const notes = page.getByRole('tab', { name: /Things to know/ });
  await notes.click();
  await expect(notes.locator('.count')).toHaveText(String(await page.locator('.finding').count()));
  const finding = page.locator('.finding', { hasText: "'unsafe-inline'" });
  await expect(finding.locator('.level')).toHaveText('High');
  await finding.getByRole('button', { name: 'List your inline scripts by hash instead' }).click();

  await expect(page.getByRole('heading', { name: 'How are your own pages written?' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Only the ones I list' })).toBeChecked();
  await expect(page.getByRole('complementary', { name: 'Your policy so far' })).not.toContainText("'unsafe-inline'");
});

test('put it live gives the policy for the chosen server, and what a <meta> tag cannot carry', async ({ page, sent }) => {
  await openBuilder(page, '/build#b=allowlist&step=review');
  await page.getByRole('tab', { name: /Put it live/ }).click();
  await expect(page.locator('.code-block', { hasText: 'Add to your nginx server block' })).toContainText('add_header Content-Security-Policy');

  await page.getByRole('radio', { name: 'Apache' }).click();
  const apache = page.locator('.code-block', { hasText: 'Add to your Apache config or .htaccess' });
  await expect(apache).toContainText('Header always set Content-Security-Policy');
  await apache.getByRole('button', { name: 'Copy this' }).click();
  await expect.poll(sent).toContain('n=copy-build&kind=apache');

  await page.getByRole('radio', { name: '<meta> tag' }).click();
  await expect(page.locator('.code-block', { hasText: 'Add to the <head> of every page' })).toContainText('<meta http-equiv="Content-Security-Policy"');
  await expect(page.locator('.code-block', { hasText: 'send them as HTTP headers' })).toContainText("frame-ancestors 'self'");
});
