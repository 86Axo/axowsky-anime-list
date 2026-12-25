import { describe, expect, it } from 'vitest';
import { sanitizeAnnotation } from '../../src/lib/annotations';
import { annotate, type ListItem, type ViewItem } from '../../src/lib/model';
import { applyState, DEFAULT_STATE, HEADS_FROM, listHeads } from '../../src/lib/query';
import { renderItem, renderRows, renderSpread, spreadHeight, tierSpread } from '../../src/lib/render';

const item = (title: string, extra: Partial<ListItem> = {}): ListItem => ({
  key: `oa:${title.toLowerCase().replace(/\W+/g, '-')}`,
  altKey: null,
  title,
  titleEn: null,
  malId: null,
  image: null,
  status: 'Completed',
  score: null,
  watched: 12,
  total: 12,
  type: 'TV',
  added: null,
  genres: [],
  year: null,
  malScore: null,
  studio: null,
  duration: null,
  community: null,
  coverColor: null,
  ...extra,
});
const rowsOf = (items: ViewItem[]): ViewItem[][] => items.map((i) => [i]);
/** `n` titles with the scores given in turn. */
const scored = (scores: (number | null)[]): ViewItem[] =>
  annotate(
    scores.map((_, i) => item(`T${String(i).padStart(2, '0')}`)),
    Object.fromEntries(scores.map((s, i) => [`oa:t${String(i).padStart(2, '0')}`, sanitizeAnnotation({ refinedScore: s })])),
  );
const heads = (rows: ViewItem[][], ...rest: [sort: Parameters<typeof listHeads>[1], english?: boolean]) =>
  [...listHeads(rows, ...rest)].map(([at, h]) => `${at} ${h.id} ${h.count}`);

describe('headings in the list', () => {
  const many = scored([...Array(8).fill(97), ...Array(9).fill(72), ...Array(5).fill(null)]);

  it('stand before the first row of each tier and count its rows', () => {
    expect(heads(rowsOf(applyState(many, DEFAULT_STATE)), 'score')).toEqual(['0 sp 8', '8 b 9', '17 none 5']);
  });

  it('are left out of a short list, and where there would be only one', () => {
    expect(heads(rowsOf(many.slice(0, HEADS_FROM - 1)), 'score')).toEqual([]);
    expect(heads(rowsOf(scored(Array(30).fill(97))), 'score')).toEqual([]);
  });

  it('go by the first letter, accents and signs aside, when sorted by title', () => {
    const list = annotate(['Ōkami', 'Oshi', '91 Days', '.hack', ...Array.from({ length: 20 }, (_, i) => `Z${i}`)].map((t) => item(t)), {});
    const sorted = applyState(list, { ...DEFAULT_STATE, sort: 'title', dir: 'asc' });
    expect(heads(rowsOf(sorted), 'title')).toEqual(['0 # 2', '2 O 2', '4 Z 20']);
  });

  it('follow the English names when the page shows those', () => {
    const list = annotate(
      [item('Shingeki', { titleEn: 'Attack' }), item('Aria'), ...Array.from({ length: 20 }, (_, i) => item(`M${i}`, { titleEn: `Name ${i}` }))],
      {},
    );
    const state = { ...DEFAULT_STATE, sort: 'title', dir: 'asc' } as const;
    expect(applyState(list, state).slice(0, 2).map((i) => i.title)).toEqual(['Aria', 'M0']);
    const english = applyState(list, state, true);
    expect(english.slice(0, 2).map((i) => i.title)).toEqual(['Aria', 'Shingeki']);
    expect(heads(rowsOf(english), 'title', true)).toEqual(['0 A 2', '2 N 20']);
  });

  it('go by ten points of the community score, and by the side I am on', () => {
    const list = annotate(
      Array.from({ length: 24 }, (_, i) =>
        item(`T${i}`, { score: 8, community: i < 20 ? { score: [100, 88, 80, 72][i % 4]!, source: 'anilist' } : null }),
      ),
      {},
    );
    const by = (sort: 'community' | 'gap') => heads(rowsOf(applyState(list, { ...DEFAULT_STATE, sort })), sort);
    expect(by('community')).toEqual(['0 90 5', '5 80 10', '15 70 5', '20 none 4']);
    expect(by('gap')).toEqual(['0 up 5', '5 even 5', '10 down 10', '20 none 4']);
  });

  it('come with their rows, page by page, each one once', () => {
    const rows = rowsOf(applyState(many, DEFAULT_STATE));
    const map = listHeads(rows, 'score');
    const first = renderRows(rows, map, 0, 10);
    const rest = renderRows(rows, map, 10, 60);
    expect(first.match(/class="lhead"/g)).toHaveLength(2);
    expect(rest.match(/class="lhead"/g)).toHaveLength(1);
    expect(first).toMatch(/^<li class="lhead" data-tier="sp"><h3 class="lhead__title"><span class="lhead__mark lhead__mark--top">S\+<\/span> <span>Masterpiece<\/span><\/h3>/);
    expect(rest).toContain('Not rated');
    expect((first + rest).match(/<li class="item/g)).toHaveLength(22);
  });
});

describe('the filter by tier', () => {
  const items = scored([97, 97, 97, 97, 72, null, null, null, null, null]);
  const spread = tierSpread(items);

  it('counts every tier, and the titles without a score apart', () => {
    expect([spread.sp, spread.b, spread.f, spread.none]).toEqual([4, 1, 0, 5]);
  });

  it('draws the columns on the scale of the fullest tier', () => {
    expect([spreadHeight('sp', spread), spreadHeight('b', spread), spreadHeight('f', spread), spreadHeight('none', spread)]).toEqual([1, 0.25, 0, 1]);
    // A single title among many is still seen.
    expect(spreadHeight('b', { ...spread, sp: 200 })).toBe(0.08);
  });

  it('is one group of radio buttons: all, the tiers, not rated', () => {
    const html = renderSpread(items);
    expect(html.match(/<input class="vh" type="radio" name="tier"/g)).toHaveLength(19);
    expect(html).toContain('value="" checked>');
    expect(html).toContain('title="S+ Masterpiece, 95–100"');
    expect(html).toContain('title="– Not rated"');
  });
});

describe('a row', () => {
  it('fills the line under the progress as far as I have seen', () => {
    const [half, none] = annotate([item('A', { watched: 6 }), item('B', { watched: 3, total: null })], {});
    expect(renderItem(half!)).toContain('<span class="item__progress st--completed" style="--seen:50%"><span class="vh">Progress </span>6 / 12</span>');
    expect(renderItem(none!)).toContain('--seen:0%');
  });

  it('keeps the other name apart from the facts, so that a phone can put the facts first', () => {
    const [both, one] = annotate([item('A', { titleEn: 'B', year: 2020 }), item('C', { year: 2021 })], {});
    expect(renderItem(both!)).toMatch(/<p class="item__meta"><span class="item__alt">.*<\/span> <span class="item__facts">TV · 2020<\/span><\/p>/);
    expect(renderItem(one!)).toContain('<p class="item__meta"><span class="item__facts">TV · 2021</span></p>');
  });
});
