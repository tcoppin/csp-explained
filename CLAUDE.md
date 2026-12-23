# CLAUDE.md

CSP Explained: a free, independent web app that explains Content-Security-Policies to non-technical people,
developers and security teams. Everything runs in the browser. See `README.md` for the overview, `CONTRIBUTING.md`
for development and the catalogue rules, `DEPLOY.md` for hosting, and `ROADMAP.md` for what comes next. Add new
ideas to `ROADMAP.md`, not here.

## Working with the owner

- Neutral personal project: never brand it for any vendor. Vendor entries stay factual and sourced.
- Commit only when asked. One commit per change (they ask for separate commits); every commit must pass the
  tests on its own. Titles follow Conventional Commits (CONTRIBUTING.md › Commit messages): they decide the next
  version. Never tag, create a release or publish to npm by hand: four workflows do it, for the site
  (`v*`, deploy), the core (`core-v*`, publish-core), then the CLI (`cli-v*`, publish-cli) and the MCP server (`mcp-v*`,
  publish-mcp), both after the core's, with the same version; each
  package's first version is the exception, see DEPLOY.md. Always commit with `git commit -s`
  (DCO sign-off as the owner's git identity; CI and the commit-msg hook refuse commits without it) and end messages
  with the `Co-Authored-By` line. Don't push or deploy unless asked.
- Licences differ by folder (README › Licence), and so does what contributors grant: changes to the site come in
  under MIT and go out under the FSL (`CONTRIBUTOR-TERMS.md`). Any change to the terms gets a new version and date,
  there and in the pull request template's box. Never merge an outside pull request without its box ticked. With the
  first outside change to the site, add a file with the MIT licence and its authors' copyright lines, shipped with
  every copy of the site's code.
- Before saying a UI change is done, build it and look at it: Playwright screenshots of desktop, mobile
  (390 px) and both themes, saved in the scratchpad.
- Desktop and mobile screenshots aren't enough for a layout. After any change to CSS or markup that affects one,
  and before committing: measure the page and the changed block (`scrollWidth - clientWidth`) every 4 to 8 px from
  320 to 1400 px, on the production build, with long addresses, for each audience and language, in Chromium, Firefox
  and WebKit, on every page that shares the styles. Add a tablet screenshot (768 px). Make sure what is measured is
  on the page. `tooWide` (`website/tests/e2e/helpers.ts`) does it in Chromium; its tests must fail without the fix.
- Before every Playwright run, even of one test, check that nothing listens on port 4321
  (`lsof -nP -iTCP:4321 -sTCP:LISTEN`): Playwright would test that server instead of the build. If something does,
  don't run the tests and don't stop it: ask the owner.
- When a choice is a matter of taste (palette, layout), show options rendered on the real pages and let them pick.
- Every new feature or redesign comes with its accessibility tests in the same commit (CONTRIBUTING.md ›
  Accessibility): `readAloud` for what is shown by colour or marks, `announced` for what changes, `toBeFocused` when
  the focused control goes away, new views in `everyView`. A new tool or a redesign also needs the manual screen
  reader check: add what to listen for to `docs/screen-reader-check.md` (under its page, dated), for someone who
  uses a screen reader daily, instead of asking the owner to run it.

## Commands

```sh
yarn install
yarn dev                 # no CSP in dev: our own policy only exists in the build
yarn test                # vitest (unit), website/src/, packages/*/src/ and scripts/ (**/*.test.ts)
yarn test:coverage       # the same, with what they run of the packages (coverage/index.html)
yarn check               # types: the site (astro check), the packages (Node, no Astro), then scripts/
yarn build && yarn test:e2e   # Playwright against the production build, desktop + mobile
yarn core:check          # packs the core, tests the packed file in an empty project (npm), in Node and 3 browsers
yarn cli --help          # runs the CLI from its sources
yarn cli:check           # the same as core:check for the CLI, with the core packed beside it
yarn mcp                 # runs the MCP server from its sources, for a client that starts it (stdio)
yarn mcp:check           # the same as core:check for the MCP server, driven by a real client
yarn catalogue:validate  # vendor schema, plus translation files that don't match the English ones
yarn i18n:status [fr] [--write]   # YAML text still in English; --write adds empty entries to translate
yarn og:image            # regenerates website/public/og-image.png (tagline or palette changed)
yarn infra:synth         # CDK synth (infra/ workspace); never deploy without being asked
```

A change is ready when all of these pass: `yarn test`, `yarn check`, `yarn build`, `yarn test:e2e`, `yarn core:check`
when it touches `packages/core/`, the content or the catalogue, `yarn cli:check` when it touches `packages/cli/`
or the core, and `yarn mcp:check` when it touches `packages/mcp/` or the core.

## Layout

Yarn workspaces, with every command run from the root. Imports go one way: `website/`, `packages/cli/` and
`packages/mcp/` use `packages/core/`, the site's pages read the CLI's and the MCP server's references, `infra/` uses a few files of
`website/src/`, and the core uses none of them. `packages/` holds only
what is published to npm.

- `packages/core/`: `@csp-explained/core`, what the site does with policies, without the site. It will be published
  to npm, so it imports nothing outside its folder. In `src/`:
  - `csp/`: pure TypeScript (parser, fallback, matcher, compat, patch, security). No UI imports.
  - `catalogue/`: working with the tools' entries (types, fields, search…).
  - `reports/`: one report per audience (simple = IT message, developer, security). Printing and file names are the
    site's (`website/src/lib/reports/export.ts`).
  - `analysis.ts`: orchestrates parse → vendor checks → patches → findings.
  - `violations.ts`: explains console messages (`csp/violation.ts` reads them) and, through `violation-reports.ts`,
    violation reports (`csp/violation-report.ts` reads them; real browser samples in `csp/violation-reports/`).
  - `loader/`: zod schema and YAML loader, for `website/src/lib/site-content.ts`,
    `website/content-module.ts` and `scripts/` only. Never published.
  - The rest of the repository imports its entries (`exports` in its `package.json`), never its files. An entry lists
    each name it exports: they are the public API. In the core, imports end in `.ts` (JSON: `with { type: 'json' }`)
    and TypeScript stays erasable (no `enum`), since plain Node loads it. Only the main entry and
    `reports` load `csp_evaluator`. `scripts/core-boundaries.test.ts` checks all but the erasable part, which
    `yarn check` does.
- `packages/cli/`: `@csp-explained/cli`, the `csp-explained` command, MIT. It imports Node and the core's published
  entries only (`scripts/core-boundaries.test.ts`), and is built into one file with esbuild, the core staying a
  dependency. `main(args, io)` runs it, so tests use `memoryIo()` instead of a terminal. Every option is declared in
  `src/options.ts`, with the version that added it (`SINCE`), which help and the site's `/cli` page are written from;
  its text is `cli.*` in `src/i18n/<locale>.json` (the core's messages are merged in, never repeated). The site reads
  it through `@csp-explained/cli/reference`, an entry that isn't published, in its pages (at build time) and tests
  only; the deploy workflow counts the files that entry reads as the site's. Exit codes: 0 passed, 1 a check failed, 2 the command couldn't run as written.
- `packages/mcp/`: `@csp-explained/mcp`, the MCP server for AI assistants, MIT, stdio only. It imports Node, the core's
  published entries, the MCP SDK and zod (`scripts/core-boundaries.test.ts`). `createServer(deps)` builds it, so tests
  connect a client in process (`src/testing.ts`), on both revisions of the protocol.
  - One file per tool in `src/tools/`; `src/reference.ts` lists them, with the version that added each (the site's `/mcp`
    reads it, as `/cli` reads the CLI's). A new file directly in `src/` goes in the deploy workflow's `NOT_SITE`.
  - stdout is the protocol's: never write to it. A mistake in what was asked is an `InputError` saying what to do.
  - Descriptions are what the assistant decides from: after changing one, a name or a result, try it in a real assistant.
    Keep results short (`capped`), and pass them through `safe()`: they hold text written by others.
  - Only `src/page.ts` uses the network, and only to public addresses and localhost (`--allow-private` lifts it, for
    whoever starts the server, never the assistant). A change there needs its case in `page.test.ts`.
- The site, the CLI and the MCP server only present what the core decides. A decision about a policy or the catalogue (what is risky,
  which rule decided, what a change does, what a search finds) goes in the core with its test, even when one page
  uses it; the site maps the core's answer to its words, classes and markup.
- `website/`: the Astro site, with its `public/`, its e2e tests and `scripts/og-image.ts`. What the build uses stays
  out of `website/scripts/` and `scripts/`: the deploy workflow ignores changes there.
- `website/src/components/`: Preact islands (`client:load`) and Astro components, grouped by who uses them. Each test
  and stylesheet stays next to its code; no folders by file type (`hooks/`, `css/`, `tests/`).
  - `analyzer/`: only the analyzer island (home page): `Analyzer` and its panels, the recent analyses list,
    `analyzer.css`.
  - `builder/`: only the builder island (build page): `Builder`, `BuildPanels`, `useBuilder`, `build-state`.
  - `compare/`: only the comparator island (compare page): `Compare` and its views, `diff-layout`,
    `compare.css`.
  - `violation-reports/`: only the reports reader island (`/reports`): `ReportReader`, its example batch,
    `reports.css`.
  - `policy/`: CSP-specific pieces used by several islands (`PolicyView`, `Explanation`, `HashTool`, `ToolPicker`,
    `SiteField`, `FindingList`, `ViolationList`), the shareable URL states (`state.ts`, `compare-state.ts`) and the
    recent analyses kept in the browser (`recent.ts`).
  - `ui/`: generic building blocks with no CSP knowledge (`Tabs`, `Segmented`, `CodeBox`, `Rich`, `NewTabLink`,
    `useCopy`, `i18n.ts`). Usable from islands and Astro pages.
  - `site/`: Astro-only components for the static pages and layouts (`SiteHeader`, `CodeBlock`, `DevtoolsSketch`).
  - Put new code in the narrowest folder that fits. Imports only go "down": `analyzer/`, `builder/`, `compare/` and
    `violation-reports/` may import `policy/` and `ui/`; `policy/` may import `ui/`; `ui/` imports no other component
    folder. The islands never import each other. When code in one island becomes needed by another (or by a page), move
    it with `git mv` to `policy/` (CSP-specific) or `ui/` (generic) instead of importing across or duplicating it;
    likewise move code back down when its last other user goes away.
  - Styles follow the same rule. A component imports its own stylesheet (`Tabs.tsx` → `tabs.css`), so its look
    travels with it. Markup several islands write themselves goes in `ui/panels.css` (panels, buttons row, code
    text areas) or `policy/results.css` (tool requirements, findings), imported by the islands before their own
    stylesheet so the island's rules win ties. `analyzer.css`, `builder.css`, `compare.css` and `reports.css` hold
    only their island's rules.
- `website/tests/e2e/`: one spec per area: `analyzer`, `builder`, `compare`, `reports`, `guides` (static pages with
  behaviour of their own), `i18n` and `site` (checks run over every page). Put a test in the area it exercises; one
  that crosses islands goes with the island it ends on. Shared steps and the usage fixture (`sent`) live in
  `helpers.ts`: import `test` and `expect` from there, not from `@playwright/test`, so every test answers the usage
  events.
- `packages/core/content/*.yaml`: plain-language explanations, three voices: `simple`, `developer`, `security`.
- `catalogue/vendors/*.yaml`: one file per tool, validated by `scripts/validate-catalogue.ts`.
- YAML content is loaded at build time only (`packages/core/src/loader/`; pages call `contentFor(locale)` from
  `website/src/lib/site-content.ts`). The islands get it from `virtual:content/<locale>`
  (`website/content-module.ts`), a cached JS file, through one entry per language (`Analyzer.en.tsx`,
  `Analyzer.fr.tsx`…) that the page picks: never as a prop, which would write the whole catalogue into every page's
  HTML. `@csp-explained/core/explanations` has the types and helpers the island uses: keep YAML, zod and `node:`
  imports out of anything the island imports.
- Translations of YAML content: `packages/core/content/<locale>/*.yaml` and `catalogue/i18n/<locale>/<id>.yaml`,
  text only, each field `{ en: <hash of the English>, text }`. Missing, empty or stale fields show in English. Reasons are
  keyed by requirement type, so a feature lists each type once.
- Security findings are explained by `findings.*` in the messages (`findingKey` in the core's
  `csp/security.ts`);
  the evaluator's English description is only a fallback for kinds we don't know.
- `packages/core/src/i18n/`: the translator and the text the core writes itself (reports, findings, parsing issues…),
  with nothing about the site. `website/src/i18n/en.json`: every other interface string, merged with the core's under
  the same keys, so a message is in one or the other, never both. `website/src/i18n/en.pages.json`: the pages' copy
  (`pages.*`), kept apart so the island bundle doesn't carry it. The French files mirror them key for key (tests check
  keys, placeholders and links). No hard-coded copy in pages or components. Astro pages take `t` from
  `translatorFor(Astro)`; island components call `useT()` (`website/src/components/ui/i18n.ts`, provided by the
  Analyzer from its `locale` prop). Long-form copy goes through `<Rich t={t} msg="…" />` with its inline syntax
  (`code`, **strong**, *em*, [[kbd]], [label](/path)), never HTML.
- Long pages you read (guides, the directives list, About) use `website/src/layouts/GuideLayout.astro`: heading, lead,
  contents built from the page's `<h2>`s (margin list on wide screens, a sticky bar below 80rem) and a "Read next"
  link. The margin list is `website/src/components/site/MarginNav.astro`.
- Pages live in `website/src/pages/[...lang]/` and are built once per language (`localeParams()`): English at the root,
  French under `/fr`, same slugs. The 404 is English only (CloudFront serves one error page).
- `website/src/site-policy.ts`: this site's own CSP (meta part via Astro, header part via CloudFront in `infra/`).
- `website/src/usage.ts`: the usage events we count, shared by `track()` (`website/src/scripts/track.ts`) and the
  Lambda in `infra/lambda/`. Never send what the visitor typed. The About page and the README list what we count: keep
  them in sync.
- `website/src/stored.ts`: everything kept in the visitor's browser (`csp-explained:<name>` in localStorage; no
  cookies). Before adding storage:
  - Write it only after the visitor does something that needs it: a choice they make (theme, audience) or a feature
    they turn on (the history of analyses, off by default). Never automatically, even if it never leaves the device:
    EU ePrivacy rules (Article 5(3)) need consent for any storage that isn't strictly needed for what the visitor
    asked, and a consent banner would go against this site's spirit. An explicit opt-in is that consent.
  - Add the name to `STORED` and its line to `pages.about.stored.items` (en and fr): `website/src/stored.test.ts`
    fails on a key the code uses that isn't listed. Say how to remove it (a button, or clearing the site's data).
  - Turning a feature off removes what it stored. Keys that are only removed now go in `LEGACY` in the test.

