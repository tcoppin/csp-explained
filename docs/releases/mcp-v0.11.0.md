The first version of **`@csp-explained/mcp`**, 0.11.0: it shares its version with `@csp-explained/core` and `@csp-explained/cli`, and runs on the core of the same version. It is an MCP server: AI assistants that speak the [Model Context Protocol](https://modelcontextprotocol.io) can check, explain and build Content-Security-Policies with the engine of [CSP Explained](https://csp-explained.com), instead of guessing.

```json
{
  "mcpServers": {
    "csp-explained": {
      "command": "npx",
      "args": ["-y", "@csp-explained/mcp"]
    }
  }
}
```

## What it does

- **`search_catalogue`** finds what a tool needs in a policy, from its vendor's documentation, or which tool uses an address.
- **`check_policy`** says whether the site's tools will work, what risks the policy leaves, and what to change.
- **`explain_policy`** writes the change to make, the message to the IT team or the security review.
- **`compare_policies`** says what a change to a policy really does.
- **`explain_violations`** explains messages from the browser console and violation reports.
- **`build_policy`** writes a policy for a site and its tools.
- **`read_page_policy`** reads the policy a page sends.

All of them answer in English or French. It needs Node 22 or later, and runs on your machine. [How to add it to your assistant](https://csp-explained.com/mcp).

## What leaves your machine

- **The server sends nothing anywhere**, except one request to a page when `read_page_policy` is asked for it. It refuses addresses on private networks, unless you start it with `--allow-private`.
- **Your assistant reads what you give it and what the server answers**, under its provider's terms. Violation reports can hold the addresses of pages your visitors opened.

## Licences

- **The server**: [MIT](https://github.com/tcoppin/csp-explained/blob/mcp-v0.11.0/packages/mcp/LICENSE).
- **The vendor catalogue** it uses comes with `@csp-explained/core`, under CC BY 4.0. [How to credit it](https://github.com/tcoppin/csp-explained/blob/mcp-v0.11.0/packages/mcp/NOTICE.md).

## Good to know

- **Tools and their results can still change.** Until 1.0.0, a minor version (0.12.0, 0.13.0…) can change them. Patch versions only fix things.
- **The three packages come out together, with the same version**, so new tools in the catalogue reach the server too. Pin an exact version if you need the same results every time.
- **This version has no npm provenance**, because the first version of a package has to be published by hand. The next ones will be published by the repository's workflow, with provenance.

Ideas and problems are welcome in the [issues](https://github.com/tcoppin/csp-explained/issues).
