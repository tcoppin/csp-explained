# @csp-explained/core

Check, explain, build and compare Content-Security-Policies: the engine of
[CSP Explained](https://csp-explained.com), with its catalogue of third-party tools and its plain-language
explanations, in English and French.

It makes no network requests and collects nothing: the policies you check stay where your code runs.

```sh
npm install @csp-explained/core
```

It needs Node 22 or later, or a current browser through a bundler. It is ES modules only, and includes its types.

## Will a tool work with this policy?

```js
import { analyze, patchedPolicies, selectionsOf } from '@csp-explained/core';
import { vendors } from '@csp-explained/core/data/catalogue/en';

// Tool id → the features you use.
const tools = selectionsOf(vendors, { hotjar: ['tracking'] });
const analysis = analyze("default-src 'self'; script-src 'self'", tools);

console.log(analysis.vendors[0].verdict); // 'blocked'
console.log(patchedPolicies(analysis)[0].text); // the policy, with what Hotjar needs
console.log(analysis.introducedFindings); // the security findings that change would add
```

Pick tools with `selectionsOf()`. Some have addresses that depend on your account: it puts yours in, given as
`'<field id>=<value>'` next to the features (each tool lists its `fields`). Without it, an entry allows more than you
need (a wildcard, or every address the vendor has), or leaves the address out.

Your own tools can be checked too: pass objects of the `Vendor` type (from `@csp-explained/core/catalogue`).

## Write a report

```js
import { analyze } from '@csp-explained/core';
import { translator } from '@csp-explained/core/i18n';
import { developerReport, itRequest, securityReport } from '@csp-explained/core/reports';

const analysis = analyze("script-src 'self' 'unsafe-inline'", []);
const t = translator('fr');

console.log(securityReport(analysis, t)); // Markdown
console.log(developerReport(analysis, t)); // Markdown
console.log(itRequest(analysis, t, { format: 'email', toolUrl: 'https://example.com' })); // a message to send
```

## Explain a value

```js
import { parse } from '@csp-explained/core/csp';
import { explainSource } from '@csp-explained/core/explanations';
import * as explanations from '@csp-explained/core/data/explanations/en';

const [directive] = parse("script-src 'unsafe-inline'").policies[0].directives;

console.log(explanations.directives[directive.name].simple);
console.log(explainSource(explanations, directive.values[0]).developer); // or .simple, .security
```

## What to import

| Import | What it has |
|---|---|
| `@csp-explained/core` | The main functions: `parse`, `analyze`, `selectionsOf`, `compare`, `buildPolicy`, `explainViolations`, `explainReports`, `evaluateSecurity` |
| `…/csp` | Lower-level functions: directives, fallback, matching, differences, changes to make, hashes |
| `…/catalogue` | Working with tools: types, account addresses, search, categories (not the tools themselves) |
| `…/reports` | Reports as text, CSV and JSON |
| `…/i18n` | The translator for the reports (`en`, `fr`) |
| `…/explanations` | Finding the explanation of a value |
| `…/data/catalogue/en`, `…/fr` | The tools (CC BY 4.0) |
| `…/data/explanations/en`, `…/fr` | The explanations of directives and values |

Only the main import and `…/reports` load Google's `csp_evaluator`. Each language's data is separate, so you only
load what you import.

## Limits

- A policy without findings isn't proof that a site is secure, and a policy is only one protection among others.
- The catalogue comes from each vendor's public documentation, read on the entry's `lastVerified` date. Tools change,
  and entries marked `confidence: 'partial'` can be incomplete. Test a policy with
  `Content-Security-Policy-Report-Only` before you enforce it.

## Versions

Versions follow [semantic versioning](https://semver.org/). Until 1.0.0, a minor version can change how the package
is used; patch versions only fix things. The public API is what the imports above export. Corrections to the catalogue
can change results in any version: pin an exact version if you need the same results every time.

## Licence

You can use this package in any product, including paid ones and ones that compete with CSP Explained.

- The code, explanations and messages are under the [MIT licence](LICENSE).
- The vendor catalogue (`…/data/catalogue/`) is under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). When
  you share it or something made from it, give credit, link to the licence and say if you changed it: "Vendor
  catalogue from CSP Explained (https://csp-explained.com), CC BY 4.0
  (https://creativecommons.org/licenses/by/4.0/)".

[NOTICE.md](NOTICE.md) says which files each covers. Tool names belong to their owners. The CSP Explained site is in
the same repository, under a different licence.
