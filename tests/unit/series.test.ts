import { describe, expect, it } from 'vitest';
import { groupBySeries, joinSeries, seriesOf } from '../../src/lib/series';
import { shareId, sharePath } from '../../src/lib/share';
import type { ViewItem } from '../../src/lib/model';

const item = (title: string, malId: number | null, year: number | null = 2020): ViewItem =>
  ({ key: malId === null ? `oa:${title.toLowerCase().replace(/\W+/g, '-')}` : `mal:${malId}`, title, malId, year }) as ViewItem;

describe('series', () => {
  it('joins titles that are linked, also through one that is not on the list', () => {
    // 1 → 2 → 3, with 2 not on the list; 7 and 8 linked both ways; 9 alone.
    const map = joinSeries([[1, 2], [3, 2], [8, 7], [7, 8], [9, 100]], [3, 1, 7, 8, 9]);
    expect(map).toEqual({ 1: 1, 3: 1, 7: 7, 8: 7 });
  });

  it('puts a special without a MAL match with the title its name starts with', () => {
    const items = [item('Slime Datta Ken', 5), item('Slime Datta Ken 2', 6), item('Slime Datta Ken 2: Kanwa', null), item('Slime Datta Kenshi', null), item('Lone Wolf Story', 9), item('Lone Wolf Story - Recap', null)];
    const series = seriesOf(items, { 5: 5, 6: 5 });
    expect(series.get('oa:slime-datta-ken-2-kanwa')).toBe('5');
    expect(series.has('oa:slime-datta-kenshi')).toBe(false); // another word, not the same name
    expect(series.get('oa:lone-wolf-story-recap')).toBe(series.get('mal:9'));
  });

  it('keeps the order of the list: a series stands where its first title is, the rest from old to new', () => {
    const [s3, solo, s1, s2] = [item('S3', 3, 2022), item('Solo', 9), item('S1', 1, 2018), item('S2', 2, 2020)];
    const series = new Map([['mal:1', 'x'], ['mal:2', 'x'], ['mal:3', 'x']]);
    expect(groupBySeries([s3, solo, s2, s1], series).map((r) => r.map((i) => i.title))).toEqual([['S3', 'S1', 'S2'], ['Solo']]);
  });
});

describe('the address to share', () => {
  it('is a page of its own for every kind of key', () => {
    expect(sharePath('mal:41457')).toBe('/a/41457/');
    expect(sharePath('oa:86')).toBe('/a/oa-86/'); // not to be taken for MAL id 86
    expect(shareId('title:something')).toBeNull();
  });
});