## Pitfalls we already hit

- **Astro drops line breaks next to inline elements.** `<a>…</a>` at the end of a source line followed by a word
  on the next line renders as `…</a>word`. The same happens before the element. Break source lines only between
  plain words. An e2e test checks every page.
- **Our own CSP has no `'unsafe-inline'`.** No `style="…"` attributes and no injected `<style>`. Use classes.
  Astro hashes the `<style>` it writes but not `<script is:inline>`: the one in `Base.astro` runs only because it
  sits before the CSP `<meta>` (a `<meta>` policy only covers what follows it). An inline script anywhere else is
  blocked. The e2e suite fails on any CSP violation.
- **`[hidden]` is `display: none !important` globally**, so component display rules can't override it.
- **Don't reveal JavaScript-only controls with `hidden` plus a script.** The script runs after first paint, and
  what it reveals pushes the page down (layout shift). Mark them `data-js-only`: hidden without JavaScript, shown
  from the first paint with it (`Base.astro` sets `html.js` before anything is painted). Styles that only apply
  once a script has run go under `:global(.js)`; static tabs already work this way (`website/src/scripts/tabs.ts`).
- **Widths in `ch` move when the web font swaps in** (`ch` follows whichever font is showing). Use `em`:
  `--measure` is 68ch of Atkinson Next written in em. The fallback faces in `global.css` are sized to Atkinson's
  widths; re-measure them if the fonts change.
