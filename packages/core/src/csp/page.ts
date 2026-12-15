import { attributes, COMMENT, metaTags } from './html.ts';

/** What a page's response sets, read as `parse` reads it. */
export interface PageInput {
  /** One `Content-Security-Policy[-Report-Only]: …` line per header, then the `<meta>` tags browsers apply. */
  text: string;
  /** CSP `<meta>` tags browsers ignore: outside the `<head>`, where a policy has no effect. */
  ignoredMeta: number;
}

const CSP_HEADER = /^content-security-policy(?:-report-only)?$/i;
/** Elements whose content is text, not tags: a `<meta>` written there is no tag. */
const RAW_TEXT = /<(script|style|template|noscript|textarea|title|xmp|iframe|noembed|noframes)(?=[\s/>])/gi;

/**
 * The markup with each element whose content is text replaced by a space, which keeps the tags around it apart. Read
 * once from start to end: an element never closed takes the rest of the page, as in browsers.
 */
function withoutRawText(markup: string): string {
  const parts: string[] = [];
  let kept = 0;
  RAW_TEXT.lastIndex = 0;
  for (let m = RAW_TEXT.exec(markup); m; m = RAW_TEXT.exec(markup)) {
    parts.push(markup.slice(kept, m.index), ' ');
    const open = markup.indexOf('>', RAW_TEXT.lastIndex);
    const close = open < 0 ? null : new RegExp(`</${m[1]}\\s*>`, 'gi');
    if (close) close.lastIndex = open + 1;
    const end = close?.exec(markup);
    if (!end) return parts.join('');
    kept = RAW_TEXT.lastIndex = end.index + end[0].length;
  }
  return parts.join('') + markup.slice(kept);
}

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
  const markup = withoutRawText(html.replace(COMMENT, ' '));
  const end = HEAD_END.exec(markup)?.index ?? markup.length;
  const metas = metaTags(markup).filter(({ tag }) => CSP_HEADER.test(attributes(tag).get('http-equiv')?.trim() ?? ''));
  const applied = metas.filter((m) => m.index < end).map(({ tag }) => tag);
  return { text: [...lines, ...applied].join('\n'), ignoredMeta: metas.length - applied.length };
}
