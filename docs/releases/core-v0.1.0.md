The first version of **`@csp-explained/core`**: the engine behind [CSP Explained](https://csp-explained.com), now a package you can use in your own tools.

```sh
npm install @csp-explained/core
```

## What it does

- **Reads and checks policies**: what they allow, mistakes in how they are written, and security findings.
- **Says whether a tool will work**, and which lines to add if it won't. It comes with a catalogue of more than 70 tools, built from their public documentation.
- **Builds and compares policies**, with the security findings a change adds or removes.
- **Explains violations**, from console messages or violation reports.
- **Writes reports** for an IT team, developers and security teams, and explains directives and values in plain language. Reports, explanations and the catalogue's text are in English and French.

```js
import { analyze, patchedPolicies, selectionsOf } from '@csp-explained/core';
import { vendors } from '@csp-explained/core/data/catalogue/en';

// Tool id → the features you use.
const tools = selectionsOf(vendors, { hotjar: ['tracking'] });
const analysis = analyze("default-src 'self'; script-src 'self'", tools);

console.log(analysis.vendors[0].verdict); // 'blocked'
console.log(patchedPolicies(analysis)[0].text); // the policy, with what Hotjar needs
```

It works in Node 22 or later, and in current browsers through a bundler. It makes no network requests and collects nothing. The [README](https://github.com/tcoppin/csp-explained/blob/core-v0.1.0/packages/core/README.md) has more examples, what to import, and the limits to know about.

## Licences

You can use the package in any product, including paid ones and ones that compete with CSP Explained:

- **Code, explanations and messages**: [MIT](https://github.com/tcoppin/csp-explained/blob/core-v0.1.0/packages/core/LICENSE).
- **Vendor catalogue**: [CC BY 4.0](https://github.com/tcoppin/csp-explained/blob/core-v0.1.0/catalogue/LICENSE), with credit. It was CC BY-NC 4.0 before. [How to credit it](https://github.com/tcoppin/csp-explained/blob/core-v0.1.0/packages/core/NOTICE.md).

The site and the rest of the repository stay under [FSL-1.1-MIT](https://github.com/tcoppin/csp-explained/blob/core-v0.1.0/LICENSE).

## Good to know

- **The API can still change.** Until 1.0.0, a minor version (0.2.0, 0.3.0…) can change how the package is used. Patch versions only fix things. Corrections to the catalogue can change results in any version: pin an exact version if you need the same results every time.
- **This version has no npm provenance**, because the first version of a package has to be published by hand. The next ones will be published by the repository's workflow, with provenance.

## If you host your own copy of the site, or have a fork

This doesn't change the site's pages, addresses or share links, nor the format of the catalogue's files. Files have moved:

| Before | Now |
|---|---|
| `dist/` (the built site) | `website/dist/` |
| `src/`, `public/`, `tests/` | `website/`, except what is below |
| `src/lib/` (the engine) | `packages/core/src/` |
| `src/content/` | `packages/core/content/` |

**If you deploy `dist/`, change it to `website/dist/`**, above all if your deployment deletes files that aren't in the build. The `yarn` commands still run from the root, with the same names.

To contribute, please read the new [contributor terms](https://github.com/tcoppin/csp-explained/blob/core-v0.1.0/CONTRIBUTOR-TERMS.md) first.

## What's next

A command-line tool, to check policies in CI, then an MCP server for AI assistants. Both will use this package. Ideas and problems are welcome in the [issues](https://github.com/tcoppin/csp-explained/issues).
