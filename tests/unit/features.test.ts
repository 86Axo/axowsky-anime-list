import { describe, expect, it } from 'vitest';
import { sanitizeAnnotation } from '../../src/lib/annotations';
import { communityScore, type CommunityFile } from '../../src/lib/community';
import { annotate, bestByGenre, canRankGenres, communityOf, computeStats, favoriteCharacters, gapStats, hotTakes, scoreGap, type ListItem } from '../../src/lib/model';
import { editDistance, parseState, searchList, stateToQuery, DEFAULT_STATE } from '../../src/lib/query';
import { genresMore, renderCharacters, renderDetails, renderGenreBest, renderGenreRest, renderHotTakes, renderItems, renderStats, renderTierList } from '../../src/lib/render';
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
  // Every episode would make a title Completed, so other statuses default to part-watched.
  watched: extra.status === 'Plan to Watch' ? 0 : extra.status && extra.status !== 'Completed' ? 4 : 12,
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
const file: CommunityFile = { updated: '2026-12-07', source: 'anilist', scores: { '1': 82, '2': 55 }, checked: { '1': true, '2': true, '3': true } };

describe('community score', () => {
  it('prefers the MAL score (×10), falls back to AniList, else none', () => {
    expect(communityScore(1, 8.46, file)).toEqual({ score: 85, source: 'mal' });
    expect(communityScore(1, null, file)).toEqual({ score: 82, source: 'anilist' });
    expect(communityScore(3, null, file)).toBeNull();
    expect(communityScore(null, null, file)).toBeNull();
    expect(communityScore(2, null, null)).toBeNull();
  });

  it('measures my gap for every title that shows a score', () => {
    const [a, b, c, d] = annotate(
      [
        item('A', { score: 9, community: { score: 70, source: 'anilist' } }),
        item('B', { score: 9, status: 'Plan to Watch', community: { score: 70, source: 'anilist' } }),
        item('C', { score: null, community: { score: 70, source: 'anilist' } }),
        item('E', { score: 9, community: { score: 70, source: 'anilist' } }),
      ],
      { 'oa:e': sanitizeAnnotation({ noScore: true, refinedScore: 95 }) },
    );
    expect(scoreGap(a!)).toBe(20);
    // Plan to Watch and "no score" show no score, so no gap either.
    expect(scoreGap(b!)).toBeNull();
    expect(scoreGap(c!)).toBeNull();
    expect(scoreGap(d!)).toBeNull();
    // Items built before the community field existed fall back to their MAL score.
    expect(communityOf(item('D', { malScore: 7.1 }))).toEqual({ score: 71, source: 'mal' });
  });
});

