# CSP Explained

Understand any Content-Security-Policy, in plain language. Paste a policy and get:

- **An annotated policy**: every directive and value is highlighted and explained, for three audiences (everyone, developers, security teams).
- **What it allows**: for each type of content, where the browser accepts it from.
- **Tool compatibility**: "Will Google Tag Manager / Hotjar / Intercom… work with this policy? If not, which line is missing?"
- **A policy builder**: start from a blank policy or your current one, add the tools your site should allow (or describe your own), and get a policy where every value says who asked for it.
- **A policy comparator**: paste two versions (before and after, staging and production) and see what the change allows, blocks or fixes, the security findings it adds or removes, and which of your tools it breaks.
- **A violation report reader**: paste or open the reports your site received (`report-to` or `report-uri`, as JSON or log lines, or a collector's export in JSON or CSV) and see them grouped by problem, riskiest first (an unknown address, the checkout or sign-in pages, code blocked for visitors) rather than most reports first, with the tool behind each address, the lines to change, and what your site didn't cause set apart by cause (extensions, antivirus and adware, translation, apps' built-in browsers, bots, copies of your pages). An address no known tool uses stays out of the lines until you say you know it: a blocked script can be an attack as well as a forgotten tool. When the reports are dated, each problem shows its first and last day, you can read them from a day on (after a deploy), and what an older policy blocked but the newest allows is marked "Allowed since" that change at the end of the list: did the fix work? For a report-only policy, it says whether you can enforce it: not yet (and what's left), too soon to say, or ready. The results can be saved to share with your team or keep: printed or saved as PDF, as a standalone .html file, or as Markdown (downloaded or copied), with or without the pages; and as CSV or JSON, one row per problem, for a spreadsheet, a tracker or a SIEM.
- **A report per audience**: a message for IT that people can send as is (email, chat, ticket), a diff plus server snippets for developers, and a security review for security teams.

Everything runs in the browser: the policy is never sent anywhere. Share links keep it in the URL fragment (`#…`).
Tools described in the builder, and the last analyses once you turn the history on (to reopen one), are also remembered in the browser's own storage, never sent anywhere. The About page lists everything kept there (`website/src/stored.ts`); nothing is stored before the visitor does something that needs it.

## Usage counts

To know whether the site is useful, it counts visits and a few actions. That's all it measures:

| Event | Counted when | Label sent with it |
|---|---|---|
| `visit` | A page is opened from outside the site | The page |
| `analyze` | A policy pasted or typed by the visitor is analysed (once per page load; not the example) | None |
| `explain-error` | Console messages pasted in place of a policy are explained (once per page load) | None |
| `read-reports` | Violation reports pasted or opened on the Read reports page are read (once per page load; not the example) | Where they came from: `file` or `paste` |
| `compare` | Two policies pasted or typed by the visitor are compared (once per page load; not the example) | None |
| `example` | "Try an example" is clicked | None |
| `shared` | A share link is opened | None |
| `tool` | A tool is added in the tool picker, or among the tools a pasted policy seems set up for | The tool's catalogue id |
| `copy-report` | A report is copied | The audience and the part copied (message, diff, deploy snippet, Markdown) |
| `export-report` | A report is printed or downloaded | The audience and the format (`pdf`, `html`, `md`, `txt`) |
| `export-reports` | The results of a batch of violation reports are printed, downloaded or copied as Markdown | The format (`pdf`, `html`, `md`, `csv`, `json`, `copy`) |
| `copy-snippet` | The Find my CSP console snippet is copied | None |
| `build` | The builder's policy is shown (once per page load) | What it started from: `allowlist`, `nonce` or `policy` |
| `copy-build` | The built policy is copied | `policy`, or the deploy target (e.g. `nginx`) |

What is never sent: the policy, the site address, the console messages or reports pasted, the share link, the tools
you describe, any identifier. There are no cookies, nothing is stored in the browser for counting, and no third-party service is involved.

How it works, so you can check it:

- The page sends a request to the site's own `/e` with the event name and its label, without a referrer
  ([`website/src/scripts/track.ts`](website/src/scripts/track.ts)).
- CloudFront forwards only the query string to a small Lambda: no headers, so no IP address or user agent
  ([`infra/lib/site-stack.ts`](infra/lib/site-stack.ts)).
- The Lambda drops unknown events and any label that isn't a short id, then writes one log line per event: the time,
  the event name and its label, nothing else ([`website/src/usage.ts`](website/src/usage.ts), [`infra/lambda/usage.ts`](infra/lambda/usage.ts)).
  CloudWatch counts these lines for the dashboard. The lines are kept 13 months; the counts, 15 months.

The list above, [`website/src/usage.ts`](website/src/usage.ts) and the About page must stay in sync.

### What our own policy blocks

The site's policy is in a `<meta>` tag, where browsers ignore `report-uri` and `report-to`. So the first script of
every page ([`website/src/layouts/Base.astro`](website/src/layouts/Base.astro)) listens for the `securitypolicyviolation` event and
sends a request to `/csp-violation`, the same way as the usage counts: the directive, what was blocked and the file
that tried (cut to scheme, host and path: no query string), the line, and the page's path. Never a code sample, which
could hold what the visitor typed. Violations caused by browser extensions aren't sent, and each page sends at most five.

A second Lambda checks it all again, since anyone can call the address, and writes one line per violation
([`website/src/own-violations.ts`](website/src/own-violations.ts), [`infra/lambda/violations.ts`](infra/lambda/violations.ts)), kept
3 months. Our pages trigger none (the end-to-end tests fail on any), so the `CspExplained-ScriptViolations` alarm goes
off after a single violation by code (scripts, `eval`, Trusted Types) and stays on for 24 hours. It doesn't notify
anyone: check it, and the tables of what was blocked where, on the `CspExplained-Usage` dashboard.

## Releases

Versions follow [semantic versioning](https://semver.org/). Each one is a `vMAJOR.MINOR.PATCH` tag with a
[GitHub release](https://github.com/tcoppin/csp-explained/releases) whose notes say what changed: the releases
page is the changelog, so there is no `CHANGELOG.md`, and the tag is the version (`package.json` has none).

- **Major**: a change that breaks what people rely on: the share-link format, page addresses, or the catalogue
  YAML schema that contributors write.
- **Minor**: new features, tools or languages.
- **Patch**: fixes and catalogue corrections.

Releases are automatic. Commit titles say what kind of change each commit is (`feat`, `fix`, `docs`…, see
[CONTRIBUTING.md](CONTRIBUTING.md#commit-messages)). Every push to `main` that passes CI is deployed once the maintainer approves it; once it is live, the deploy workflow looks at the commits since the last tag and, if they include a feature, a fix or a breaking change,
tags the deployed commit and publishes the release with notes listing them. Pushes with only documentation or
housekeeping deploy without a release; their commits go into the next one. So a `v*` tag always names something that
was in production.

The packages (core, CLI and MCP server) share one version, tagged `core-v*`, `cli-v*` and `mcp-v*`, and published to
npm together by their workflows ([DEPLOY.md](DEPLOY.md#the-core-package)).

## Contributing

Suggestions and fixes are welcome, especially for the vendor catalogue. Before you send a change,
read the [contributor terms](CONTRIBUTOR-TERMS.md): changes to the site are licensed to us under MIT, and can be in paid
or closed-source versions. [CONTRIBUTING.md](CONTRIBUTING.md) covers
running the project, its structure, the catalogue rules and translations. [DEPLOY.md](DEPLOY.md) describes the
hosting setup.

## The core, as a package

The engine behind the site is on npm as [`@csp-explained/core`](https://www.npmjs.com/package/@csp-explained/core):
check, explain, build and compare policies in your own tools, with the vendor catalogue. See
[its README](packages/core/README.md).

## The CLI

[`@csp-explained/cli`](https://www.npmjs.com/package/@csp-explained/cli) checks a policy (as text, from a file or from
the site's address) and the tools a site uses in the terminal or in CI, and fails the job when a tool is blocked or a
risk is too high. It also explains what the policy blocked, from the browser console's messages or violation reports,
builds a policy for the tools a site uses, compares two policies, and writes the site's reports (the change to make, the message to IT, the security review). It
writes text, Markdown, JSON or SARIF for GitHub code scanning. See [its documentation](https://csp-explained.com/cli),
and [the page for developers](https://csp-explained.com/developers) for all the packages.

```sh
npx @csp-explained/cli check --file headers.txt --tool google-tag-manager --tool hotjar
```

## The MCP server

[`@csp-explained/mcp`](https://www.npmjs.com/package/@csp-explained/mcp) lets AI assistants search the catalogue, check,
explain, compare and build policies, and explain violations, instead of answering from memory. It runs on the user's
machine, started by the assistant with `npx -y @csp-explained/mcp`. See
[its documentation](https://csp-explained.com/mcp).

## Roadmap

What's next and the ideas backlog live in [ROADMAP.md](ROADMAP.md).

## Licence

Each part of the repository has its own licence:

| Part | Licence | In short |
|---|---|---|
| The core: [`packages/core/`](packages/core/) | [MIT](packages/core/LICENSE) | Use it in anything, including paid and competing products. Keep the copyright and licence notice. |
| The CLI: [`packages/cli/`](packages/cli/) | [MIT](packages/cli/LICENSE) | The same. |
| The MCP server: [`packages/mcp/`](packages/mcp/) | [MIT](packages/mcp/LICENSE) | The same. |
| The vendor catalogue: `catalogue/` | [CC BY 4.0](catalogue/LICENSE) | The same, with credit. |
| The site and everything else | [FSL-1.1-MIT](LICENSE) | Use, host, change and share it, except in a commercial product or service that competes with it. |

- **Crediting the catalogue**: when you share it or something made from it, give credit, link to the licence and say
  if you changed it: "Vendor catalogue from CSP Explained (https://csp-explained.com), CC BY 4.0
  (https://creativecommons.org/licenses/by/4.0/)".
- **The site**: the [Functional Source License](https://fsl.software/) is one of the [Fair Source](https://fair.io)
  licences. It isn't an open source licence, but each version also becomes available under MIT two years after its
  release. The LICENSE file has the exact terms.
- **Names**: tool names belong to their owners. No licence here gives the right to present something as made or
  approved by CSP Explained.
- **Earlier versions** stay under the licences they were published with.
