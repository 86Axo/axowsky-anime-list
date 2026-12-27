import { describe, expect, it } from 'vitest';
import { newSessionPayload, readCookie, renewedPayload, signSession, verifySession } from '../../server/auth';
import { lookupCharacterImage, pickCharacter, type CharacterInfo } from '../../src/lib/characters';
import {
  annotationsFingerprint,
  applyProgress,
  isEmptyAnnotation,
  isValidKey,
  LIMITS,
  sanitizeAnnotation,
  sanitizeAnnotationMap,
  sanitizeProgress,
} from '../../src/lib/annotations';
import { annotate, computeStats, tierCounts, topRated, watchGroups, type ListItem } from '../../src/lib/model';
import { applyState, DEFAULT_STATE, parseState, stateToQuery } from '../../src/lib/query';
import { cover, esc, largeCover, renderDetails, renderItem, tierBadge } from '../../src/lib/render';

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
  malScore: 7.5,
  studio: null,
  duration: 24,
  ...extra,
});

describe('sanitizeAnnotation', () => {
  it('keeps valid fields and trims text', () => {
    expect(sanitizeAnnotation({ refinedScore: 92, noScore: true, review: '  great  ', tags: [' a ', 'b', 'a', ''], favoriteCharacter: ' Yona ' })).toEqual({
      refinedScore: 92,
      noScore: true,
      review: 'great',
      tags: ['a', 'b'],
      favoriteCharacter: 'Yona',
      favoriteCharacterImage: null,
      favoriteCharacterScore: null,
      bestEpisode: null,
      bestEpisodeTitle: null,
      bestEpisodeScore: null,
      topOrder: null,
      highlight: false,
      quote: null,
      quoteBy: null, progress: null,
      aliases: [],
    });
  });

  it('drops out-of-range scores and wrong types', () => {
    expect(sanitizeAnnotation({ refinedScore: 0 }).refinedScore).toBeNull();
    expect(sanitizeAnnotation({ refinedScore: 101 }).refinedScore).toBeNull();
    expect(sanitizeAnnotation({ refinedScore: '90' }).refinedScore).toBeNull();
    expect(sanitizeAnnotation({ tags: 'nope', noScore: false, review: 5 })).toMatchObject({ tags: [], review: null });
    expect(isEmptyAnnotation(sanitizeAnnotation(null))).toBe(true);
  });

  it('limits lengths', () => {
    const a = sanitizeAnnotation({ review: 'x'.repeat(5000), tags: Array.from({ length: 40 }, (_, i) => `tag${i}`) });
    expect(a.review).toHaveLength(2000);
    expect(a.tags).toHaveLength(12);
  });
});

describe('annotation keys and maps', () => {
  it('accepts mal:, oa: and title: keys only', () => {
    expect(isValidKey('mal:123')).toBe(true);
    expect(isValidKey('oa:86-eighty-six')).toBe(true);
    expect(isValidKey('title:some-title')).toBe(true);
    expect(isValidKey('mal:abc')).toBe(false);
    expect(isValidKey('oa:has space')).toBe(false);
    expect(isValidKey('../etc')).toBe(false);
  });

  it('drops invalid keys and empty annotations from a map', () => {
    const map = sanitizeAnnotationMap({ 'mal:1': { refinedScore: 80 }, 'mal:2': {}, bad: { refinedScore: 80 } });
    expect(Object.keys(map)).toEqual(['mal:1']);
  });

  it('fingerprints content, not key order or timestamps', () => {
    const a = sanitizeAnnotationMap({ 'mal:1': { refinedScore: 80, updatedAt: 'x' }, 'mal:2': { tags: ['t'] } });
    const b = sanitizeAnnotationMap({ 'mal:2': { tags: ['t'] }, 'mal:1': { refinedScore: 80, updatedAt: 'y' } });
    expect(annotationsFingerprint(a)).toBe(annotationsFingerprint(b));
    expect(annotationsFingerprint(a)).not.toBe(annotationsFingerprint(sanitizeAnnotationMap({ 'mal:1': { refinedScore: 81 } })));
  });
});