describe('hot takes', () => {
  const view = annotate(
    [
      item('Loved', { score: 9, community: { score: 60, source: 'anilist' } }),
      item('Liked', { score: 8, community: { score: 70, source: 'anilist' } }),
      item('Close', { score: 7, community: { score: 68, source: 'anilist' } }),
      item('Hated', { score: 3, community: { score: 75, source: 'anilist' } }),
      item('Meh', { score: 6, community: { score: 70, source: 'anilist' } }),
    ],
    {},
  );

  it('splits the biggest disagreements into higher and lower, ignoring small gaps', () => {
    const t = hotTakes(view);
    expect(t.higher.map((i) => i.title)).toEqual(['Loved', 'Liked']);
    expect(t.lower.map((i) => i.title)).toEqual(['Hated', 'Meh']);
  });

  it('leaves out Plan to Watch titles, even scored ones', () => {
    const planned = annotate([item('Planned', { score: 10, status: 'Plan to Watch', community: { score: 50, source: 'anilist' } })], {});
    expect(hotTakes([...view, ...planned]).higher.map((i) => i.title)).toEqual(['Loved', 'Liked']);
  });

  it('renders both columns with the gap', () => {
    const html = renderHotTakes(hotTakes(view), gapStats(view));
    expect(html).toContain('I rate higher');
    expect(html).toContain('I rate lower');
    expect(html).toContain('<span class="gap gap--up"');
    expect(html).toContain('>+30</span>');
    expect(html).toContain('>−45</span>');
    expect(html).toContain('<span class="vh">AniList score </span>60');
    expect(html).toContain('data-open="oa:loved"');
    // Where both scores stand on the scale from 0 to 100.
    expect(html).toContain('--me:90;--them:60');
    expect(html).toContain('--me:30;--them:75');
  });

  it('sums up all the gaps: how many each way, the mean, and steps of five points', () => {
    const same = annotate([item('Same', { score: 7, community: { score: 70, source: 'anilist' } }), item('Unknown', { score: 9 })], {});
    const stats = gapStats([...view, ...same]);
    // Gaps: +30, +10, +2, -45, -10 and 0; a title without a community score does not count.
    expect(stats).toMatchObject({ rated: 6, higher: 3, same: 1, lower: 2 });
    expect(stats.mean).toBeCloseTo(-13 / 6);
    expect(stats.steps[0]).toEqual({ at: -45, count: 1 });
    expect(stats.steps.at(-1)).toEqual({ at: 30, count: 1 });
    expect(stats.steps).toHaveLength(16); // no step is left out, also when it is empty
    expect(stats.steps.find((s) => s.at === 0)?.count).toBe(2); // 0 and +2
    expect(stats.steps.reduce((n, s) => n + s.count, 0)).toBe(6);
    const html = renderHotTakes(hotTakes(view), stats);
    expect(html).toContain('<strong class="tilt__num tilt__num--down">2.2</strong> <span>points below AniList on average</span>');
    expect(html).toContain('Of 6 titles I score <strong>2</strong> lower, <strong>3</strong> higher and <strong>1</strong> the same.');
    expect(html).toContain('title="1 title: 43 to 47 points below"');
    expect(html).toContain('data-gap-link="asc">All 2<');
  });

  it('shows no chart while no title has both scores', () => {
    const none = annotate([item('Alone')], {});
    expect(gapStats(none)).toMatchObject({ rated: 0, mean: 0, steps: [] });
    expect(renderHotTakes(hotTakes(none), gapStats(none))).not.toContain('tilt');
  });

  it('sorts the list by my distance from the community, titles without one last', () => {
    const more = annotate([item('Unknown', { score: 9 }), item('Planned', { score: 10, status: 'Plan to Watch', community: { score: 50, source: 'anilist' } })], {});
    const names = (dir: 'asc' | 'desc') => searchList([...view, ...more], { ...DEFAULT_STATE, sort: 'gap', dir }).items.map((i) => i.title);
    expect(names('desc')).toEqual(['Loved', 'Liked', 'Close', 'Meh', 'Hated', 'Planned', 'Unknown']);
    expect(names('asc')).toEqual(['Hated', 'Meh', 'Close', 'Liked', 'Loved', 'Planned', 'Unknown']);
    expect(parseState(new URLSearchParams('sort=gap'))).toMatchObject({ sort: 'gap', dir: 'desc' });
    expect(stateToQuery({ ...DEFAULT_STATE, sort: 'gap', dir: 'asc' })).toBe('?sort=gap&dir=asc');
  });
});

