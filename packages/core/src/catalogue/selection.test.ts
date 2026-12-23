import { describe, expect, it } from 'vitest';
import type { Vendor } from './types.ts';
import { closeTools, pickTools } from './selection.ts';

const vendor = (id: string, name: string, extra: Partial<Vendor> = {}): Vendor => ({
  id,
  name,
  category: 'analytics',
  website: 'https://example.com',
  sources: [],
  lastVerified: '2026-12-01',
  confidence: 'verified',
  features: [
    { id: 'tracking', label: 'Tracking', default: true, requirements: [] },
    { id: 'surveys', label: 'Surveys', default: false, requirements: [] },
  ],
  ...extra,
});
const hotjar = vendor('hotjar', 'Hotjar');
const plain = vendor('plain', 'Plain', { features: [{ id: 'a', label: 'A', default: false, requirements: [] }, { id: 'b', label: 'B', default: false, requirements: [] }] });
const catalogue = [hotjar, plain];

describe('pickTools', () => {
  it('takes the features the site preselects, or all of them when it preselects none', () => {
    expect(pickTools(catalogue, [{ id: ' Hotjar ' }, { id: 'plain' }])).toEqual({ picked: { hotjar: ['tracking'], plain: ['a', 'b'] } });
  });

  it('takes the features named, and joins those of a tool named twice', () => {
    expect(pickTools(catalogue, [{ id: 'hotjar', features: ['surveys'] }, { id: 'hotjar', features: ['tracking', 'surveys'] }])).toEqual({ picked: { hotjar: ['surveys', 'tracking'] } });
  });

  it('says what is wrong with the first tool that cannot be used', () => {
    expect(pickTools(catalogue, [{ id: 'hotjr' }])).toEqual({ problem: { code: 'unknown', tool: 'hotjr', close: [hotjar] } });
    expect(pickTools(catalogue, [{ id: 'hotjar', features: ['nope'] }, { id: 'hotjr' }])).toEqual({ problem: { code: 'feature', vendor: hotjar, feature: 'nope' } });
    expect(pickTools(catalogue, [{ id: 'hotjar', fields: [['site', 'x']] }])).toEqual({ problem: { code: 'field', vendor: hotjar, field: 'site' } });
  });
});

it('suggests tools for a typo or a part of the id, and nothing for something else', () => {
  expect(closeTools(catalogue, 'hotjr').map((v) => v.id)).toEqual(['hotjar']);
  expect(closeTools(catalogue, 'the-hotjar')).toEqual([hotjar]);
  expect(closeTools(catalogue, 'zzzzzz')).toEqual([]);
});
