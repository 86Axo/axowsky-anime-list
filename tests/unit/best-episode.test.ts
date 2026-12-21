import { describe, expect, it } from 'vitest';
import { annotationsFingerprint, isEmptyAnnotation, sanitizeAnnotation } from '../../src/lib/annotations';
import { episodeNames, fetchEpisodeNames, parseEpisode } from '../../src/lib/episodes';
import { annotate, type ListItem } from '../../src/lib/model';
import { renderDetails, renderItem } from '../../src/lib/render';

const item: ListItem = {
  key: 'oa:x', altKey: null, title: 'X', titleEn: null, url: null, malId: 1, malUrl: null, image: null, status: 'Watching',
  type: 'TV', watched: 4, total: 12, duration: 24, genres: [], studio: null, year: 2020, malScore: null, score: 8, added: null,
} as unknown as ListItem;
const view = (note: object) => annotate([item], { 'oa:x': sanitizeAnnotation(note) })[0]!;

describe('best episode', () => {
  it('keeps a whole number from 1, and a name only next to a number', () => {
    expect(sanitizeAnnotation({ bestEpisode: 8, bestEpisodeTitle: ' Finale ' })).toMatchObject({ bestEpisode: 8, bestEpisodeTitle: 'Finale' });
    for (const bad of [0, -1, 2.5, 99999, '8', NaN, null]) {
      expect(sanitizeAnnotation({ bestEpisode: bad, bestEpisodeTitle: 'Finale' })).toMatchObject({ bestEpisode: null, bestEpisodeTitle: null });
    }
  });

  it('is worth keeping on its own, and a change of it is noticed by the page', () => {
    const a = sanitizeAnnotation({ bestEpisode: 8 });
    expect(isEmptyAnnotation(a)).toBe(false);
    expect(annotationsFingerprint({ k: a })).not.toBe(annotationsFingerprint({ k: sanitizeAnnotation({ bestEpisode: 9 }) }));
  });

  it('shows on the row and in the details, next to the favorite character, with its name escaped', () => {
    const v = view({ bestEpisode: 8, bestEpisodeTitle: '<b>End</b>', favoriteCharacter: 'Lena' });
    for (const html of [renderItem(v), renderDetails(v)]) {
      expect(html).toContain('Best episode');
      expect(html).toContain('Episode 8');
      expect(html).toContain('&lt;b&gt;End&lt;/b&gt;');
      expect(html).toContain('Lena');
    }
  });

  it('works without a name, and shows nothing when none is picked', () => {
    expect(renderDetails(view({ bestEpisode: 8 }))).toContain('<span class="details__fav-name">Episode 8</span>');
    expect(renderItem(view({ favoriteCharacter: 'Lena' }))).not.toMatch(/favs|Best episode/);
    expect(renderDetails(view({}))).not.toContain('Best episode');
  });
});

describe('episode names from AniList', () => {
  const three = ['Episode 1 - Departure', 'Episode 2 - Guild', 'Episode 3 - Stage 03 - My Song'];

  it('reads the number and the name', () => {
    expect(parseEpisode(three[2])).toEqual([3, 'Stage 03 - My Song']);
    for (const bad of ['Trailer', 'Episode 4', 'Episode 4 - ', null, 7]) expect(parseEpisode(bad)).toBeNull();
  });

  it('offers names only when there is one for every episode (a sequel often carries the first season’s)', () => {
    expect(episodeNames(three, 3).get(2)).toBe('Guild');
    expect(episodeNames(three, 4).size).toBe(0);
    expect(episodeNames(three, 2).size).toBe(0);
    expect(episodeNames(three, null).size).toBe(0);
  });

  it('gives no names when AniList refuses or knows none', async () => {
    const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect((await fetchEpisodeNames(1, 3, reply(429, {}))).size).toBe(0);
    expect((await fetchEpisodeNames(1, 3, reply(200, { data: { Media: null } }))).size).toBe(0);
    expect((await fetchEpisodeNames(1, 3, reply(200, { data: { Media: { streamingEpisodes: three.map((title) => ({ title })) } } }))).size).toBe(3);
  });
});