- **`astro preview` goes to the background when run by an agent.** Use `--ignore-lock` to keep it in the
  foreground (Playwright's `webServer` already does). Stop stray servers with `pkill -f "astro preview"`.
- **Yarn 4 refuses versions published in the last few days** (`npmMinimalAgeGate`). If an install fails with
  "quarantined", pick the previous version; don't disable the gate. Missing peer dependencies go in
  `packageExtensions` in `.yarnrc.yml`.
- **DevTools' `copy()` only works while the console evaluates the pasted code.** Chrome removes it after the first
  `await`; Firefox keeps it but silently does nothing. The console snippet is fully synchronous (sync XHR, no
  `await`). Test console code through CDP `Runtime.evaluate` with `includeCommandLineAPI: true`, not with a fake
  global.
- **Google's `csp_evaluator` can throw** on unusual values (it passes them to `new URL`, which browsers and Node
  don't read alike). We pass it only values our parser recognised, and run each check in its own `try`.
  `yarn core:check` compares the packed core's results in Node and in Chromium, Firefox and WebKit.
- **The island hydrates after first paint.** Tests must wait for `astro-island:not([ssr])` before typing.
- In screenshot scripts that inject styles, use `bypassCSP: true`. Our CSP blocks them otherwise.
- **A focus moved in a Preact `useEffect` comes too late.** It runs after the next paint, when a quick visitor (or a
  test) may already be typing elsewhere, and steals their focus. Use `useLayoutEffect`, and move only a focus that
  was lost (on `body`) or is still on the control that was pressed.
- **High-contrast mode puts a plate in the page's colour behind text.** A background in system colours (`Highlight`,
  `Mark`) needs `forced-color-adjust: none`, or its text disappears behind the plate.
