import { describe, expect, it } from 'vitest';
import { isEmptyAnnotation, sanitizeAnnotation } from '../../src/lib/annotations';
import { annotate, drawPool, honorableMentions, topOf, watchGroups, type ListItem } from '../../src/lib/model';
import { applyState, DEFAULT_STATE } from '../../src/lib/query';
import { airsText, renderHeroCovers, renderItem, renderMentions, renderTop, renderWatching, tierBadge, watchNote } from '../../src/lib/render';
import type { Annotation } from '../../src/lib/types';

const item = (title: string, extra: Partial<ListItem> = {}): ListItem => ({
  key: `oa:${title.toLowerCase()}`,
  altKey: null,
  title,
  titleEn: null,
  malId: null,
  image: null,
  status: 'Completed',
  score: 7,
  watched: 12,
  total: 12,
  type: 'TV',
  added: '2024-03-01T10:00:00',
  genres: [],
  year: 2020,
  malScore: null,
  studio: null,
  duration: 24,
  ...extra,
});

const note = (extra: Partial<Annotation>): Annotation => ({ ...sanitizeAnnotation({}), ...extra });

describe('highlight', () => {
  it('is a plain flag: only `true` switches it on', () => {
    expect(sanitizeAnnotation({ highlight: true }).highlight).toBe(true);
    for (const off of [false, 'yes', 1, null, undefined]) expect(sanitizeAnnotation({ highlight: off }).highlight).toBe(false);
    expect(isEmptyAnnotation(sanitizeAnnotation({ highlight: true }))).toBe(false);
    expect(isEmptyAnnotation(sanitizeAnnotation({ highlight: false }))).toBe(true);
  });

  const view = annotate([item('Mid', { score: 6 }), item('Low', { score: 4 }), item('Best', { score: 10 }), item('Plain', { score: 8 })], {
    'oa:mid': note({ highlight: true }),
    'oa:low': note({ highlight: true }),
  });
  const get = (title: string) => view.find((i) => i.title === title)!;

  it('can be filtered in the list', () => {
    const names = applyState(view, { ...DEFAULT_STATE, tier: 'highlighted' }).map((i) => i.title);
    expect(names).toEqual(['Mid', 'Low']);
  });

  it('hangs a gold bookmark on the cover and says so under the score, leaving the badge as it is', () => {
    const html = renderItem(get('Mid'));
    expect(html).toContain('<li class="item item--highlight"');
    expect(html).toContain('class="tier" data-tier="c"');
    expect(html).not.toContain('tier--highlight');
    // In the list the words are right there, so the bookmark is hidden from screen readers.
    expect(html).toContain('<span class="ribbon" title="Honorable mention" aria-hidden="true"></span></div>');
    expect(html).toContain('</span><span class="mention">Honorable mention</span></span>');
    const plain = renderItem(get('Plain'));
    expect(plain).not.toContain('highlight');
    expect(plain).not.toContain('Honorable mention');
  });

  it('hangs the bookmark in the Top 10 and on the watching cards too, with the words for screen readers', () => {
    const mark = '<span class="ribbon" title="Honorable mention"><span class="vh">Honorable mention</span></span></div>';
    const top = renderTop([get('Mid')]);
    expect(top).toContain('class="top-item top-item--highlight top-item--podium top-item--p1"');
    expect(top).toContain(mark);
    const watching = { ...get('Mid'), status: 'Watching' as const, watched: 3 };
    const card = renderWatching([watching], 1);
    expect(card).toContain('<li class="watch-card watch-card--highlight"');
    expect(card).toContain(mark);
  });
});

