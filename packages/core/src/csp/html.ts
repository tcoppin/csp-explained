/** Just enough HTML to find `<meta>` tags as browsers do, in a page or in what was pasted. */

/**
 * The `<meta>` tags, each to the `>` that ends it: one in a quoted value doesn't. Read once from start to end, so a
 * page of any size takes as long as its length: a tag or a quote never closed ends the reading, since a browser reads
 * all that follows as part of it.
 */
export function metaTags(html: string): { tag: string; index: number }[] {
  const found: { tag: string; index: number }[] = [];
  const lower = html.toLowerCase();
  let from = 0;
  for (;;) {
    const start = lower.indexOf('<meta', from);
    if (start < 0) return found;
    from = start + 5;
    // `<metadata>` is another element.
    if (from < html.length && !/[\s/>]/.test(html[from]!)) continue;
    let i = from;
    for (;;) {
      if (i >= html.length) return found;
      const c = html[i]!;
      if (c === '>') break;
      i++;
      if (c !== '=') continue;
      // Only a quote right after "=" opens a value.
      while (i < html.length && /\s/.test(html[i]!)) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        if (close < 0) return found;
        i = close + 1;
      }
    }
    found.push({ tag: html.slice(start, i + 1), index: start });
    from = i + 1;
  }
}

/** A comment, to its end or to the end of the input: what it holds isn't markup. */
export const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;

const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** A tag's attributes, by lower-case name; the first one wins when a name is repeated, as in browsers. */
export function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>();
  const inner = tag.replace(/^<[a-z]+/i, '').replace(/\/?>$/, '');
  for (const m of inner.matchAll(ATTRIBUTE)) {
    const name = m[1]!.toLowerCase();
    if (!found.has(name)) found.set(name, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return found;
}

const NAMED: Record<string, string> = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&', nbsp: ' ' };

/** Character references, decoded once (`&amp;quot;` is the text `&quot;`): named, decimal and hexadecimal. */
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));?/gi, (whole, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (name !== undefined) return whole.endsWith(';') ? (NAMED[name.toLowerCase()] ?? whole) : whole;
    const code = dec !== undefined ? Number.parseInt(dec, 10) : Number.parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '�';
  });
}
