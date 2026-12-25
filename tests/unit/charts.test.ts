import { describe, expect, it } from 'vitest';
import { sanitizeAnnotation } from '../../src/lib/annotations';
import {
  inLens,
  lensLink,
  mostTime,
  renderBars,
  renderCharts,
  renderLens,
  renderTierChart,
  renderTime,
  renderYears,
  startedOnly,
  sumUp,
  tierNote,
  timeNote,
  topGroups,
  yearCounts,
  yearNote,
  type Lens,
} from '../../src/lib/charts';
import { annotate, type ListItem, type ViewItem } from '../../src/lib/model';
import { applyState, DEFAULT_STATE, parseState } from '../../src/lib/query';

const item = (title: string, extra: Partial<ListItem> = {}): ListItem => ({
  key: `oa:${title.toLowerCase()}`,
  altKey: null,
  title,
  titleEn: null,
  malId: null,
  image: null,
  status: 'Completed',
  score: 7,
  watched: extra.status === 'Plan to Watch' ? 0 : extra.status && extra.status !== 'Completed' ? 4 : 12,
  total: 12,
  type: 'TV',
  added: null,
  genres: [],
  year: 2020,
  malScore: null,
  studio: null,
  duration: 30,
  community: null,
  coverColor: null,
  ...extra,
});
const view = (items: ListItem[], notes: Record<string, object> = {}): ViewItem[] =>
  annotate(items, Object.fromEntries(Object.entries(notes).map(([t, n]) => [`oa:${t.toLowerCase()}`, sanitizeAnnotation(n)])));
/** What the link of a lens shows in the full list. */
const linked = (items: ViewItem[], lens: Lens) =>
  applyState(items, { ...DEFAULT_STATE, ...parseState(new URLSearchParams(lensLink(lens).split('#')[0])) }).map((i) => i.title);

const LIST = view(
  [
    item('Orbit', { genres: ['Action', 'Drama'], studio: 'bones', score: 9, year: 2018 }),
    item('Dry bones', { genres: ['Action'], studio: 'MAPPA', score: 5, year: 2020 }),
    item('Film', { genres: ['Drama'], studio: 'A-1 Pictures', type: 'Movie', watched: 1, total: 1, duration: 120, score: 8 }),
    item('Later', { genres: ['Drama'], status: 'Plan to Watch', studio: 'bones' }),
    item('Unrated', { genres: ['Action'], score: null, year: null, status: 'Watching' }),
  ],
  { Orbit: { refinedScore: 93 } },
);

describe('what the charts count', () => {
  it('are the titles I have started, with the mean of those I rated', () => {
    const on = startedOnly(LIST);
    expect(on).toHaveLength(4);
    expect(sumUp(on)).toEqual({ count: 4, rated: 3, mean: (93 + 50 + 80) / 3, hours: 6 + 6 + 2 + 2 });
    expect(sumUp([])).toEqual({ count: 0, rated: 0, mean: null, hours: 0 });
    expect(topGroups(on, 'genre').map((g) => [g.value, g.count, g.mean])).toEqual([['Action', 3, 71.5], ['Drama', 2, 86.5]]);
    expect(topGroups(on, 'type').map((g) => [g.value, g.count])).toEqual([['TV', 3], ['Movie', 1]]);
  });

  it('by mean only what has enough rated titles to say something', () => {
    const many = view([
      ...Array.from({ length: 4 }, (_, i) => item(`G${i}`, { studio: 'Good', score: 9 })),
      ...Array.from({ length: 6 }, (_, i) => item(`O${i}`, { studio: 'OK', score: 5 })),
      item('One', { studio: 'Lucky', score: 10 }),
    ]);
    expect(topGroups(many, 'studio').map((g) => g.value)).toEqual(['OK', 'Good', 'Lucky']);
    expect(topGroups(many, 'studio', 'mean').map((g) => g.value)).toEqual(['Good', 'OK']);
    expect(renderBars(many, 'studio', 'mean')).toContain('data-order="mean" aria-pressed="true"');
    // Nothing to rank by the mean: that order is not offered.
    expect(renderBars(LIST, 'studio')).toMatch(/data-order="mean" aria-pressed="false" disabled/);
  });

  it('every year from the first to the last, with the gaps', () => {
    expect(yearCounts(LIST)).toEqual([{ year: 2018, count: 1 }, { year: 2019, count: 0 }, { year: 2020, count: 3 }]);
    expect(yearCounts([])).toEqual([]);
    expect(yearNote(LIST)).toBe('When the titles came out: 75% of them in 2020 or later');
  });

  it('the hours of a series together, under its oldest title', () => {
    const list = view([
      item('Second', { malId: 2, year: 2012, watched: 12 }),
      item('First', { malId: 1, year: 2010, watched: 24, total: 24 }),
      item('Alone', { malId: 9, watched: 30, total: 30 }),
      item('Not yet', { status: 'Plan to Watch' }),
      item('No length', { duration: null }),
    ]);
    const series = new Map([['oa:second', '1'], ['oa:first', '1']]);
    expect(mostTime(list, series).map((r) => [r.lead.title, r.titles, r.episodes, r.hours])).toEqual([['First', 2, 36, 18], ['Alone', 1, 30, 15]]);
    const html = renderTime(list, series);
    expect(html).toContain('data-open="oa:first"');
    expect(html).toContain('2 titles · 36 episodes');
    expect(html).toContain('18 h');
    expect(html).toContain('style="--v:0.833;"');
    expect(timeNote(list, series)).toBe('33 hours in all');
    const five = view([5, 4, 3, 2, 1].map((n) => item(`T${n}`, { watched: n * 2, total: n * 2 })));
    expect(timeNote(five, new Map())).toBe('Of 15 hours, the top three took 80%');
  });

  it('says where the middle half of my scores is', () => {
    expect(tierNote(view([1, 5, 6, 8, 10].map((score) => item(`S${score}`, { score }))))).toMatch(/^Half of my scores are between 50 and 80\. /);
    expect(tierNote(LIST)).toBe('Every tile is a title, in the color of its cover');
  });
});