describe('sessions', () => {
  const secret = 'unit-test-secret';

  it('round-trips a signed session', async () => {
    const token = await signSession(newSessionPayload(42, 'someone'), secret);
    expect(await verifySession(token, secret)).toMatchObject({ sub: '42', login: 'someone' });
  });

  it('rejects a tampered payload, a wrong secret, garbage and expiry', async () => {
    const token = await signSession(newSessionPayload(42, 'someone'), secret);
    const [body, sig] = token.split('.');
    const forgedBody = btoa(JSON.stringify({ sub: '1', login: 'admin', exp: 9999999999 })).replace(/=+$/, '');
    expect(await verifySession(`${forgedBody}.${sig}`, secret)).toBeNull();
    expect(await verifySession(token, 'another-secret')).toBeNull();
    expect(await verifySession('garbage', secret)).toBeNull();
    expect(await verifySession(`${body}.${sig}.extra`, secret)).toBeNull();
    expect(await verifySession(token, secret, Date.now() + 8 * 24 * 3600 * 1000)).toBeNull();
  });

  it('prolongs a session in use, at most once a day and for at most 90 days', () => {
    const day = 24 * 3600;
    const start = Date.UTC(2026, 0, 1);
    const first = newSessionPayload(42, 'someone', start);
    const after = (days: number) => start + days * day * 1000;
    expect(renewedPayload(first, after(0.5))).toBeNull();
    const second = renewedPayload(first, after(6))!;
    expect(second).toEqual({ ...first, exp: first.exp + 6 * day });
    // Used every few days it goes on, but the sign-in itself lasts 90 days.
    const late = renewedPayload({ ...second, exp: start / 1000 + 86 * day }, after(85))!;
    expect(late.exp).toBe(start / 1000 + 90 * day);
    expect(renewedPayload(late, after(89))).toBeNull();
    // A session from before this was added: its sign-in is a week before its end.
    expect(renewedPayload({ sub: '42', login: 'someone', exp: first.exp }, after(6))).toEqual(second);
  });

  it('reads one cookie out of the header', () => {
    const req = new Request('https://x.test', { headers: { Cookie: 'a=1; __Host-axo_session=tok.en; b=2' } });
    expect(readCookie(req, '__Host-axo_session')).toBe('tok.en');
    expect(readCookie(req, 'missing')).toBeNull();
  });
});