- **`overflow-wrap: anywhere` also changes column sizes.** It shrinks an element's minimum width, so the grid, flex
  and table columns around it move: on the explanation, it fixed phones and made tablets scroll sideways. `body` has
  `break-word`, which wraps long words without that. Columns that hold addresses use `minmax(0, 1fr)`; keep
  `anywhere` for what must shrink (a value in a flex row or a table cell). Columns that hold words, like buttons, use
  `auto`: in `minmax(0, 1fr)`, `break-word` cuts a word wider than its column in two (`splitWords` looks for it).
- **A layout that fits here can fail on CI.** Linux breaks lines elsewhere, so a check at one width passes or fails by
  luck: check a range of widths (`tooWide`). Don't add a wait or leave widths out to make it pass: find the cause.
- **Two rules of the same specificity win by their order in the built CSS**, which can differ from the imports'. A
  component's rule that must beat a shared one names both classes (`.allow-map.change-map .via`).
- **The CloudFormation execution role is narrow** (`infra/iam/cfn-execution-policy.json`). A new kind of AWS resource
  needs that policy extended first. It can't attach managed policies: give roles inline policies (`grant*`). Every
  role gets a permissions boundary (`infra/iam/role-boundary-policy.json`): a role that needs more needs it extended too.

## Design rules

