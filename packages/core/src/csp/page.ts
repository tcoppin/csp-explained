/** What a page's response sets, read as `parse` reads it. */
export interface PageInput {
  /** One `Content-Security-Policy[-Report-Only]: …` line per header, then the `<meta>` tags browsers apply. */
  text: string;
  /** CSP `<meta>` tags browsers ignore: outside the `<head>`, where a policy has no effect. */
  ignoredMeta: number;
}

const CSP_HEADER = /^content-security-policy(?:-report-only)?$/i;
const META_TAG = /<meta\b[^>]*>/gi;
const CSP_META = /\bhttp-equiv\s*=\s*["']?\s*content-security-policy(?:-report-only)?\s*["'\s>/]/i;
/** Elements whose content is text, not tags: a `<meta>` written there is no tag. */
const RAW_TEXT = /<(script|style|template|noscript|textarea|title|xmp|iframe|noembed|noframes)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
/** Where the `<head>` ends: its closing tag, or the `<body>` opening one. */
const HEAD_END = /<\/head\s*>|<body\b/i;

/**
 * The policies a page's response sets: its CSP headers, and the `<meta http-equiv>` tags in its HTML's `<head>`, as
 * a browser applies them. The HTML is never read whole, since a page about CSP may quote a header in its text.
 * Tags added by the page's JavaScript are only in the rendered page, not in the HTML served.
 */
export function pageInput(headers: [string, string][], html: string): PageInput {
  const lines = headers.filter(([name]) => CSP_HEADER.test(name.trim())).map(([name, value]) => `${name.trim()}: ${value.trim()}`);
  // Comments and text-only elements first: what they hold isn't markup. Each is replaced by a space, which keeps
  // the tags around it apart.
  const markup = html.replace(COMMENT, ' ').replace(RAW_TEXT, ' ');
  const end = HEAD_END.exec(markup)?.index ?? markup.length;
  const metas = [...markup.matchAll(META_TAG)].filter(([tag]) => CSP_META.test(tag));
  const applied = metas.filter((m) => m.index < end).map(([tag]) => tag);
  return { text: [...lines, ...applied].join('\n'), ignoredMeta: metas.length - applied.length };
}