describe('the views of the Top 10', () => {
  const view = annotate(
    [
      item('Show', { score: 9 }),
      item('Show 2', { score: 10 }),
      item('Show Movie', { score: 7, type: 'Movie' }),
      item('Alone', { score: 8 }),
      item('Film', { score: 6, type: 'Movie' }),
      item('Not rated', { score: null, type: 'Movie' }),
    ],
    {},
  );
  const series = new Map([['oa:show', '1'], ['oa:show 2', '1'], ['oa:show movie', '1']]);
  const titles = (v: 'all' | 'series' | 'movies', n?: number) => topOf(view, v, series, n).top.map((i) => i.title);

  it('hold every rated title, the best of each series, or the movies', () => {
    expect(titles('all')).toEqual(['Show 2', 'Show', 'Alone', 'Show Movie', 'Film']);
    expect(titles('series')).toEqual(['Show 2', 'Alone', 'Film']);
    expect(titles('movies')).toEqual(['Show Movie', 'Film']);
    expect(titles('series', 2)).toEqual(['Show 2', 'Alone']);
  });

  it('say how many of its series a title is the best of', () => {
    const { top, among } = topOf(view, 'series', series);
    expect([...among]).toEqual([['oa:show 2', 3]]);
    expect(renderTop(top, among)).toContain('<span class="top-item__of">best of 3</span>');
    expect(renderTop(topOf(view, 'all', series).top)).not.toContain('best of');
  });

  it('take the smaller cover on a phone from place 4 on, and for a heavy PNG next to first place', () => {
    const covers = annotate(
      ['png', 'png', 'jpg', 'jpg'].map((ext, i) => item(`T${i}`, { score: 10 - i, image: `https://s4.anilist.co/cover/medium/${i}.${ext}` })),
      {},
    );
    const sizes = [...renderTop(covers).matchAll(/sizes="([^"]+)"/g)].map((m) => m[1]);
    expect(sizes).toEqual(['240px', '(max-width: 44.99rem) 75px, 200px', '200px', '(max-width: 44.99rem) 75px, 150px']);
  });
});