describe('model', () => {
  const items = [
    item('A', { score: 10, added: '2024-01-16T19:48:52' }),
    item('B', { score: 10, added: '2025-05-01T10:00:00' }),
    item('C', { score: 9, status: 'Watching', watched: 3, total: 12 }),
    item('D', { score: 10, status: 'Plan to Watch', watched: 0, total: null }),
    item('E', { score: null, status: 'Watching', watched: 12, total: 12 }),
    item('F', { score: 4, key: 'mal:6', altKey: 'oa:f' }),
  ];

  it('applies refined scores by key and by the OA fallback key', () => {
    const view = annotate(items, { 'oa:a': { refinedScore: 96, noScore: false, review: null, tags: ['x'], favoriteCharacter: null, favoriteCharacterImage: null, favoriteCharacterScore: null, bestEpisode: null, bestEpisodeTitle: null, bestEpisodeScore: null, topOrder: null, highlight: false, quote: null, quoteBy: null, progress: null, aliases: [] }, 'oa:f': { refinedScore: 55, noScore: false, review: 'ok', tags: [], favoriteCharacter: null, favoriteCharacterImage: null, favoriteCharacterScore: null, bestEpisode: null, bestEpisodeTitle: null, bestEpisodeScore: null, topOrder: null, highlight: false, quote: null, quoteBy: null, progress: null, aliases: [] } });
    expect(view.find((i) => i.title === 'A')).toMatchObject({ final: 96, tierId: 'sp', tags: ['x'] });
    expect(view.find((i) => i.title === 'B')).toMatchObject({ final: 100, tierId: 'sp' });
    expect(view.find((i) => i.title === 'F')).toMatchObject({ final: 55, tierId: 'dp', review: 'ok' });
    expect(view.find((i) => i.title === 'E')).toMatchObject({ final: null, tierId: null });
  });

  it('ranks the top list by score, then by most recently added, and skips plan-to-watch', () => {
    const top = topRated(annotate(items, {}));
    expect(top.map((i) => i.title)).toEqual(['B', 'A', 'C', 'F']);
  });

  it('lets a manual order decide between titles with the same score, and never across scores', () => {
    const note = (topOrder: number | null) => ({
      refinedScore: null,
      noScore: false,
      review: null,
      tags: [],
      favoriteCharacter: null,
      favoriteCharacterImage: null,
      favoriteCharacterScore: null,
      bestEpisode: null,
      bestEpisodeTitle: null,
      bestEpisodeScore: null,
      topOrder,
      highlight: false,
      quote: null,
      quoteBy: null, progress: null,
      aliases: [],
    });
    // A and B both score 100; by date B comes first. Placing A first by hand flips them.
    expect(topRated(annotate(items, { 'oa:a': note(1), 'oa:b': note(2) })).map((i) => i.title)).toEqual(['A', 'B', 'C', 'F']);
    // A placed title comes before unplaced ones of the same score.
    expect(topRated(annotate(items, { 'oa:a': note(5) })).map((i) => i.title)).toEqual(['A', 'B', 'C', 'F']);
    // A low-scored title cannot be moved above a higher score.
    expect(topRated(annotate(items, { 'mal:6': note(1) })).map((i) => i.title)).toEqual(['B', 'A', 'C', 'F']);
  });

  it('keeps a Top 10 position on its own as a stored annotation, within limits', () => {
    expect(isEmptyAnnotation(sanitizeAnnotation({ topOrder: 3 }))).toBe(false);
    expect(sanitizeAnnotation({ topOrder: 3 }).topOrder).toBe(3);
    for (const bad of [0, -1, 1.5, 1000, '2', null]) expect(sanitizeAnnotation({ topOrder: bad }).topOrder).toBeNull();
  });

  it('computes stats without counting plan-to-watch scores', () => {
    const s = computeStats(annotate(items, {}));
    // E is "Watching" with every episode, so it counts as Completed.
    expect(s).toMatchObject({ total: 6, completed: 4, episodes: 12 + 12 + 3 + 0 + 12 + 12, rated: 4 });
    expect(s.meanScore).toBeCloseTo((100 + 100 + 90 + 40) / 4);
    expect(s.hours).toBe(Math.round((51 * 24) / 60));
  });

  it('lists only part-watched shows as in progress', () => {
    const { going, fresh, total } = watchGroups(annotate(items, {}));
    expect([...going, ...fresh].map((i) => i.title)).toEqual(['C']);
    // E has every episode watched: Completed, not Watching.
    expect(total).toBe(1);
  });

  it('keeps shows past their first episode apart from those I only started, and those I have not', () => {
    const at = (title: string, watched: number, total: number | null = 12) => item(title, { status: 'Watching', watched, total });
    const shows = [at('tried', 1), at('two', 2), at('three', 3), at('tried a short one', 1, 6), at('not yet', 0), at('nobody knows', 0, null)];
    const groups = watchGroups(annotate(shows, {}));
    const titles = (t: 'going' | 'fresh' | 'none') => groups[t].map((i) => i.title);
    expect(titles('going')).toEqual(['three', 'two']);
    expect(titles('fresh')).toEqual(['tried a short one', 'tried']);
    expect(titles('none')).toEqual(['not yet', 'nobody knows']);
    // Every title marked Watching is in one of them.
    expect(groups.going.length + groups.fresh.length + groups.none.length).toBe(groups.total);
  });

  it('orders the shows by the time still to watch, the community, the year or the title', () => {
    const at = (title: string, extra: Partial<ListItem>) => item(title, { status: 'Watching', watched: 2, total: 12, ...extra });
    const shows = annotate(
      [
        at('B long', { total: 24, year: 2026, community: { score: 70, source: 'anilist' } }),
        at('C film-length', { watched: 10, duration: 120, year: null, community: null }),
        at('A further', { watched: 14, total: 24, year: 2020, community: { score: 90, source: 'mal' } }),
        at('D', { year: 2024, community: { score: 80, source: 'anilist' } }),
      ],
      {},
    );
    const by = (order?: 'left' | 'community' | 'year' | 'title') => watchGroups(shows, order).going.map((i) => i.title[0]).join('');
    // 10 episodes each for A and D, and 240 minutes for C: the one with more behind it leads.
    expect(by()).toBe('ACDB');
    expect(by('community')).toBe('ADBC');
    expect(by('year')).toBe('BDAC');
    expect(by('title')).toBe('ABCD');
  });

  it('counts a show as nearly done with three episodes to go or fewer, the closest to its end first', () => {
    const at = (title: string, watched: number, total: number | null) => item(title, { status: 'Watching', watched, total });
    const shows = [at('three left', 9, 12), at('four left', 8, 12), at('one left', 11, 12), at('nobody knows', 20, null), at('one seen', 1, 3)];
    expect(watchGroups(annotate(shows, {})).nearly.map((i) => i.title)).toEqual(['one left', 'three left']);
  });

  it('counts tiers in order, including empty ones', () => {
    const counts = tierCounts(annotate(items, {}));
    expect(counts.map((c) => c.name)).toEqual(['S+', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'E+', 'E', 'F+', 'F', 'F−', 'Z', 'Z−']);
    expect(counts.map((c) => c.count)).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]);
  });
});