describe('best by genre', () => {
  it('lists my top titles in the most common genres, best first', () => {
    const view = annotate(
      [
        item('A1', { score: 9, genres: ['Action'] }),
        item('A2', { score: 7, genres: ['Action', 'Drama'] }),
        item('A3', { score: 8, genres: ['Action'] }),
        item('A4', { score: 6, genres: ['Action'] }),
        item('D1', { score: 10, genres: ['Drama'] }),
        item('P', { score: 10, status: 'Plan to Watch', genres: ['Action'] }),
      ],
      {},
    );
    const { cards: groups, ...rest } = bestByGenre(view);
    expect(groups.map((g) => g.genre)).toEqual(['Action', 'Drama']);
    expect(groups[0]!.items.map((i) => i.title)).toEqual(['A1', 'A3', 'A4']);
    // A2 is in both genres. It shows once: Drama had its turn first, while Action still had a better one.
    expect(groups[1]!.items.map((i) => i.title)).toEqual(['D1', 'A2']);
    // The count is what the linked list will show: Plan to Watch titles included.
    expect(groups.map((g) => g.count)).toEqual([5, 2]);
    const html = renderGenreBest({ cards: groups, ...rest });
    // The genre name links to the list filtered by that genre.
    expect(html).toContain('<a class="gbest__open" href="?genre=Action#list" data-genre-link="Action">Action<span class="vh">: show all 5 in the list</span></a>');
    expect(html).toContain('<span class="gbest__count" aria-hidden="true">5 titles');
    expect(html).not.toContain('>P<');
    // My mean score, from the four Action titles I rated (90, 80, 70, 60), and how they spread.
    expect(groups[0]).toMatchObject({ mean: 75, rated: 4 });
    expect(html).toContain('Mean<span class="gbest__word"> score</span> <strong>75.0</strong>');
    expect(html).toContain('aria-label="Scores of 4 titles by tier: S: 1 · A: 1 · B: 1 · C: 1"');
  });

  it('puts the tiers of the scores into bands: S+ alone, then a letter each, the low ones together', () => {
    const view = annotate([9.8, 9, 8.7, 8, 7, 5, 4, 2, 1].map((score, n) => item(`T${n}`, { score, genres: ['Action'] })), {});
    const [action] = bestByGenre(view).cards;
    expect(action!.spread.map((b) => `${b.name} ${b.count}`)).toEqual(['S+ 1', 'S 1', 'A 2', 'B 1', 'D 1', 'E or lower 3']);
    expect(action!.spread.reduce((n, b) => n + b.count, 0)).toBe(action!.rated);
  });

  it('can go by my mean score instead, leaving out genres with few rated titles', () => {
    const many = (genre: string, score: number, n: number) => Array.from({ length: n }, (_, i) => item(`${genre}${i}`, { score, genres: [genre] }));
    const view = annotate([...many('Common', 6, 12), ...many('Loved', 9, 10), ...many('Tiny', 10, 9)], {});
    expect(bestByGenre(view).cards.map((g) => g.genre)).toEqual(['Common', 'Loved', 'Tiny']);
    expect(bestByGenre(view, 'rated').cards.map((g) => g.genre)).toEqual(['Loved', 'Common']);
    expect(canRankGenres(view)).toBe(true);
    expect(canRankGenres(view.filter((i) => i.genres[0] === 'Tiny'))).toBe(false);
  });

  describe('with more genres than fit', () => {
    // G0 has the most titles, G10 the fewest that still count; Few has fewer than ten.
    const many = (genre: string, n: number, score: number, theirs: number | null) =>
      Array.from({ length: n }, (_, i) => item(`${genre}-${i}`, { score, genres: [genre], community: theirs === null ? null : { score: theirs, source: 'anilist' } }));
    const list = (theirs: number | null) => annotate([...Array.from({ length: 11 }, (_, g) => many(`G${g}`, 21 - g, g === 3 ? 9 : 6, theirs)).flat(), ...many('Few', 9, 10, theirs)], {});

    it('shows seven and the comparison, or eight without community scores; the rest on request', () => {
      const view = bestByGenre(list(70));
      expect(view.shown).toBe(7);
      expect(view.cards.map((g) => g.genre)).toEqual(Array.from({ length: 11 }, (_, g) => `G${g}`));
      expect(genresMore(view, false)).toBe('Show 4 more genres');
      expect(genresMore(view, true)).toBe('Show fewer');
      const [some, all] = [renderGenreBest(view), renderGenreBest(view, true)];
      const cards = (html: string) => html.match(/class="gbest"/g)?.length;
      expect([cards(some), cards(all)]).toEqual([7, 11]);
      // The comparison comes last and takes what the last row of four has left.
      expect(some.indexOf('class="gcmp" style="--of4:1;--of3:2')).toBeGreaterThan(some.lastIndexOf('class="gbest"'));
      expect(all).toContain('class="gcmp" style="--of4:1;--of3:1');
      expect(all).toBe(renderGenreBest(view).replace(/<li class="gcmp".*$/, '') + renderGenreRest(view));

      const plain = bestByGenre(list(null));
      expect(plain).toMatchObject({ shown: 8, gaps: [] });
      expect(renderGenreBest(plain)).not.toContain('gcmp');
      expect(renderGenreBest(plain)).not.toContain('gbest__them');
    });

    it('puts my mean next to theirs, the kindest genre first', () => {
      const view = bestByGenre(list(70));
      expect(view.cards[0]).toMatchObject({ mean: 60, them: 70, gap: -10 });
      expect(view.gaps.map((g) => [g.genre, g.gap]).slice(0, 3)).toEqual([['G3', 20], ['G0', -10], ['G1', -10]]);
      const html = renderGenreBest(view);
      expect(html).toContain('<span class="gbest__them">AniList <strong>70.0</strong></span>');
      // From the common line, a third of the way from -10 to +20.
      expect(html).toContain('--zero:33.3%');
      expect(html).toContain('<i class="gcmp__bar gcmp__bar--up" style="inset-inline-start:33.3%;inline-size:66.7%"></i></span><span class="gcmp__gap">+20.0</span>');
      expect(html).toContain('<i class="gcmp__bar gcmp__bar--down" style="inset-inline-start:0%;inline-size:33.3%"></i></span><span class="gcmp__gap">−10.0</span>');
      expect(html).toContain('<a class="gcmp__row" href="?genre=G3#list" data-genre-link="G3" title="18 rated: my mean 90.0, AniList 70.0">');
    });

    it('lets the genres on the page pick before the others, so that they do not change', () => {
      // One title in the first and the last genre: the first one keeps it.
      const both = annotate([item('Both', { score: 10, genres: ['G0', 'G10'] })], {});
      const { cards } = bestByGenre([...both, ...list(70)]);
      expect(cards[0]!.items[0]!.title).toBe('Both');
      expect(cards[10]!.items.map((i) => i.title)).not.toContain('Both');
    });
  });
});