describe('the lens', () => {
  it('leads to exactly its titles in the full list, planned ones included', () => {
    expect(linked(LIST, { by: 'genre', value: 'Drama' })).toEqual(['Orbit', 'Film', 'Later']);
    expect(linked(LIST, { by: 'type', value: 'Movie' })).toEqual(['Film']);
    expect(linked(LIST, { by: 'tier', value: 's' })).toEqual(['Orbit']);
    expect(linked(LIST, { by: 'year', value: '2018' })).toEqual(['Orbit']);
    // "Dry bones" has the word in its title, and is by another studio.
    expect(linked(LIST, { by: 'studio', value: 'bones' })).toEqual(['Orbit', 'Later']);
    expect(linked(LIST, { by: 'studio', value: 'A-1 Pictures' })).toEqual(['Film']);
  });

  it('takes a score only where it counts', () => {
    const planned = view([item('P', { status: 'Plan to Watch', score: 9 })])[0]!;
    expect(inLens(planned, { by: 'tier', value: 's' })).toBe(false);
  });

  it('sums up its titles in one line', () => {
    const html = renderLens({ by: 'studio', value: '<b>' }, startedOnly(LIST).slice(0, 2));
    expect(html).toContain('>&lt;b&gt;</strong><span>2 titles</span>');
    expect(html).toContain('data-tier="b">72</span>');
    expect(html).toContain('12 h');
    expect(renderLens({ by: 'tier', value: 's' }, [])).toContain('data-tier="s">S Exceptional</strong><span>0 titles</span>');
  });
});

describe('the HTML of the charts', () => {
  it('has a radio button for every row and column; empty ones cannot be picked', () => {
    const tiers = renderTierChart(startedOnly(LIST));
    expect(tiers.match(/name="lens-tier"/g)).toHaveLength(17);
    expect(tiers.match(/ disabled>/g)).toHaveLength(14);
    expect(tiers).toContain('<span class="bars__range"><span class="vh">, scores </span>90–94</span>');
    const years = renderYears(LIST);
    expect(years.match(/name="lens-year"/g)).toHaveLength(3);
    expect(years).toContain('value="2019" disabled>');
    expect(years).toContain('years__col--five');
    expect(renderBars(LIST, 'type')).not.toContain('data-order');
  });

  it('says so when there is nothing to show', () => {
    const empty = renderCharts([], new Map());
    for (const id of ['genre-chart', 'studio-chart', 'year-chart', 'time-chart'] as const) expect(empty[id]).toContain('chart-empty');
    expect(empty['charts-note']).toBe('0 titles I have started');
    expect(renderCharts(LIST, new Map())['charts-note']).toBe('4 titles I have started');
  });
});

describe('the search by studio and year', () => {
  const find = (q: string) => applyState(LIST, { ...DEFAULT_STATE, q }).map((i) => i.title);
  it('takes both exactly, together with other words', () => {
    expect(find('bones')).toEqual(['Orbit', 'Dry bones', 'Later']);
    expect(find('studio:Bones')).toEqual(['Orbit', 'Later']);
    expect(find('studio:"a-1 pictures"')).toEqual(['Film']);
    expect(find('studio:bones lat')).toEqual(['Later']);
    expect(find('year:2018')).toEqual(['Orbit']);
    expect(find('studio:nobody')).toEqual([]);
  });
  it('finds a year that is written out, and no other number for it', () => {
    expect(find('2018')).toEqual(['Orbit']);
    expect(find('201')).toEqual([]);
  });
});