describe('list state', () => {
  const view = annotate(
    [
      item('Alpha', { score: 9, genres: ['Action'], malScore: 8.1, added: '2024-01-01T00:00:00' }),
      item('Beta', { score: null, status: 'Watching', type: 'Movie', malScore: null, added: null }),
      item('Gamma', { score: 5, status: 'Dropped', genres: ['Drama'], titleEn: 'The Third', malScore: 6.2, added: '2025-01-01T00:00:00' }),
    ],
    {},
  );

  it('round-trips through the query string and omits defaults', () => {
    expect(stateToQuery(DEFAULT_STATE)).toBe('');
    const q = stateToQuery({ ...DEFAULT_STATE, status: 'on-hold', q: 'yona', sort: 'title', dir: 'desc', view: 'grid' });
    expect(q).toBe('?status=on-hold&q=yona&sort=title&dir=desc&view=grid');
    expect(parseState(new URLSearchParams(q))).toMatchObject({ status: 'on-hold', q: 'yona', sort: 'title', dir: 'desc', view: 'grid' });
  });

  it('ignores unknown values in the query string', () => {
    expect(parseState(new URLSearchParams('status=nope&sort=bogus&dir=sideways&view=cube'))).toEqual(DEFAULT_STATE);
    expect(parseState(new URLSearchParams('sort=title'))).toMatchObject({ sort: 'title', dir: 'asc' });
  });

  it('filters by status, genre, type, tier and search text', () => {
    const names = (s: Partial<typeof DEFAULT_STATE>) => applyState(view, { ...DEFAULT_STATE, ...s }).map((i) => i.title);
    expect(names({ status: 'dropped' })).toEqual(['Gamma']);
    expect(names({ genre: 'Action' })).toEqual(['Alpha']);
    expect(names({ type: 'Movie' })).toEqual(['Beta']);
    expect(names({ tier: 's' })).toEqual(['Alpha']);
    expect(names({ tier: 'none' })).toEqual(['Beta']);
    expect(names({ q: 'third' })).toEqual(['Gamma']);
    expect(names({ q: 'ALPHA' })).toEqual(['Alpha']);
    expect(names({ q: 'nothing' })).toEqual([]);
  });

  it('searches past dashes and other punctuation, in the title and in the search', () => {
    const items = annotate(
      [
        { ...view[0]!, key: 'oa:86', altKey: null, title: '86: Eighty Six', titleEn: '86 EIGHTY-SIX' },
        { ...view[0]!, key: 'oa:rz', altKey: null, title: 'Re:Zero kara Hajimeru Isekai Seikatsu', titleEn: null },
      ],
      {},
    );
    const names = (q: string) => applyState(items, { ...DEFAULT_STATE, q }).map((i) => i.title);
    expect(names('Eighty-Six')).toEqual(['86: Eighty Six']);
    expect(names('eighty six')).toEqual(['86: Eighty Six']);
    expect(names('86:')).toEqual(['86: Eighty Six']);
    expect(names('re zero')).toEqual(['Re:Zero kara Hajimeru Isekai Seikatsu']);
    expect(names('rezero')).toEqual([]);
  });

  it('sorts, always keeping entries without a value last', () => {
    const names = (s: Partial<typeof DEFAULT_STATE>) => applyState(view, { ...DEFAULT_STATE, ...s }).map((i) => i.title);
    expect(names({ sort: 'score', dir: 'desc' })).toEqual(['Alpha', 'Gamma', 'Beta']);
    expect(names({ sort: 'score', dir: 'asc' })).toEqual(['Gamma', 'Alpha', 'Beta']);
    expect(names({ sort: 'title', dir: 'desc' })).toEqual(['Gamma', 'Beta', 'Alpha']);
    // Sorting by date added is gone; an old link with it gets the default order.
    expect(parseState(new URLSearchParams('sort=added'))).toEqual(DEFAULT_STATE);
    expect(names({ sort: 'community', dir: 'desc' })).toEqual(['Alpha', 'Gamma', 'Beta']);
  });
});