- Identity: the policy annotated like a highlighted document. The highlighter is the one bold element; keep
  everything else quiet. Avoid generic AI-site defaults (navy/cobalt, card grids, all-caps eyebrows, middle-dot
  meta strings, arrows on buttons).
- Colours only through the tokens in `website/src/styles/global.css`. Light is aubergine/plum; dark is a
  Monokai-like olive-brown, never navy. The dark token block appears twice (explicit `data-theme` and system
  preference): keep both identical. Text pairs must pass WCAG AA in both themes.
- Status colours carry meaning: green works or safer, yellow/amber worth checking, vermilion blocked or risky. The
  accent never replaces a status colour. What a policy allows or blocks, and what a change adds or removes, is a fact:
  plain ink (with + and − marks for changes). Green "Allowed" next to a high-risk `'unsafe-inline'` reads as safe.
  Risk shows only as a tag where the security review found one (`risk.ts` in the core, `RiskTag` on the site).
- One question per view: analyzer tabs, Find my CSP method tabs. Prefer progressive disclosure over long pages.
- Code is shown in a box with a caption saying where it goes and an in-box "Copy this" control: `CodeBlock.astro`
  (static pages) and `CodeBox.tsx` (island). They share the `.code-block` styles in `global.css`.
- Reading width (`.prose`, 68ch) applies to long-form pages only; interface text uses its column's width.
- Every link to another website opens in a new tab through `NewTabLink.tsx` (icon + screen-reader text), on Astro
  pages and in the island. Links within the site open in the same tab (an e2e test checks the main pages) and stay
  in the page's language: write them without a language and pass them through `localePath(t.locale, …)` (`Rich`
  does it for message links). An e2e test fails on a French page linking to an English one.
- Copy is plain, sentence case, active voice, no jargon in the "Everyone" voice. Explain trade-offs honestly
  without alarmism.

## Vendor catalogue rules

- Only from the vendor's **official documentation**, linked in `sources`, with `lastVerified`.
- Only **public** documentation (CONTRIBUTING.md › Vendor catalogue): never what is shown behind a login, including
  through an account someone has access to, unless the vendor approved publishing it in writing. Such tools wait in group 3 of
  the roadmap's catalogue section.
- `confidence: partial` when the page couldn't be fully read, with what's missing in `notes`.
- Don't bypass bot protection to read a vendor page; note it and ask the owner to check by hand.
- Run `yarn catalogue:validate` and, after adding a vendor, `yarn tsx scripts/watch-vendor-docs.ts --update`
  to snapshot its documentation.
