# Contributing to CSP Explained

Thanks for helping. The most useful contributions are usually to the vendor catalogue: a tool that's missing, or an
entry that's out of date. Open an issue with a link to the vendor's official, public documentation (the site's
"Suggest a tool" and "Report an outdated entry" links do it for you), or send a pull request.

Conventions and known pitfalls for working on the code, including with Claude Code, are in [CLAUDE.md](CLAUDE.md).
Deploying the site is described in [DEPLOY.md](DEPLOY.md).

## Before you contribute: the licence of your changes

**Please read the [contributor terms](CONTRIBUTOR-TERMS.md): each pull request has a box to accept them.** In short:

| Where your change is | You license it under | We publish it under |
|---|---|---|
| `packages/` | MIT | [MIT](packages/core/LICENSE) |
| `catalogue/` | CC BY 4.0 | [CC BY 4.0](catalogue/LICENSE) |
| Everything else, such as the site | **MIT** | [FSL-1.1-MIT](LICENSE) |

You keep your copyright. **Your changes can also be in paid or closed-source versions, without payment.** Only send
what you have the right to license this way, with your employer's permission if you need it. CI checks that the box
is ticked, and that each commit is signed off ([Commit messages](#commit-messages)).

## Develop

Uses Yarn 4 (committed in `.yarn/releases`, so any global `yarn` picks the right version). `packages/core/`, `website/` and `infra/` are Yarn workspaces; every command runs from the root.

```sh
yarn install
yarn dev               # http://localhost:4321 (our own CSP is only applied by `build`)
yarn test              # unit tests (vitest)
yarn test:coverage     # the same, with the lines of the packages they run (coverage/index.html)
yarn check             # type check
yarn build && yarn test:e2e   # end-to-end tests against the production build
yarn og:image          # regenerate the link-preview image after changing the tagline or the palette
yarn catalogue:validate        # vendor catalogue schema and translation files
yarn cli check --help          # the CLI, from its sources
yarn mcp                       # the MCP server, from its sources (an assistant or the MCP Inspector starts it)
yarn i18n:status [fr] [--write]   # YAML text still in English; --write adds empty entries to translate
```

A change is ready when `yarn test`, `yarn check`, `yarn build` and `yarn test:e2e` all pass, and `yarn core:check` too when
it touches `packages/core/`, the content or the catalogue: it packs the core and tests the packed file in an empty
project. `yarn cli:check` does the same for the CLI, with the core packed beside it, when a change touches
`packages/cli/` or the core, and `yarn mcp:check` for the MCP server.

## Testing

Each decision is tested once, by the part that makes it; the parts above it only check that it arrives. End-to-end
means "as the user gets it, from where they start": the user differs for each part.

| Part | Its user starts from | Checked in the end | Command |
|---|---|---|---|
| Core | `import` of a published entry | its results, types and bundles | `yarn test` (`*.test.ts` next to the code), then `yarn core:check` |
| CLI | the `csp-explained` command | output, errors, exit code | `yarn test` (`main()` with `memoryIo()`), then `yarn cli:check` |
| MCP server | a client connected to it | the tools listed, results, errors | `yarn test` (a client in the same process), then `yarn mcp:check` |
| Site | a page in a browser | what is seen, heard and focused | `yarn build && yarn test:e2e` |

- **The core decides**: what a policy allows, findings, the tool behind an address, what a report says. Each rule
  is tested next to its code. `packages/core/src/scenarios.test.ts` chains them as someone using the package does,
  through its published entries only and with the catalogue as it is published (`loadContent`: country domains
  and other listed values filled in, unlike the YAML alone). `yarn core:check` installs the packed file in an empty
  project and runs it with Node, then in Chromium, Firefox and WebKit, which must give the same results
  (`--no-browsers` skips them where a job already ran them on the same commit).
- **The CLI** tests its options and formats through `main(args, memoryIo())`. `yarn cli:check` runs the installed
  command as a separate process for what only a real one shows: exit codes, stdout and stderr, the language from
  `LANG`, no colours when piped, a config file in a CI job, SARIF paths.
- **The MCP server** tests each tool through a real client (`packages/mcp/src/testing.ts`), on both revisions of the
  protocol; `cli.test.ts` there checks that it says what the CLI says. `yarn mcp:check` starts the installed command as
  an assistant does, and checks that nothing but the protocol is on stdout. What tests can't show is whether an assistant
  picks the right tool: after changing a name, a description or a result, ask one a few questions.
- **The site** tests what it does with a result: where it shows, which mark, what a screen reader hears, where the
  focus goes. One input per behaviour; variants of a core decision belong in the core. Text the core writes is
  taken from its messages (`said(key, vars)` in `website/tests/e2e/helpers.ts`, `translator('en')` in the CLI's
  tests), not quoted, so rewording it in the core doesn't touch the other tests.

`yarn test:coverage` shows what the unit tests leave out of the packages. What it can't see is covered
elsewhere: the CLI's `cli.ts` and `processIo`, and the server's `mcp.ts`, run only in a real process (`yarn cli:check`,
`yarn mcp:check`), and a `catch` around
`new URL` often runs in one runtime and not another (`yarn core:check` compares them).

A test that should catch a bug must fail without its fix: break the code on purpose once, and see it fail.

## Commit messages

Versions are worked out from commit titles, so every title follows
[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, the scope being optional and
the summary a plain sentence starting in lowercase.

```
feat(catalogue): add Axeptio
fix(i18n): keep the # part when switching language
docs: split the README
```

| Type | Use it for | Release |
|---|---|---|
| `feat` | A new feature, tool or language | minor |
| `fix`, `perf` | A bug fix, a catalogue correction, a speed-up | patch |
| `docs`, `chore`, `ci`, `test`, `refactor`, `style`, `build`, `revert` | Everything else | none |

A change that breaks share links, page addresses or the catalogue YAML schema adds `!` after the type
(`feat!: …`) or a `BREAKING CHANGE:` footer, and makes a major release. CI refuses titles that don't follow the
convention. To catch them before you push, enable the hook once in your clone:

```sh
git config core.hooksPath .githooks
```

Every commit is also signed off: `git commit -s` adds a `Signed-off-by: Your Name <your@email>` line, matching the
commit's author. It certifies the [Developer Certificate of Origin](https://developercertificate.org/): that you
wrote the change, or otherwise have the right to submit it under the licence the
[contributor terms](CONTRIBUTOR-TERMS.md) give for it (MIT for the site, not the FSL). CI refuses commits without
it (from 2026-11-25; bots are exempt), and so does the hook. `git commit --amend -s --no-edit` signs off the last
commit; for several, `git rebase --signoff main`.

Yarn refuses package versions published in the last few days (`npmMinimalAgeGate`, a supply-chain safeguard). If an install fails with "quarantined", wait or pick the previous version rather than disabling it.

### The packages' versions

`@csp-explained/core`, `@csp-explained/cli` and `@csp-explained/mcp` share one version, with a tag for each (`core-v*`,
`cli-v*`, `mcp-v*`; the site's are `v*`), and every release publishes them all: CLI 0.4.0 depends on core 0.4.0, exactly. A version that changes nothing
in the core says so in its notes. The same titles decide it, with the files each commit changes:

| Commit | Site version | Packages' version |
|---|---|---|
| Scope `core`, `cli` or `mcp`: a change to a package only | none | by type; `!` is breaking |
| Scope `catalogue` | by type | by type if it changes the tools or their translations; `!` is breaking |
| Any other scope, or none | by type | by type if it changes what is in a package; `!` isn't breaking for them |

Use `core`, `cli` or `mcp` only for what visitors of the site can't see; otherwise use
the scope of what they see. A change that breaks both the site and a package is two commits. Tests, their sample files
and `doc-snapshots.json` don't count. Before 1.0.0, features and breaking changes make a minor version, and fixes a
patch. The version in each `package.json` stays at `0.0.0`: the publish workflow sets the real one in the packed file.

A new command or option of the CLI appears on the site's [/cli](https://csp-explained.com/cli) page, which lists them
from `packages/cli/src/options.ts` with the version that added each (`SINCE`, which TypeScript makes you fill in):
write the version its release will have, the next minor one while we're at 0.x. Its text is help's (`cli.options.*`;
an option that means something else for one command has its own, `cli.options.<command>.<name>`).

A new tool of the MCP server is listed on [/mcp](https://csp-explained.com/mcp) the same way: its name and version in
`packages/mcp/src/reference.ts`, its line in `pages.mcp.tools.list` (en and fr).

## Structure

| Path | What |
|---|---|
| `packages/core/` | The core, as a package (`@csp-explained/core`) the site imports through its entries (`exports` in its `package.json`). |
| `packages/cli/` | The CLI (`@csp-explained/cli`, the `csp-explained` command), built on the core's entries. `yarn cli …` runs it from its sources. |
| `packages/mcp/` | The MCP server (`@csp-explained/mcp`), built on the core's entries: one file per tool in `src/tools/`. `yarn mcp` runs it from its sources. |
| `packages/core/src/csp/` | Pure TypeScript core: parser, fallback resolution, URL matcher (CSP Level 3), vendor compatibility, patch builder, security findings (Google's `csp_evaluator`). |
| `packages/core/src/reports/` | Report generators for each audience. |
| `packages/core/content/` | Plain-language explanations of directives and sources (YAML, validated at build); translations in `packages/core/content/<locale>/`. |
| `catalogue/vendors/` | One YAML file per tool, built from its official documentation. |
| `website/src/i18n/` | Interface text (`<locale>.json`) and page copy (`<locale>.pages.json`), in English and French. |
| `packages/core/src/i18n/` | The core's own text, such as reports and findings (`<locale>.json`), and the translator. |
| `website/src/components/` | Preact islands and Astro components, grouped by who uses them: `analyzer/` and `builder/` (one island each), `policy/` (CSP pieces both islands share), `ui/` (generic building blocks), `site/` (Astro-only, static pages). |
| `website/src/pages/[...lang]/` | Analyzer, Find my CSP, What is a CSP, tool pages, directive pages, about; built in English (`/`) and French (`/fr`). |
| `website/src/site-policy.ts` | This site's own CSP (meta policy + header policy). |
| `website/src/usage.ts` | The usage events counted (anonymous, no cookies), shared with the Lambda in `infra/lambda/`. |
| `infra/` | AWS CDK app: S3 + CloudFront, security headers, GitHub OIDC deploy role. |
| `scripts/` | Catalogue validation, translation status and vendor documentation watcher. |

## Accessibility

The site is meant for people who don't read CSPs every day, including people who use a screen reader, a keyboard
only, zoom, or Windows high-contrast mode. Part of that is checked on every run of `yarn test:e2e`; the rest needs
a person with a real screen reader.

### What the e2e suite checks

- **axe**, WCAG 2.2 A and AA, on every page in both languages and both themes, and on each view of the three tools
  (`everyView` in `website/tests/e2e/site.spec.ts`, in groups that run as separate tests, so the workers share
  them).
- **High-contrast mode**: every chosen tab, option, current page and picked part is pictured, then pictured again
  with only that state turned off; identical pictures mean the state can't be seen (`invisibleStates`).
- **No sideways scrolling**, from 320 to 1400 px wide: each page and view in `everyView`, and the analyzer, the
  comparator and the builder's last step with addresses too long for a line (every tab of the first two, for each
  audience), in both languages; every tool and directive page, at common widths (`tooWide`). On phones and tablets,
  no word is cut in two on the main pages either (`splitWords`): buttons and labels have room for their words.
- **A virtual screen reader** ([Guidepup](https://www.guidepup.dev/docs/virtual)), loaded into the built pages with
  our CSP still enforced. `readAloud(page, selector)` gives what a screen reader says going through part of a page,
  `announced(page, action)` what it says by itself while something happens. It reads the accessibility tree the way
  VoiceOver and NVDA do, but it isn't one of them: how they pronounce code, and how long things feel when heard, is
  left to the manual check.

### What a new feature or a redesign adds

Each in the spec of the area it touches, in the same commit as the change:

1. **What is shown is also said.** Anything shown by colour, a mark, strike-through or position (risky, added,
   ignored, chosen…) gets hidden text, and a `readAloud` test that hears it.
2. **What changes is announced, briefly.** Anything that appears or changes without a page load (a result, an
   added tool, a copied link) is announced in one short line from a `role="status"` that is always in the page,
   outside anything hidden until it opens. An `announced` test checks the line, and that it isn't a whole panel.
3. **The focus is never lost.** When an action removes or replaces the control that had the focus, the focus goes
   to the start of what replaced it (a heading with `tabIndex={-1}`, or the field to type in). A test checks
   where it lands with `toBeFocused()`.
4. **A new page or view** goes in a group of `everyView` (or a new group), so axe, the high-contrast test and the
   width test run on it. One that shows addresses also goes in `longAddressViews`.
5. **A new tool or a redesign of one** gets the manual check below before it ships. What to listen for in it goes
   in [docs/screen-reader-check.md](docs/screen-reader-check.md), under its page.

### Manual check with a screen reader

About 20 minutes with VoiceOver on a Mac, in Safari (the pair most VoiceOver users have). NVDA with Firefox on
Windows is the other common pair: the same steps work with its own keys.

| VoiceOver | What it does |
|---|---|
| <kbd>Cmd</kbd>+<kbd>F5</kbd> | Turn VoiceOver on or off |
| <kbd>Ctrl</kbd>+<kbd>Option</kbd> (VO) + <kbd>→</kbd> / <kbd>←</kbd> | Next / previous item |
| VO+<kbd>Space</kbd> | Press the item |
| VO+<kbd>U</kbd> | Rotor: lists of headings, links, landmarks, form controls (arrows to switch list) |
| <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd> | Next / previous control |
| <kbd>Ctrl</kbd> | Stop speaking |

Use the production build (`yarn build && yarn preview`) or the live site. For each step, note what was unclear, too
long, missing or said twice, and open an issue for it.

1. **Home page.** The rotor's headings and landmarks give a fair idea of the page. Tab to the text box: you hear
   what to paste. Paste a policy (Cmd+V): you hear "Your policy, heading level 1", then the summary (enforced, number
   of rules) and its actions.
2. **The views.** The tabs say which is open and how many things to check; the arrow keys move between them.
   "Explain it for" says which reader is chosen.
3. **Reading the policy.** Tab to the policy: you hear "Policy 1: arrow keys move between its parts, Enter
   explains one, Tab goes to the explanation". The whole policy is one Tab stop. Move with the arrow keys: each part
   says what it is, and "risky", "ignored" or "something to check" where the page shows a colour or a mark. Press
   Enter on a part: you hear one line ("'unsafe-inline' in script-src: Inline code"). Press Tab: the explanation is
   read out. Shift+Tab takes you back to the part. The "Things to check" list comes after the explanation.
4. **Will my tools work?** Search for a tool, choose it with the arrows and Enter: you hear "Hotjar added". Its
   result says what works and what's missing. Remove it: "Hotjar removed", and you're back in the search.
5. **Report.** Choose a format, copy it: the button says "Copied". Under it, "Save a copy" is a group with two
   choices and its buttons. "Print or save as PDF" opens the print window; close it and you're back on the button.
   Save the PDF, open it in Preview or a PDF reader: the headings and the policy are read in order.
6. **Edit, Done, Clear.** Edit puts you in the text box, Done back on "Your policy", Clear in the empty text box.
7. **Builder.** Choose a start and go Next: you land on the new step's question each time. On the last step, the
   values added for your tools say "added for your site or tools".
8. **Compare.** Try the example, open "Both policies": what the change added and removed is said, risky additions
   too.
9. **A guide page** (Moving to nonces): the contents list, the stack tabs and a code block's "Copy this".
10. **On a phone** (iPhone, triple-click the side button for VoiceOver), once a tool is redesigned: tap a part of the
    policy, swipe through the sheet, close it, and you're back on that part.

Write the date and what was found in the roadmap.

## Vendor catalogue

Each `catalogue/vendors/<id>.yaml` lists, per feature, what the tool needs (`type` of resource, CSP `sources`, `reason`). Rules:

- Every entry comes from the vendor's **official documentation**, listed in `sources`, with the `lastVerified` date.
- That documentation must be **public**. Some vendors only show their requirements to signed-in customers (in
  their app or a customer portal): suggest those tools only with the vendor's written approval to publish the
  list, or once the vendor makes it public.
- Use `confidence: partial` when the official page couldn't be fully captured, and explain what's missing in `notes`.
- When the vendor's documentation stops listing addresses (it moved to new ones, or to each customer's own domains),
  move their lines from `features` to `former`, with a `description` saying what replaced them. The tool's page shows
  them apart, nothing offers them to pick, and the analyzer lists a pasted policy that still has them under "Things
  to check", with a link to the vendor's documentation.
- `yarn catalogue:validate` checks the schema and that every source is a valid CSP expression.

The [roadmap](ROADMAP.md#2-vendor-catalogue) lists the tools in three groups: in the catalogue with known gaps, to
add from public documentation (anyone can suggest one with a link to the vendor's page), and private
documentation waiting for the vendor's approval.

Keeping it current: `.github/workflows/vendor-watch.yml` runs weekly. It extracts the CSP-relevant tokens (directives, keywords, hosts) from every documentation page, compares them with `catalogue/doc-snapshots.json`, and opens a pull request listing added or removed tokens. Its commit is authored by `github-actions[bot]`, so it needs no sign-off; GitHub holds the pull request's checks until a maintainer approves the run. Pages that block automated reads (Cookiebot, Hotjar, TrustArc and Usercentrics at the moment) are reported for a manual check. When a page writes its addresses with a script, so the watcher can't see them, give the same page in a form it can read under `watch` (Datadog's Markdown copies): the watcher reads that, and the site still links to the page itself.

## Translations

The site is in English (`/`) and French (`/fr`), with the same page addresses. English is the reference.
Interface text lives in `website/src/i18n/<locale>.json`, reports, findings and other text the core writes in
`packages/core/src/i18n/<locale>.json`, and page copy in `website/src/i18n/<locale>.pages.json`. YAML
content is translated in separate files that hold text only: `packages/core/content/<locale>/{directives,sources}.yaml` and
`catalogue/i18n/<locale>/<vendor id>.yaml`. Hosts, resource types and verification dates always come from the
English files, so a translation can't change what a tool needs.

A new language also needs: its code in `LOCALES` (`packages/core/src/i18n/translator.ts`), and an entry per tool for it next to the
English and French ones (`website/src/components/analyzer/Analyzer.<locale>.tsx`, and the same for `Builder`, `Compare` and
`ReportReader`), picked by the page (`website/src/pages/[...lang]/index.astro`, `build`, `compare`, `reports`).

A message that shows a number has a form per plural category, picked from `{count}` with each language's rules
(French uses the singular for 0 and 1): `"rules": { "one": "{count} rule", "other": "{count} rules" }`. Give every
language the same categories, even when the words don't change.

Each translated field records a hash of the English text it was translated from:

```yaml
features:
  tag:
    reasons:
      script: { en: c3c65a83, text: "Charge le script de suivi." }
```

When the English text changes, the hash no longer matches and the field shows in English until it is translated
again. `yarn i18n:status fr` lists what is missing or stale, and `yarn i18n:status fr --write` adds an empty entry,
with the English text as a comment, for every missing field. Keys that match nothing in English fail
`yarn catalogue:validate` and the tests.