describe('favorite characters', () => {
  it('shows each character once, with every title they were picked for, best first', () => {
    const view = annotate([item('S1', { score: 7 }), item('S2', { score: 9 }), item('Other', { score: 8 }), item('NoPic', { score: 10 })], {
      'oa:s1': note({ favoriteCharacter: 'Lena', favoriteCharacterImage: 'https://s4.anilist.co/a.png' }),
      'oa:s2': note({ favoriteCharacter: 'lena ', favoriteCharacterImage: 'https://s4.anilist.co/b.png' }),
      'oa:other': note({ favoriteCharacter: 'Shin', favoriteCharacterImage: 'https://s4.anilist.co/c.png' }),
      'oa:nopic': note({ favoriteCharacter: 'Nobody' }),
    });
    const chars = favoriteCharacters(view);
    expect(chars.map((c) => c.name)).toEqual(['Lena', 'Shin']);
    expect(chars[0]!.items.map((i) => i.title)).toEqual(['S2', 'S1']);
    expect(chars[0]!.image).toBe('https://s4.anilist.co/b.png');
    const html = renderCharacters(chars);
    expect(html).toContain('data-open="oa:s2">Lena</button>');
    // Picked for two titles: "+1" on the portrait opens a list of both, each with its own panel.
    expect(html).toContain('<summary title="Show every title"><span class="also__more"><span aria-hidden="true">+1</span><span class="vh">and 1 more title</span></span></summary>');
    expect(html).toContain('<li><button type="button" data-open="oa:s1">S1</button></li>');
    // One title: nothing to unfold, the name in full shows on hover (hidden from screen readers).
    expect(html.match(/<details/g)).toHaveLength(1);
    expect(html).toContain('<span class="char__full" aria-hidden="true">Other</span>');
  });

  it('rings the portrait in the cover color of the best-rated title, only when it is a real color', () => {
    const view = annotate([item('A', { score: 9, coverColor: '#e4a15d' }), item('B', { score: 8, coverColor: 'red;}' })], {
      'oa:a': note({ favoriteCharacter: 'Ann', favoriteCharacterImage: 'https://s4.anilist.co/a.png' }),
      'oa:b': note({ favoriteCharacter: 'Bo', favoriteCharacterImage: 'https://s4.anilist.co/b.png' }),
    });
    const html = renderCharacters(favoriteCharacters(view));
    expect(html).toContain('<li class="char" style="--cover-tint:#e4a15d">');
    expect(html).toContain('<li class="char"><img');
  });
});

