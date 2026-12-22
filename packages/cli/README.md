# @csp-explained/cli

Check a Content-Security-Policy and the tools a site uses, build one for your tools, compare two policies, write the
report for your team, and explain what the browser blocked, in the terminal or in CI: the engine of [CSP Explained](https://csp-explained.com), with its catalogue of third-party tools and its
plain-language explanations, in English and French.

It collects nothing, and makes no network requests unless you give it a page's address with `--url`: then it makes
one, from your machine, to that address. The policies you check stay on your machine.

```sh
npx @csp-explained/cli check "default-src 'self'; script-src 'self'" --tool hotjar
```

It needs Node 22 or later. To keep it in a project: `npm install --save-dev @csp-explained/cli`, then
`npx csp-explained check …`. Every option, with the version that added it, is on
[csp-explained.com/cli](https://csp-explained.com/cli).

## Check a policy

```sh
# The policy as text, from a file (the policy, HTTP headers or HTML with a <meta> tag), piped in, or from a page
csp-explained check "default-src 'self'; script-src 'self'"
csp-explained check --file headers.txt
curl -sI https://your-site.example | csp-explained check
csp-explained check --url https://your-site.example

# With the tools your site uses: will they work, and what to add if they won't
csp-explained check --file headers.txt --tool google-tag-manager --tool hotjar:tracking --origin https://your-site.example
```

### From your site's address

`--url` reads the policy as a browser gets it: the `Content-Security-Policy` headers and the `<meta>` tags in the
`<head>` of the HTML served, after redirects (it says when it followed one, or when the page answered with an error).
`'self'` then stands for that page's origin, unless you give `--origin`. A `<meta>` tag the page's JavaScript adds
isn't in the HTML served: the console snippet of [Find my CSP](https://csp-explained.com/find-my-csp) finds it.
`explain` takes `--url` too, and `csp-explained.json` a `url`.

### From your server's configuration

`--file` also reads where the policy is written: an nginx configuration, Apache's (`.htaccess` too), a `_headers` file
(Netlify, Cloudflare Pages) or `vercel.json`. Each part of the site that gets its own policy (an nginx `location`, an
Apache `<Directory>`, a path) is checked on its own, and the command fails when one of them does. It also says what the
file does that one policy can't show: a `location` whose own `add_header` lines drop the server's policy, a policy
removed, a condition, an included file it couldn't read.

```sh
csp-explained check --file /etc/nginx/sites-available/shop.conf --tool hotjar
csp-explained check --file public/_headers
```

In JSON, such a file gives a `places` list, each with the fields a single policy's check has at the top level.

It says, for each tool, whether it works, and which rule blocks what it loads. Then come mistakes in how the policy is
written, the security findings (from Google's CSP Evaluator, explained in plain words), and the policy with what your
tools need added.

### Your tools

`--tool <id>[:<feature>,…][,<field>=<value>]`, once for each tool. `csp-explained tools` lists the tools, and
`csp-explained tools <id>` shows one tool's features and the addresses of your account it can use:

```sh
csp-explained tools analytics          # search by name, initials (ga4) or category
csp-explained tools google-ads         # its features and addresses
csp-explained check --file headers.txt --tool google-ads:conversions,country-domain=google.fr,google.de
```

A tool alone gets the features the site preselects. Without your account's addresses, a tool's lines allow more than
it needs (a wildcard), or leave out what can't be guessed.

### When it fails

| Exit code | Meaning |
|---|---|
| 0 | Passed |
| 1 | `check`: a tool is blocked, or a finding is at `--fail-on` or above. `compare`: the change adds a finding at `--fail-on` or above, or holds back a tool. `build`: something can't be allowed, or the additions bring a finding at `--fail-on` or above. `violations`: something from the site was blocked or reported |
| 2 | The command couldn't run as written: the message says why |

`--fail-on` is `high` by default: `medium` and `low` are stricter, and `never` fails on nothing, blocked tools
included. A tool that only needs the page's nonce, or that a report-only policy would only report, doesn't fail.

### Formats, voices and languages

- `--format text` (the default), `json` for scripts, `markdown` for a CI summary or a pull request comment, `sarif` for
  GitHub code scanning (with `--file`: each result points at its line).
- `--audience developer` (the default), `simple` for everyone, or `security`.
- `--lang en` or `fr`. By default, your system's language when it is one of them, otherwise English.

The JSON has a `version` field: it changes when fields are renamed or removed, or change meaning. Every command's JSON
counts policies from 1, as its text does ("policy 2"); `check`'s counted them from 0 before its version 3.

### A config file

`csp-explained.json` in the folder where the command runs (or the file given with `--config`) holds the options, so
the command in CI stays short. Options given on the command line win over it, and so does a policy given as text,
with `--file` or piped in.

```json
{
  "file": "deploy/headers.txt",
  "tools": ["google-tag-manager", "hotjar:tracking", "google-ads:conversions,country-domain=google.fr"],
  "origin": "https://your-site.example",
  "failOn": "high",
  "audience": "developer",
  "format": "text",
  "lang": "en"
}
```

`file` is read from the config file's folder.

## Write the report for your team

`explain` writes what the site's Report tab shows, for the same policy and tools, ready to paste where it goes:

```sh
# The change to make, for developers (the default), and where to set it on your server or platform
csp-explained explain --file headers.txt --tool hotjar --deploy nginx

# The message to send your IT team: email (the default), chat or ticket
csp-explained explain --file headers.txt --tool hotjar --audience simple --message ticket --origin https://your-site.example

# The security review: the findings of the policy, and those the change for your tools would add
csp-explained explain --file headers.txt --audience security
```

The developer report and the security review are Markdown. It reads the policy as `check` does, with the options of
`csp-explained.json` that apply; from a server's configuration, it writes a report for each part of the site. Mistakes
in how the policy is written go to stderr, so that what it writes is the report alone. It doesn't fail: `check` is what
fails.

## Compare two policies

`compare` says what changes from one policy to the other, as the site's Compare page does: for each kind of content,
what is newly allowed or no longer allowed, and which rule decides; the findings the change adds or fixes; and, with
`--tool`, what it does to each of your tools. Give each policy as a file, a page's address, `-` for what is piped in,
or the policy itself in quotes:

```sh
csp-explained compare https://your-site.example deploy/headers.txt --tool hotjar
git show main:deploy/headers.txt | csp-explained compare - deploy/headers.txt --format markdown
```

A server's configuration is compared part by part, as `check` reads it: two files, the same part of the site in each
(a part only one of them has is compared with no policy); a file and a policy, each part with that policy.

It fails (exit code 1) when the change adds a finding at `--fail-on` or above (`high` by default), or holds back one of
your tools; `--fail-on never` fails on nothing. It reads the tools and settings of `csp-explained.json`, not its
policy. `--format` is `text`, `json` or `markdown`.

## Build a policy

`build` writes a policy for your site and its tools, as the site's Build page does. It starts from a strict policy
(`--start allowlist`, the default, or `--start nonce` when your pages can carry a nonce, with `--older-browsers` for
the fallback of browsers too old for `'strict-dynamic'`), or from your current policy, given as for `check`, with `-`
for what is piped in (`build` waits for it only then). It adds
what your own pages need (`--need`) and what each tool's official documentation asks for (`--tool`), and nothing else:

```sh
csp-explained build --tool google-tag-manager --tool stripe --origin https://your-site.example
csp-explained build --start nonce --tool hotjar --need inline-styles --deploy nginx
csp-explained build --file deploy/headers.txt --tool stripe > policy.txt
curl -sI https://your-site.example | csp-explained build - --tool stripe
csp-explained build --html dist/ --tool stripe
```

`--need` takes what your pages do that needs an exception: `inline-scripts`, `inline-handlers`, `eval`,
`inline-styles`, `style-attributes` or `data-images`. Rather than allowing all inline code with `'unsafe-inline'`,
list each piece by its hash: `--hash inline-scripts=sha256-…`, as the browser's console gives it, or `--html` with a
built page or the folder your site is built into, which hashes every `<script>` and `<style>` block, every `onclick="…"`
and `style="…"` attribute, and takes the `integrity` hashes of each `<script src>`, each hash once.

It writes the policy alone on stdout (or, with `--deploy`, where it goes on your server or platform), and on stderr
what each tool needs and where it went, what still won't work (code that needs the page's nonce, or a hash of its own),
and the findings the additions bring. It fails (exit code 1) when something can't be allowed by adding a value, like
`onclick="…"` attributes under a nonce, which only their hashes can allow, or when the additions bring a finding at
`--fail-on` or above. `--format` is `text`, `json` or `markdown`; the last two write everything on stdout.

It reads the tools and settings of `csp-explained.json`, not its policy. `ownTools` there lists the tools the catalogue
doesn't know, with the addresses each one loads from, by kind of content (`script`, `style`, `img`, `font`, `connect`,
`frame`, `media`, `worker` or `form`): `build` adds what they need, and `check`, `explain` and `compare` check them
like the catalogue's.

```json
{
  "tools": ["stripe"],
  "ownTools": [
    {
      "name": "Our image CDN",
      "needs": {
        "img": ["https://cdn.your-site.example"],
        "font": ["https://cdn.your-site.example"]
      }
    }
  ]
}
```

## Explain what the browser blocked

Give it the messages the browser console shows when the policy blocks something (Chrome, Firefox or Safari, several at
once), or the violation reports your collector received: JSON as browsers send it (`report-to` or `report-uri`), one
report per line from your logs, or an export in JSON or CSV. As text, with `--file`, or piped in:

```sh
csp-explained violations --file console.txt
csp-explained violations --file reports.ndjson --own cdn-shop.net --since 2026-11-13
```

For each thing blocked, it says what it is, which tool in the catalogue uses it, and the safe way to allow it, then the
lines to copy into the policy, which allow what was blocked and nothing else. Reports are read together: each problem
with its reports, pages and browsers, riskiest first; whether a report-only policy can be enforced yet; and what your
site didn't cause (extensions, bots, translations…) set apart. An address no tool uses, outside your site's domain,
stays out of the lines until you say it's yours with `--own`. `--since` reads only the reports received from that day
on, as after a change to the policy.

It fails (exit code 1) when something from your site was blocked or reported; what your site didn't cause doesn't
fail. `--format` is `text`, `json` or `markdown`; the JSON has its own `version`, and for reports it is the reports
reader's export.

## In GitHub Actions

```yaml
name: CSP
on: [pull_request]
permissions:
  contents: read
  security-events: write # for the SARIF upload
jobs:
  csp:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      # The summary on the run's page, then the result that fails the job.
      - run: npx @csp-explained/cli check --format markdown --fail-on never >> "$GITHUB_STEP_SUMMARY"
      - run: npx @csp-explained/cli check --format sarif > csp.sarif
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        with:
          sarif_file: csp.sarif
      # What the pull request changes in the policy, compared with the branch it goes into.
      - if: always()
        run: |
          git fetch --depth=1 origin "$GITHUB_BASE_REF"
          git show FETCH_HEAD:deploy/headers.txt | npx @csp-explained/cli compare - deploy/headers.txt --format markdown >> "$GITHUB_STEP_SUMMARY"
```

With a `csp-explained.json` at the root of the repository, as above. Pin the version (`@csp-explained/cli@0.2.0`) to
get the same results until you choose to update: it runs on the core of the same version, and corrections to the
catalogue can change them.

## Licence

MIT. The vendor catalogue it uses comes with `@csp-explained/core`, under CC BY 4.0: see `NOTICE.md`, which says how
to credit it.
