# @csp-explained/mcp

An MCP server that lets AI assistants check, explain, compare and build Content-Security-Policies, with the engine and
the sourced tools catalogue of [CSP Explained](https://csp-explained.com), instead of answering from memory. It runs on
your machine.

## Add it to your assistant

It needs Node 22 or later. Many assistants read their MCP servers from a JSON file with this shape (your assistant's
documentation says which file):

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

Some have a command for it: see [the documentation](https://csp-explained.com/mcp). Then ask in your own words: "Will
Hotjar work with this policy?", "What did this console error block?", "Write a policy for Stripe and Google Analytics,
for nginx."

## Tools

| Tool | What it does |
|---|---|
| `search_catalogue` | What a third-party tool needs in a policy, from its vendor's documentation, or which tool uses an address. |
| `check_policy` | Whether the site's tools will work, which rule blocks what, the risks the policy leaves, and what to change. |
| `explain_policy` | A report as Markdown: the change to make, the message to IT, or the security review. |
| `compare_policies` | What a change to a policy really does, the risks it brings or removes, and its effect on the tools. |
| `explain_violations` | Messages from the browser console, or violation reports: the tool behind each one, and the lines to change. |
| `build_policy` | A policy for a site and its tools, with the code for a server. |
| `read_page_policy` | The policy a page sends, from its address. The only one that uses the network. |

Each answers in English or French, and only reads: none changes a file or a site. Policies can be given as text, HTTP
headers, HTML, or a server's configuration (nginx, Apache, `_headers`, `vercel.json`).

## What leaves your machine

- **The server sends nothing anywhere**, except one request to a page (and its redirects) when `read_page_policy` is
  asked for it, without cookies. It collects nothing.
- **Your assistant reads what you give it and what the server answers**, under its provider's terms. Violation reports can
  hold the addresses of pages your visitors opened. Samples of code in reports are left out unless asked for.
- **Private networks are refused.** An assistant can be tricked, by a text it reads, into asking for an address inside
  your network, so only public pages and `localhost` are read. Start the server with `--allow-private` to lift that:
  the assistant can't.

## Versions

It shares its version with `@csp-explained/core` and `@csp-explained/cli`. Until 1.0.0, a minor version can change the
tools or their results, and corrections to the catalogue can change an answer in any version: pin an exact version to
get the same results until you choose to update.

## Licence

MIT. The vendor catalogue it uses comes with `@csp-explained/core`, under CC BY 4.0: see `NOTICE.md`, which says how
to credit it.
