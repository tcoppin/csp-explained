import { describe, expect, it } from 'vitest';
import type { Page } from '../page.ts';
import { call, connect } from '../testing.ts';

const page = (over: Partial<Page>): Page => ({ url: 'https://shop.example/', status: 200, headers: [], html: '', ...over });
const read = async (over: Partial<Page>) => call(await connect('2026', { readPage: async () => page(over) }), 'read_page_policy', { url: 'https://shop.example' });

describe('read_page_policy', () => {
  it('gives the headers and <meta> tags, and never the page', async () => {
    const r = await read({
      headers: [['Content-Security-Policy', "script-src 'self'"], ['Set-Cookie', 'session=secret']],
      html: `<head><meta http-equiv="Content-Security-Policy" content="img-src 'self'"></head><body>Private words</body>`,
    });
    expect(r).toMatchObject({ sends_policy: true, policies: 2, origin: 'https://shop.example', status: 200 });
    expect(JSON.stringify(r)).not.toMatch(/Private words|secret/);
  });

  it('says when the page sends none, and when another address answered', async () => {
    const r = await read({ url: 'https://www.shop.example/', status: 404 });
    expect(r).toMatchObject({ sends_policy: false, policy: '', policies: 0 });
    expect(r.notes).toHaveLength(2);
  });
});
