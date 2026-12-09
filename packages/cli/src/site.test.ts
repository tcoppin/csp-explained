import { describe, expect, it } from 'vitest';
import { translator } from '@csp-explained/core/i18n';
import { markdownText, sitePage, terminalText } from './site.ts';

const en = translator('en');
const fr = translator('fr');

describe("the site's pages and the messages' syntax", () => {
  it('names a page in the text’s language', () => {
    expect(sitePage(en, '/nonces')).toBe('https://csp-explained.com/nonces');
    expect(sitePage(fr, '/vendors/hotjar')).toBe('https://csp-explained.com/fr/vendors/hotjar');
  });

  it('writes the inline syntax as plain words for a terminal, with each link’s address', () => {
    expect(terminalText(en, 'Add `x` to **your** *rule*, press [[F12]], or [use a nonce](/nonces).')).toBe(
      'Add x to your rule, press F12, or use a nonce (https://csp-explained.com/nonces).',
    );
    expect(terminalText(fr, '[Hotjar](/vendors/hotjar) and [MDN](https://developer.mozilla.org)')).toBe(
      'Hotjar (https://csp-explained.com/fr/vendors/hotjar) and MDN (https://developer.mozilla.org)',
    );
    // A wildcard in an address isn't emphasis.
    expect(terminalText(en, 'https://*.hotjar.com and *.example')).toBe('https://*.hotjar.com and *.example');
  });

  it('keeps Markdown as it is, but gives site links their whole address', () => {
    expect(markdownText(fr, 'Add `x`, press [[F12]], or [use a nonce](/nonces).')).toBe('Add `x`, press <kbd>F12</kbd>, or [use a nonce](https://csp-explained.com/fr/nonces).');
  });
});
