import { describe, expect, it } from 'vitest';
import { bakedIsStale } from '../../src/lib/baked';

const entry = {
  malId: 4181,
  title: 'CLANNAD: After Story',
  titleEn: null,
  image: null,
  type: 'TV',
  status: 'Completed',
  watched: 24,
  total: 24,
  added: '2026-12-14T15:38:33',
  genres: [],
  year: 2008,
  studio: null,
  duration: 24,
};

describe('whether the live page needs a rebuild', () => {
  const baked = { annotations: { 'mal:4181': { refinedScore: 99 } }, entries: [{ ...entry, community: 88, color: '#f1e450' }] };

  it('is current when the database says the same (its entries lack the weekly community scores)', () => {
    expect(bakedIsStale(baked, { annotations: { 'mal:4181': { refinedScore: 99 } }, entries: [{ ...entry, community: null, color: null }] })).toBe(false);
  });

  it('is stale after a note, a status or a hand-added title changed', () => {
    expect(bakedIsStale(baked, { annotations: { 'mal:4181': { refinedScore: 98 } }, entries: [entry] })).toBe(true);
    expect(bakedIsStale(baked, { annotations: baked.annotations, entries: [{ ...entry, status: 'Plan to Watch', watched: 0 }] })).toBe(true);
    expect(bakedIsStale(baked, { annotations: baked.annotations, entries: [] })).toBe(true);
  });
});
