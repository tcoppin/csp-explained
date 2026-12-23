import { describe, expect, it } from 'vitest';
import { yamlContent } from '../../scripts/content.ts';
import { call, connect } from '../testing.ts';

describe('search_catalogue', () => {
  it('finds tools by name, abbreviation and category', async () => {
    const client = await connect();
    expect((await call(client, 'search_catalogue', { query: 'GTM' })).tools.map((t: { id: string }) => t.id)).toContain('google-tag-manager');
    expect((await call(client, 'search_catalogue', { query: 'heatmap' })).tools.map((t: { id: string }) => t.id)).toContain('hotjar');
  });

  it('gives a tool in full when it is the only match, with where it comes from', async () => {
    const { tool, credit } = await call(await connect(), 'search_catalogue', { query: 'hotjar' });
    expect(tool.features[0].loads).toContainEqual({ type: 'script', sources: ['https://static.hotjar.com', 'https://script.hotjar.com'], reason: 'Loads the tracking script.' });
    expect(tool.documentation).toMatchObject({ partial: false, sources: [expect.stringContaining('https://help.hotjar.com/')] });
    expect(credit).toContain('CC BY 4.0');
  });

  it('finds which tool uses an address', async () => {
    const client = await connect();
    expect(await call(client, 'search_catalogue', { query: 'https://static.hotjar.com/c/hotjar-1.js' })).toMatchObject({ by_address: 'exact', tool: { id: 'hotjar' } });
    expect((await call(client, 'search_catalogue', { query: 'nothing-like-this.example' })).tools).toEqual([]);
  });

  it('suggests close names, for an id too', async () => {
    const client = await connect();
    expect((await call(client, 'search_catalogue', { query: 'hotjr' })).suggestions[0].id).toBe('hotjar');
    expect(await call(client, 'search_catalogue', { id: 'hotjr' })).toMatchObject({ tools: [], suggestions: [{ id: 'hotjar' }] });
  });

  it('gives every tool of the catalogue, in each language, as its schema says', async () => {
    const client = await connect();
    for (const language of ['en', 'fr'] as const) {
      const { vendors } = await yamlContent(language);
      expect((await call(client, 'search_catalogue', { language })).tools).toHaveLength(vendors.length);
      for (const { id } of vendors) expect((await call(client, 'search_catalogue', { id, language })).tool.id).toBe(id);
    }
  });
});
