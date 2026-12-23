/**
 * The server's tools, in the order it lists them, with the version that added each. Its own registration and the
 * site's page (`/mcp`) are both written from it. Not published: `@csp-explained/mcp/reference` exists in the
 * repository only (no such entry in `publishConfig`), and the site reads it at build time.
 */
export const TOOLS = {
  search_catalogue: '0.11.0',
  check_policy: '0.11.0',
  explain_policy: '0.11.0',
  compare_policies: '0.11.0',
  explain_violations: '0.11.0',
  build_policy: '0.11.0',
  read_page_policy: '0.11.0',
} as const satisfies Record<string, string>;

export type ToolName = keyof typeof TOOLS;
export const TOOL_NAMES = Object.keys(TOOLS) as ToolName[];