describe('render', () => {
  it('escapes data in HTML', () => {
    expect(esc(`<img src=x onerror="alert('x')">&`)).toBe('&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;');
    const html = renderItem(annotate([item('<b>Evil</b>')], { 'oa:<b>evil</b>': { refinedScore: null, noScore: false, review: '<script>x</script>', tags: ['<i>'], favoriteCharacter: null, favoriteCharacterImage: null, favoriteCharacterScore: null, bestEpisode: null, bestEpisodeTitle: null, bestEpisodeScore: null, topOrder: null, highlight: false, quote: null, quoteBy: null, progress: null, aliases: [] } })[0]!);
    expect(html).not.toContain('<b>Evil</b>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;b&gt;Evil&lt;/b&gt;');
  });

  it('renders the tier badge as tier, number and label', () => {
    const html = tierBadge(92);
    expect(html).toContain('data-tier="s"');
    expect(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).toBe('S 92 Exceptional');
    expect(tierBadge(null)).toContain('Not rated');
  });

  it('links matched titles to MAL and unmatched ones to a MAL search', () => {
    const [matched, unmatched] = annotate([item('X', { malId: 6547 }), item('Y & Z')], {});
    expect(renderDetails(matched!)).toContain('href="https://myanimelist.net/anime/6547" target="_blank" rel="noopener"');
    expect(renderDetails(unmatched!)).toContain('href="https://myanimelist.net/anime.php?q=Y%20%26%20Z&amp;cat=anime"');
  });

  it('derives the larger cover URL for MAL and AniList images', () => {
    expect(largeCover('https://cdn.myanimelist.net/images/anime/1/2.webp')).toBe('https://cdn.myanimelist.net/images/anime/1/2l.webp');
    expect(largeCover('https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx1-a.jpg')).toBe(
      'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1-a.jpg',
    );
  });
});