describe('look', () => {
  it('shows the status as a pill tinted by status', () => {
    const html = renderItems(annotate([item('W', { status: 'Watching' }), item('P', { status: 'Plan to Watch' })], {}));
    expect(html).toContain('<span class="item__status st st--watching" title="Watching">');
    expect(html).toContain('<span class="item__status st st--plan-to-watch" title="Plan to Watch">');
    // The name is its own element, so a phone can shrink the pill to its dot and keep the name for screen readers.
    expect(html).toContain('<span class="st__label">Watching</span>');
  });

  it('counts every title of the top genre in the header, Plan to Watch included, like its card', () => {
    const view = annotate(
      [
        item('A', { genres: ['Action'] }),
        item('B', { genres: ['Action'] }),
        item('C', { genres: ['Drama'] }),
        item('P1', { status: 'Plan to Watch', genres: ['Action'] }),
        item('P2', { status: 'Plan to Watch', genres: ['Drama'] }),
        item('P3', { status: 'Plan to Watch', genres: ['Drama'] }),
      ],
      {},
    );
    // Action leads among titles I have started (2 vs 1), and counts 3 with the planned one.
    expect(computeStats(view).topGenre).toEqual({ name: 'Action', count: 3, started: 2 });
    // The header names both numbers, so it agrees with the genre chart (started titles only).
    expect(renderStats(computeStats(view)).replace(/<[^>]+>/g, '')).toContain('3 titles (1 planned)');
  });

  it('leads from every number to what is behind it, with a bar for its share', () => {
    const view = annotate(
      [
        item('Done', { genres: ['Slice of Life'], score: 7 }),
        item('On the go', { status: 'Watching', watched: 4, total: 12, score: null }),
        item('Not begun', { status: 'Watching', watched: 0, total: 12, score: null }),
        item('Later', { status: 'Plan to Watch', watched: 0, score: null }),
      ],
      {},
    );
    const stats = computeStats(view);
    expect(stats.statuses).toMatchObject({ Watching: 2, Completed: 1, 'Plan to Watch': 1, Dropped: 0 });
    // The same number as in the heading of "Currently watching": titles past their first episode.
    expect(stats.left).toBe(8);
    const html = renderStats(stats);
    const links = [...html.matchAll(/href="([^"]+)"( data-list-link)?/g)].map((m) => [m[1], Boolean(m[2])]);
    expect(links).toEqual([
      ['?#list', true],
      ['?status=completed#list', true],
      ['#watching', false],
      ['#time', false],
      ['#tier-scale', false],
      ['?genre=Slice%20of%20Life#list', true],
    ]);
    expect(html).toContain('25% of my list');
    expect(html).toContain('8 to go');
    // The whole list by status: only those that have titles, one after another up to the end.
    expect(html).toContain('var(--st-watching) 0.0% calc(50.0% - 2px)');
    expect(html).toContain('var(--st-plan-to-watch) 75.0% calc(100.0% - 2px)');
    expect(html).not.toContain('--st-dropped');
    expect(html).toContain('stat__value--long');
  });

  it('has no bars and no notes for an empty list', () => {
    const html = renderStats(computeStats([]));
    expect(html).not.toContain('NaN');
    expect(html.match(/<div class="stat"/g)).toHaveLength(6);
  });
});