describe('the honorable mentions under the Top 10', () => {
  const names = Array.from({ length: 10 }, (_, i) => `T${i}`);
  const view = annotate(
    [...names.map((n) => item(n, { score: 9 })), item('Lower', { score: 5 }), item('Low', { score: 6 }), item('Open', { score: null, status: 'Watching', watched: 2 })],
    Object.fromEntries(['oa:t3', 'oa:lower', 'oa:low', 'oa:open'].map((k) => [k, note({ highlight: true })])),
  );

  it('are the ones that did not make it, the best first and those without a score last', () => {
    expect(honorableMentions(view).map((i) => i.title)).toEqual(['Low', 'Lower', 'Open']);
  });

  it('show their score, or their status when there is none; nothing at all without a mention', () => {
    const html = renderMentions(honorableMentions(view));
    expect(html).toContain('data-open="oa:low"');
    expect(html).toContain('<p class="hm__meta">Watching · TV · 2020</p>');
    expect(html).toMatch(/hm__meta"><span class="score-chip"[^>]*><span class="vh">My score <\/span>60<\/span>TV · 2020<\/p>/);
    expect(html).toContain('href="?tier=highlighted#list" data-list-link');
    expect(renderMentions([])).toBe('');
  });
});

describe('the watching cards', () => {
  const at = (title: string, extra: Partial<ListItem> = {}) => item(title, { status: 'Watching', score: null, watched: 4, ...extra });

  it('say which episode is next, how much is left, and give every episode a tick, my best one in gold', () => {
    const [show] = annotate([at('Show')], { 'oa:show': note({ bestEpisode: 3, bestEpisodeTitle: 'A "good" one' }) });
    const card = renderWatching([show!], 1);
    expect(card).toContain('<span>Next: episode 5</span>');
    expect(card).toContain('<strong>4 / 12</strong> · 8 to go · 3 h 12 min</p>');
    expect(card).toContain('<span class="ticks ticks--each" style="--n:12;--at:4;--best:3"');
    expect(card).toContain('aria-label="4 of 12 episodes watched, the best so far: episode 3" title="Best so far: episode 3, A &quot;good&quot; one"');
    expect(card).not.toContain('on the watching list');
    expect(renderWatching([show!], 9)).toContain('<span class="watch-card__more-num">9</span>');
  });

  it('draw a plain bar for a long show, and leave out what is left when nobody knows the length', () => {
    const [long, open] = annotate([at('Long', { total: 100 }), at('Open', { total: null })], {});
    expect(renderWatching([long!], 1)).toContain('<span class="progress__fill" style="inline-size:4%"></span>');
    expect(renderWatching([open!], 1)).not.toContain('to go');
  });

  it('come under a line with what is still to see in the shows of their tab', () => {
    const { going, fresh } = watchGroups(annotate([at('A'), at('B', { watched: 11 }), at('Only tried', { watched: 1 })], {}));
    expect(watchNote(going)).toBe('9 episodes · 4 h left');
    expect(watchNote(fresh)).toBe('11 episodes · 4 h left');
    expect(watchNote([])).toBe('In progress');
  });

  it('say when the next episode airs, as long as it is not out', () => {
    const now = new Date(2026, 11, 27, 12).getTime();
    const day = (n: number, hour = 18) => new Date(2026, 11, 27 + n, hour, 30).getTime() / 1000;
    const text = (episode: number, at: number) => airsText({ malId: 5, watched: 4 }, { 5: [[episode, at]] }, now);
    expect(text(5, day(5))).toBe('airs Fri 1 Jan');
    expect(text(5, day(1))).toBe('airs tomorrow');
    expect(text(5, day(0))).toBe('airs today at 18:30');
    // Out already, or it is a later episode that is still to come.
    expect(text(5, day(0, 9))).toBe('');
    expect(text(6, day(5))).toBe('');
    expect(airsText({ malId: null, watched: 4 }, { 5: [[5, day(5)]] }, now)).toBe('');
    const [show] = annotate([at('Show', { malId: 5 })], {});
    expect(renderWatching([show!], 1, 'left', { 5: [[5, day(5)]] }, now)).toContain('<span>Next: episode 5 · airs Fri 1 Jan</span>');
  });

  it('say what they are ordered by, and call a film a film', () => {
    const [show, film] = annotate([at('Show', { year: 2024, community: { score: 81, source: 'anilist' } }), at('Film', { type: 'Movie', total: 1, watched: 0 })], {});
    expect(renderWatching([show!], 1, 'community')).toContain('<span>Next: episode 5 · AniList 81</span>');
    expect(renderWatching([show!], 1, 'year')).toContain('<span>Next: episode 5 · 2024</span>');
    expect(renderWatching([film!], 1)).toContain('<span>Movie</span>');
  });
});

describe('the top tier look', () => {
  // OA 10 → 100 (perfect), a refined 97 (S+ but not perfect), a refined 89 (A+).
  const view = annotate([item('Best', { score: 10 }), item('Near', { score: 9 }), item('Great', { score: 9 })], {
    'oa:near': note({ refinedScore: 97 }),
    'oa:great': note({ refinedScore: 89 }),
  });
  const get = (title: string) => view.find((i) => i.title === title)!;

  it('gives S+ (95–100) its own finish, and only 100 the "Perfect" label; no glyphs in any badge', () => {
    expect(tierBadge(97)).toContain('class="tier tier--top" data-tier="sp"');
    expect(tierBadge(97)).toContain('<span class="tier__name">S+</span>');
    expect(tierBadge(97)).toContain('Masterpiece');
    expect(tierBadge(95)).toContain('data-tier="sp"');
    expect(tierBadge(99)).not.toContain('tier--perfect');
    const perfect = tierBadge(100);
    expect(perfect).toContain('class="tier tier--top tier--perfect" data-tier="sp"');
    expect(perfect).toContain('<span class="tier__name">S+</span>');
    expect(perfect).toContain('<span class="tier__label">Perfect</span>');
    expect(perfect).toContain('title="S+ · 100 · Perfect"');
    expect(perfect).not.toContain('<svg');
    expect(perfect).not.toContain('Masterpiece');
    // S (90–94) is a plain badge in its own violet.
    expect(tierBadge(94)).toContain('class="tier" data-tier="s"');
    expect(tierBadge(90)).toContain('<span class="tier__name">S</span>');
    expect(tierBadge(89)).toContain('class="tier" data-tier="ap"');
  });

  it('marks S+ and perfect cards (not plain S) in the list, and puts the first three on a podium', () => {
    const plainS = annotate([item('Solid', { score: 9 })], { 'oa:solid': note({ refinedScore: 92 }) })[0]!;
    expect(renderItem(plainS)).toContain('<li class="item"');
    expect(renderItem(get('Best'))).toContain('<li class="item item--top item--perfect"');
    expect(renderItem(get('Near'))).toContain('<li class="item item--top"');
    expect(renderItem(get('Great'))).toContain('<li class="item"');
    const top = renderTop([get('Best'), get('Near'), get('Great'), get('Great')]);
    expect(top).toContain('class="top-item top-item--top top-item--perfect top-item--podium top-item--p1"');
    expect(top).toContain('class="top-item top-item--top top-item--podium top-item--p2"');
    expect(top).toContain('class="top-item top-item--podium top-item--p3"');
    expect(top).toContain('<li class="top-item">');
    expect(top).toContain('<div class="top-item__step"><span class="top-item__rank" aria-hidden="true">1</span>');
    expect(top).toContain('<ol class="top__rest" start="4"><li class="top-item">');
    expect(renderTop([get('Best'), get('Near')])).not.toContain('top__rest');
  });

  it('says on the podium who and which episode I liked most, but not the only episode of a film', () => {
    const [show, film] = annotate([item('Show'), item('Film', { total: 1, watched: 1 })], {
      'oa:show': note({ favoriteCharacter: 'Lena', bestEpisode: 9, bestEpisodeTitle: 'Good "bye"' }),
      'oa:film': note({ favoriteCharacter: 'Maquia', bestEpisode: 1 }),
    });
    const top = renderTop([show!, film!, show!, show!]);
    expect(top).toContain('<span class="vh">Favorite character: </span><span class="fav__name">Lena</span>');
    expect(top).toContain('title="Best episode: Good &quot;bye&quot;"');
    expect(top.match(/class="fav fav--ep"/g)).toHaveLength(2);
    expect(top.slice(top.indexOf('top__rest'))).not.toContain('class="fav');
  });

  it('keeps the S+ badge when an S+ title also has an honorable mention', () => {
    const both = annotate([item('Best', { score: 10 })], { 'oa:best': note({ highlight: true }) })[0]!;
    const html = renderItem(both);
    expect(html).toContain('<li class="item item--top item--perfect item--highlight"');
    expect(html).toContain('class="tier tier--top tier--perfect"');
    expect(html).toContain('class="mention"');
  });
});

describe('header cover backdrop', () => {
  const withCovers = (n: number) =>
    annotate(
      Array.from({ length: n }, (_, i) => item(`T${i}`, { image: `https://cdn.myanimelist.net/images/anime/1/${i}.webp` })),
      {},
    );
  const sources = (html: string) => [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]!);

  it('puts up to ten covers on one track, twice, so the loop has no seam', () => {
    const html = renderHeroCovers(withCovers(12));
    expect(html.startsWith('<div class="hero__track">')).toBe(true);
    const src = sources(html);
    // 10 covers repeated to at least 12 per run, and the run appears twice.
    expect(src).toHaveLength(40);
    expect(new Set(src).size).toBe(10);
    expect(src.slice(0, 20)).toEqual(src.slice(20));
  });

  it('repeats a short Top 10 so a run is still wider than the screen', () => {
    const src = sources(renderHeroCovers(withCovers(3)));
    expect(src.length / 2).toBeGreaterThanOrEqual(12);
    expect(src.slice(0, src.length / 2)).toEqual(src.slice(src.length / 2));
  });

  it('is decoration only: no alt text, no links', () => {
    const html = renderHeroCovers(withCovers(4));
    expect(html).not.toContain('<a ');
    expect(html.match(/alt=""/g)).toHaveLength(html.match(/<img /g)!.length);
  });

  it('loads at once what the page opens with: the second run, which is on screen first', () => {
    const imgs = renderHeroCovers(withCovers(12)).match(/<img [^>]+>/g)!;
    const half = imgs.length / 2;
    expect(imgs.slice(0, half).every((i) => i.includes('loading="lazy"'))).toBe(true);
    expect(imgs.slice(half, half + 5).every((i) => i.includes('loading="eager"'))).toBe(true);
    expect(imgs.slice(half + 5).every((i) => i.includes('loading="lazy"'))).toBe(true);
    expect(imgs.filter((i) => i.includes('fetchpriority="high"'))).toHaveLength(3);
  });

  it('renders nothing when no title has a cover', () => {
    expect(renderHeroCovers(annotate([item('No cover')], {}))).toBe('');
  });
});

describe('pieces the S+ effects are drawn on', () => {
  it('gives S+ badges a glint layer and perfect covers a turning ring, nothing else', () => {
    expect(tierBadge(97)).toContain('<span class="tier__glint" aria-hidden="true"></span>');
    expect(tierBadge(80)).not.toContain('tier__glint');
  });
});

describe('the titles behind "Draw an anime"', () => {
  it('are the ones I rate A+ or better, with a cover', () => {
    const image = 'https://cdn.myanimelist.net/images/anime/1/1.webp';
    const items = annotate(
      [item('Perfect', { image, score: 10 }), item('Good', { image, score: 9 }), item('Fine', { image, score: 8 }), item('No cover', { score: 10 }), item('Not scored', { image, score: null })],
      {},
    );
    expect(drawPool(items).map((i) => i.title)).toEqual(['Perfect', 'Good']);
  });
});