describe('cover images', () => {
  const [mal, anilist, none] = annotate(
    [
      item('Mal', { image: 'https://cdn.myanimelist.net/images/anime/1/2.webp' }),
      item('Ani', { image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx1-a.jpg' }),
      item('[Bracketed] title'),
    ],
    {},
  );

  it('keeps a fixed box, lazy loading and alt text', () => {
    const html = cover(mal!);
    expect(html).toContain('width="225" height="318"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt="Mal cover"');
    expect(html).not.toContain('srcset');
  });

  it('offers the small AniList variant for thumbnails and lets the browser choose by rendered size', () => {
    const html = cover(anilist!);
    expect(html).toContain('/cover/small/bx1-a.jpg 100w');
    expect(html).toContain('/cover/medium/bx1-a.jpg 230w');
    expect(html).toContain('sizes="auto"');
  });

  it('loads priority covers eagerly without a srcset that needs lazy loading', () => {
    const html = cover(anilist!, { eager: true, priority: true });
    expect(html).toContain('loading="eager"');
    expect(html).toContain('fetchpriority="high"');
    expect(html).not.toContain('sizes="auto"');
  });

  it('shows the first letter or digit of the title when there is no cover', () => {
    expect(cover(none!)).toContain('>B</span>');
  });
});

describe('favorite character picture', () => {
  const cast: CharacterInfo[] = [
    { names: ['Shinei Nouzen', 'シンエイ・ノウゼン', 'Shin', 'Undertaker'], image: 'https://s4.anilist.co/file/anilistcdn/character/medium/shin.png' },
    { names: ['Vladilena Milizé', 'ヴラディレーナ・ミリーゼ', 'Lena', 'Handler One'], image: 'https://s4.anilist.co/file/anilistcdn/character/medium/lena.png' },
    { names: ['Raiden Shuga'], image: null },
  ];

  it('finds a character by full name, ignoring accents, case and name order', () => {
    expect(pickCharacter('Vladilena Milize', cast)?.names[0]).toBe('Vladilena Milizé');
    expect(pickCharacter('milize vladilena', cast)?.names[0]).toBe('Vladilena Milizé');
    expect(pickCharacter('SHINEI NOUZEN', cast)?.names[0]).toBe('Shinei Nouzen');
  });

  it('accepts a first name, a nickname or a small typo', () => {
    expect(pickCharacter('Lena', cast)?.names[0]).toBe('Vladilena Milizé');
    expect(pickCharacter('Shinei', cast)?.names[0]).toBe('Shinei Nouzen');
    expect(pickCharacter('Undertaker', cast)?.names[0]).toBe('Shinei Nouzen');
    expect(pickCharacter('Raiden Shugo', cast)?.names[0]).toBe('Raiden Shuga');
  });

  it('returns nothing rather than a wrong character', () => {
    expect(pickCharacter('Naruto Uzumaki', cast)).toBeNull();
    expect(pickCharacter('', cast)).toBeNull();
    expect(pickCharacter('Lena', [])).toBeNull();
  });

  it('looks the picture up by MAL id and survives a failing API', async () => {
    const calls: unknown[] = [];
    const ok = (async (_url: unknown, init?: { body?: unknown }) => {
      calls.push(JSON.parse(String(init?.body)).variables);
      return new Response(
        JSON.stringify({
          data: {
            Media: {
              characters: {
                pageInfo: { hasNextPage: false },
                nodes: [{ name: { full: 'Vladilena Milizé', native: null, alternative: ['Lena'] }, image: { medium: 'https://s4.anilist.co/file/anilistcdn/character/medium/lena.png' } }],
              },
            },
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    expect(await lookupCharacterImage(41457, 'Vladilena Milize', ok)).toBe('https://s4.anilist.co/file/anilistcdn/character/medium/lena.png');
    expect(calls).toEqual([{ id: 41457, page: 1 }]);
    expect(await lookupCharacterImage(41457, 'Somebody Else', ok)).toBeNull();
    const down = (async () => {
      throw new Error('network down');
    }) as typeof fetch;
    expect(await lookupCharacterImage(41457, 'Vladilena Milize', down)).toBeNull();
  });

  it('only accepts https pictures from the allowed image hosts, and only next to a name', () => {
    const img = 'https://s4.anilist.co/file/anilistcdn/character/medium/lena.png';
    expect(sanitizeAnnotation({ favoriteCharacter: 'Lena', favoriteCharacterImage: img, favoriteCharacterScore: null, bestEpisode: null, bestEpisodeTitle: null, bestEpisodeScore: null, topOrder: null, highlight: false, quote: null, quoteBy: null, progress: null, aliases: [] }).favoriteCharacterImage).toBe(img);
    expect(sanitizeAnnotation({ favoriteCharacterImage: img, favoriteCharacterScore: null, bestEpisode: null, bestEpisodeTitle: null, bestEpisodeScore: null, topOrder: null, highlight: false, quote: null, quoteBy: null, progress: null, aliases: [] }).favoriteCharacterImage).toBeNull();
    for (const bad of ['http://s4.anilist.co/x.png', 'https://evil.example/x.png', 'javascript:alert(1)', 'not a url', 42]) {
      expect(sanitizeAnnotation({ favoriteCharacter: 'Lena', favoriteCharacterImage: bad }).favoriteCharacterImage).toBeNull();
    }
  });

  it('shows the favorite character with its picture without any click, and keeps the review expandable', () => {
    const img = 'https://s4.anilist.co/file/anilistcdn/character/medium/lena.png';
    const withPicture = annotate([item('X')], {
      'oa:x': { refinedScore: null, noScore: false, review: 'Long thoughts.', tags: [], favoriteCharacter: 'Lena', favoriteCharacterImage: img, favoriteCharacterScore: null, bestEpisode: null, bestEpisodeTitle: null, bestEpisodeScore: null, topOrder: null, highlight: false, quote: null, quoteBy: null, progress: null, aliases: [] },
    })[0]!;
    const html = renderItem(withPicture);
    expect(html).toContain(`<img class="fav__avatar" src="${img}" width="24" height="24" alt="" loading="lazy"`);
    expect(html).toContain('<span class="fav__name">Lena</span>');
    // The character sits outside the expandable block; only the review is inside it.
    const details = html.slice(html.indexOf('<details'), html.indexOf('</details>'));
    expect(details).toContain('Long thoughts.');
    expect(details).not.toContain('Lena');
    const withoutPicture = annotate([item('X')], {
      'oa:x': { refinedScore: null, noScore: false, review: null, tags: [], favoriteCharacter: 'Lena', favoriteCharacterImage: null, favoriteCharacterScore: null, bestEpisode: null, bestEpisodeTitle: null, bestEpisodeScore: null, topOrder: null, highlight: false, quote: null, quoteBy: null, progress: null, aliases: [] },
    })[0]!;
    expect(renderItem(withoutPicture)).not.toContain('fav__avatar');
    expect(renderItem(withoutPicture)).not.toContain('<details');
  });

  it('puts the MAL link in the details panel only; the title in the list opens that panel', () => {
    const [x] = annotate([item('X', { malId: 6547 })], {});
    expect(renderItem(x!)).toContain('<button class="item__title open-btn" type="button" data-open="oa:x">X</button></p>');
    expect(renderItem(x!)).not.toContain('<a ');
    const html = renderDetails(x!);
    expect(html).toContain('<a class="mal-link" href="https://myanimelist.net/anime/6547"');
    expect(html).toContain('aria-label="MAL page of X, opens in a new tab"');
    expect(html.match(/<a /g)).toHaveLength(1);
  });
});

describe('favorite quote', () => {
  it('keeps a trimmed quote, and who says it only next to a quote', () => {
    const a = sanitizeAnnotation({ quote: '  I want to live.  ', quoteBy: ' Kanade ' });
    expect(a.quote).toBe('I want to live.');
    expect(a.quoteBy).toBe('Kanade');
    expect(sanitizeAnnotation({ quoteBy: 'Kanade' }).quoteBy).toBeNull();
    expect(sanitizeAnnotation({ quote: 'x'.repeat(500) }).quote).toHaveLength(LIMITS.quote);
  });

  it('a quote alone is worth keeping', () => {
    expect(isEmptyAnnotation(sanitizeAnnotation({ quote: 'A line' }))).toBe(false);
    expect(isEmptyAnnotation(sanitizeAnnotation({ quote: '   ' }))).toBe(true);
  });
});

describe('status and progress set in the admin panel', () => {
  const p = { status: 'Completed', watched: 12, baseStatus: 'Watching', baseWatched: 5 };
  const row = { status: 'Watching' as const, watched: 5, total: 12 };

  it('keeps a valid change and drops one that changes nothing or is malformed', () => {
    expect(sanitizeProgress(p)).toEqual(p);
    expect(sanitizeProgress({ ...p, status: 'Watching', watched: 5 })).toBeNull();
    expect(sanitizeProgress({ ...p, status: 'Finished' })).toBeNull();
    expect(sanitizeProgress({ ...p, watched: -1 })).toBeNull();
    expect(sanitizeProgress({ ...p, watched: 2.5 })).toBeNull();
    expect(sanitizeProgress('Completed')).toBeNull();
    expect(sanitizeAnnotation({ progress: p }).progress).toEqual(p);
    // A change of progress alone is worth keeping.
    expect(isEmptyAnnotation(sanitizeAnnotation({ progress: p }))).toBe(false);
  });

  it('applies while the list still says what it said, and gives way once the list moves on', () => {
    expect(applyProgress(row, sanitizeProgress(p))).toEqual({ status: 'Completed', watched: 12 });
    expect(applyProgress({ ...row, watched: 7 }, sanitizeProgress(p))).toEqual({ status: 'Watching', watched: 7 });
    expect(applyProgress({ ...row, status: 'On Hold' }, sanitizeProgress(p))).toEqual({ status: 'On Hold', watched: 5 });
    expect(applyProgress(row, null)).toEqual({ status: 'Watching', watched: 5 });
    // Never more episodes than the title has.
    expect(applyProgress({ ...row, total: 10 }, sanitizeProgress(p))).toEqual({ status: 'Completed', watched: 10 });
  });

  it('changes what the page shows for the title', () => {
    const [view] = annotate(
      [{ key: 'mal:1', altKey: 'oa:x', title: 'X', titleEn: null, malId: 1, image: null, status: 'Watching', score: 8, watched: 5, total: 12, type: 'TV', added: null, genres: [], year: null, malScore: null, studio: null, duration: 24 }],
      { 'mal:1': sanitizeAnnotation({ progress: p }) },
    );
    expect(view!.status).toBe('Completed');
    expect(view!.watched).toBe(12);
  });
});