describe('tier list view', () => {
  it('groups titles by tier in scale order, unrated last, best score first in each row', () => {
    const view = annotate([item('Low', { score: 3 }), item('Top', { score: 10 }), item('Mid', { score: 7 }), item('Mid2', { score: 7 }), item('None', { score: null })], {
      'oa:mid2': note({ refinedScore: 73, highlight: true }),
    });
    const html = renderTierList(view);
    const order = [...html.matchAll(/<section class="tl__row" (?:data-tier="(\w+)"|data-none)/g)].map((m) => m[1] ?? 'none');
    expect(order).toEqual(['sp', 'b', 'f', 'none']);
    expect(html.indexOf('data-open="oa:mid2"')).toBeLessThan(html.indexOf('data-open="oa:mid"'));
    expect(html).toContain('aria-label="B Good, 2 titles"');
    expect(html).toContain('<span class="vh">Mid2, 73, honorable mention</span>');
    expect(html).toContain('class="tl-item tl-item--top tl-item--perfect"');
  });

  it('is a view of its own in the URL', () => {
    expect(parseState(new URLSearchParams('view=tiers')).view).toBe('tiers');
    expect(parseState(new URLSearchParams('view=nope')).view).toBe('list');
    expect(stateToQuery({ ...DEFAULT_STATE, view: 'tiers' })).toBe('?view=tiers');
    // Old links sorted by "mal"; they now sort by the community score.
    expect(parseState(new URLSearchParams('sort=mal')).sort).toBe('community');
  });
});

describe('details panel', () => {
  it('shows the whole title: score, community, facts, character, tags, review, MAL link', () => {
    const [x] = annotate(
      [item('X', { malId: 5, titleEn: 'Ex', studio: 'Studio', genres: ['Drama'], community: { score: 70, source: 'anilist' } })],
      { 'oa:x': note({ refinedScore: 100, review: 'Line one.\nLine two.', tags: ['cry'], favoriteCharacter: 'Lena', favoriteCharacterImage: 'https://s4.anilist.co/a.png', highlight: true }) },
    );
    const html = renderDetails(x!);
    expect(html).toContain('<div class="details details--top details--perfect details--highlight" data-tier="sp">');
    // Both namings are in the page; CSS shows romaji, or English once the reader picks it.
    expect(html).toContain('<h2 class="details__title" id="details-title"><span class="t-ro">X</span><span class="t-en">Ex</span></h2>');
    expect(html).toContain('<p class="details__alt"><span class="t-ro">Ex</span><span class="t-en">X</span></p>');
    expect(html).toContain('tier--perfect');
    expect(html).toContain('<span class="mention">Honorable mention</span>');
    expect(html).toContain('<span>AniList community</span><strong>70</strong>');
    expect(html).toContain('>+30</span>');
    expect(html).toContain('<dt>Genres</dt><dd>Drama</dd>');
    expect(html).toContain('<dt>Length</dt><dd>24 min per episode</dd>');
    expect(html).toContain('details__fav-name">Lena</span>');
    expect(html).toContain('<li>cry</li>');
    expect(html).toContain('<p>Line one.\nLine two.</p>');
    expect(html).toContain('href="https://myanimelist.net/anime/5"');
    expect(html).toContain('data-close aria-label="Close"');
  });

  it('shows a favorite quote, with who says it when known', () => {
    const [x] = annotate([item('X')], { 'oa:x': note({ quote: 'I want to live.', quoteBy: 'Kanade' }) });
    expect(renderDetails(x!)).toContain(
      '<figure class="details__quote"><blockquote><p>I want to live.</p></blockquote><figcaption>Kanade</figcaption></figure>',
    );
    const [y] = annotate([item('Y')], { 'oa:y': note({ quote: 'Just a scene.' }) });
    expect(renderDetails(y!)).toContain('<blockquote><p>Just a scene.</p></blockquote></figure>');
    const [z] = annotate([item('Z')], {});
    expect(renderDetails(z!)).not.toContain('details__quote');
  });

  it('escapes everything that comes from data', () => {
    const [x] = annotate([item('<b>x</b>')], { 'oa:<b>x</b>': note({ review: '<img src=x onerror=alert(1)>', quote: '<script>q</script>', quoteBy: '<i>who</i>' }) });
    const html = renderDetails(x!);
    expect(html).not.toContain('<b>x</b>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>q');
    expect(html).not.toContain('<i>who');
  });
});

