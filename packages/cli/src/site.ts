import type { Translate } from '@csp-explained/core/i18n';

export const SITE = 'https://csp-explained.com';

/** A page of the site, in the text's language: `/vendors/hotjar` → `https://csp-explained.com/fr/vendors/hotjar`. */
export const sitePage = (t: Translate, path: string) => `${SITE}${t.locale === 'en' ? '' : `/${t.locale}`}${path}`;

/** `[label](/path)` in a message: a page of the site, or an address elsewhere. */
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const href = (t: Translate, target: string) => (target.startsWith('/') ? sitePage(t, target) : target);

/**
 * A message's inline syntax (`code`, **strong**, *em*, [[kbd]], [label](/path)) for a terminal: plain words, and a
 * link's address after its label.
 */
export const terminalText = (t: Translate, text: string) =>
  text
    .replace(LINK, (_, label: string, target: string) => `${label} (${href(t, target)})`)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/`([^`]+)`/g, '$1');

/** The same in Markdown, which reads it all but site links and keys: links get the whole address. */
export const markdownText = (t: Translate, text: string) =>
  text.replace(/\[\[([^\]]+)\]\]/g, '<kbd>$1</kbd>').replace(LINK, (_, label: string, target: string) => `[${label}](${href(t, target)})`);
