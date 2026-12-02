The first version of **`@csp-explained/cli`**, 0.2.0: it shares its version with `@csp-explained/core`, and runs on the core of the same version. Check a Content-Security-Policy and the tools a site uses, in the terminal or in CI, with the engine of [CSP Explained](https://csp-explained.com).

```sh
npx @csp-explained/cli check "default-src 'self'; script-src 'self'" --tool hotjar
```

## What it does

- **`check`** says whether the tools you list will work with the policy, with the lines to add when they won't, and what risks the policy leaves. It reads the policy as text, from a file (the policy, HTTP headers or HTML), or piped in (`curl -sI https://your-site | npx @csp-explained/cli check`).
- **It fails your CI job** when a tool is blocked or on a high-level finding: `--fail-on medium`, `low` or `never` changes that.
- **It writes for people and tools**: plain text in the terminal, `--format markdown` for a job summary or a pull request comment, `--format json` for scripts, and `--format sarif` for GitHub code scanning.
- **`tools`** lists the more than 70 tools of the catalogue, and shows a tool's features and the addresses of your account to fill in.
- **It speaks your language and voice**: English or French, for developers, everyone (`--audience simple`) or security teams.
- **A `csp-explained.json` file** next to your code can hold the tools and options, so the command in CI stays short.

It needs Node 22 or later. It makes no network requests and collects nothing. The [README](https://github.com/tcoppin/csp-explained/blob/cli-v0.2.0/packages/cli/README.md) has examples for GitHub Actions.

## Licences

- **The CLI**: [MIT](https://github.com/tcoppin/csp-explained/blob/cli-v0.2.0/packages/cli/LICENSE).
- **The vendor catalogue** it uses comes with `@csp-explained/core`, under CC BY 4.0. [How to credit it](https://github.com/tcoppin/csp-explained/blob/cli-v0.2.0/packages/cli/NOTICE.md).

## Good to know

- **Options and the JSON can still change.** Until 1.0.0, a minor version (0.2.0, 0.3.0…) can change them. Patch versions only fix things. The JSON has a `version` field that changes when its fields do.
- **The CLI and the core come out together, with the same version**, so new tools in the catalogue reach the CLI too. Corrections to the catalogue can change results in any version: pin an exact version if you need the same results every time.
- **This version has no npm provenance**, because the first version of a package has to be published by hand. The next ones will be published by the repository's workflow, with provenance.

## What's next

More commands: explaining a policy in the three voices, comparing two policies, explaining violations. Then an MCP server for AI assistants, as a package of its own. Ideas and problems are welcome in the [issues](https://github.com/tcoppin/csp-explained/issues).