describe('titles with no score', () => {
  it('shows no score for Plan to Watch or "no score", and keeps my own score for later', () => {
    const notes = {
      'oa:planned': sanitizeAnnotation({ refinedScore: 99, highlight: true }),
      'oa:hidden': sanitizeAnnotation({ refinedScore: 90, noScore: true }),
      // Planned on my list, but started in the admin panel: my score is back.
      'oa:started': sanitizeAnnotation({
        refinedScore: 97,
        progress: { status: 'Watching', watched: 1, baseStatus: 'Plan to Watch', baseWatched: 0 },
      }),
    };
    const [planned, hidden, started, plain] = annotate(
      [
        item('Planned', { score: 9, status: 'Plan to Watch', watched: 0 }),
        item('Hidden', { score: 8 }),
        item('Started', { score: 9, status: 'Plan to Watch', watched: 0 }),
        item('Plain', { score: 8 }),
      ],
      notes,
    );
    expect([planned!.final, planned!.tierId, planned!.highlight]).toEqual([null, null, true]);
    expect([hidden!.final, hidden!.tierId]).toEqual([null, null]);
    expect([started!.status, started!.final]).toEqual(['Watching', 97]);
    expect(plain!.final).toBe(80);
    // "No score" alone is worth keeping.
    expect(sanitizeAnnotation({ noScore: true }).noScore).toBe(true);
  });
});

describe('every episode watched', () => {
  it('shows the title as Completed, but not when the total is unknown or episodes are missing', () => {
    const [done, airing, unknown, planned, changed] = annotate(
      [
        item('Done', { status: 'Watching', watched: 24, total: 24 }),
        item('Airing', { status: 'Watching', watched: 11, total: 24 }),
        item('Unknown', { status: 'Watching', watched: 11, total: null }),
        item('Planned', { status: 'Plan to Watch', watched: 1, total: 1, score: 8 }),
        item('Changed', { status: 'Watching', watched: 3, total: 12 }),
      ],
      {
        // Set to all episodes in the admin panel.
        'oa:changed': sanitizeAnnotation({ progress: { status: 'Watching', watched: 12, baseStatus: 'Watching', baseWatched: 3 } }),
      },
    );
    expect(done!.status).toBe('Completed');
    expect(airing!.status).toBe('Watching');
    expect(unknown!.status).toBe('Watching');
    // A film watched in full is finished too, and so it shows its score.
    expect([planned!.status, planned!.final]).toEqual(['Completed', 80]);
    expect([changed!.status, changed!.watched]).toEqual(['Completed', 12]);
    expect(computeStats([done!, airing!]).completed).toBe(1);
  });
});

describe('search with typos', () => {
  const list = annotate(
    [
      item('Shingeki no Kyojin', { titleEn: 'Attack on Titan' }),
      item('Sousou no Frieren', { titleEn: "Frieren: Beyond Journey's End" }),
      item('Akatsuki no Yona', { titleEn: 'Yona of the Dawn' }),
    ],
    {},
  );
  const find = (q: string) => {
    const r = searchList(list, { ...DEFAULT_STATE, q });
    return { titles: r.items.map((i) => i.title), close: r.close };
  };

  it('finds a title despite a typo, and says the matches are close ones', () => {
    expect(find('atack on titan')).toEqual({ titles: ['Shingeki no Kyojin'], close: true });
    expect(find('shingeky')).toEqual({ titles: ['Shingeki no Kyojin'], close: true });
    expect(find('freiren')).toEqual({ titles: ['Sousou no Frieren'], close: true });
  });

  it('keeps exact matches exact, and short words need no typo', () => {
    expect(find('titan')).toEqual({ titles: ['Shingeki no Kyojin'], close: false });
    expect(find('yonx').titles).toEqual(['Akatsuki no Yona']);
    expect(find('xyz')).toEqual({ titles: [], close: true });
    expect(find('completely different words').titles).toEqual([]);
  });

  it('counts a swap of two letters as one typo', () => {
    expect(editDistance('titna', 'titan', 1)).toBe(1);
    expect(editDistance('atack', 'attack', 1)).toBe(1);
    expect(editDistance('naruto', 'bleach', 2)).toBe(3);
  });
});
