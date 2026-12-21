import { describe, expect, it } from 'vitest';
import { annotationsFingerprint, isEmptyAnnotation, sanitizeAnnotation } from '../../src/lib/annotations';
import { aniListNames, aniZipNames, fetchEpisodeNames, parseEpisode } from '../../src/lib/episodes';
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
      expect(html).toContain('&lt;b&gt;End&lt;/b&gt;');
      expect(html).toContain('Lena');
    }
  });

  it('works without a name, and shows nothing when none is picked', () => {
    expect(renderDetails(view({ bestEpisode: 8 }))).toContain('<span class="details__fav-name">Episode 8</span>');
    expect(renderItem(view({ bestEpisode: 8 }))).toContain('Ep 8');
    expect(renderItem(view({ favoriteCharacter: 'Lena' }))).not.toContain('Best episode');
    expect(renderItem(view({}))).not.toContain('favs');
    expect(renderDetails(view({}))).not.toContain('Best episode');
  });
});

describe('episode names', () => {
  const three = ['Episode 1 - Departure', 'Episode 2 - Guild', 'Episode 3 - Stage 03 - My Song'];
  const zip = {
    episodes: {
      '10': { title: { en: 'Ten' } },
      '1': { title: { en: ' It`s  Too Late ', 'x-jat': 'Imasara' } },
      '2': { title: { en: null, 'x-jat': 'Yoroshiku' } },
      '3': { title: { en: 'Episode 3' } },
      '4': null,
      '11': { title: { en: 'Past the end' } },
      S1: { title: { en: 'A special' } },
    },
  };

  it('ani.zip: numbered episodes in order, romaji when there is no English name, no specials or placeholders', () => {
    expect([...aniZipNames(zip, 10)]).toEqual([[1, "It's Too Late"], [2, 'Yoroshiku'], [10, 'Ten']]);
    expect(aniZipNames(zip, null).has(11)).toBe(true);
    for (const bad of [null, {}, { episodes: null }, 'x']) expect(aniZipNames(bad, 10).size).toBe(0);
  });

  it('AniList: reads the number and the name', () => {
    expect(parseEpisode(three[2])).toEqual([3, 'Stage 03 - My Song']);
    for (const bad of ['Trailer', 'Episode 4', 'Episode 4 - ', null, 7]) expect(parseEpisode(bad)).toBeNull();
  });

  it('AniList: only a list with one name for every episode (a sequel often carries the first season’s)', () => {
    expect(aniListNames(three, 3).get(2)).toBe('Guild');
    for (const total of [4, 2, null]) expect(aniListNames(three, total).size).toBe(0);
  });

  it('asks AniList only when ani.zip has no names, and gives none when both fail', async () => {
    const asked: string[] = [];
    const answers = (zipBody: unknown, listBody: unknown) =>
      (async (url: string) => {
        asked.push(new URL(url).hostname);
        const body = url.includes('ani.zip') ? zipBody : listBody;
        if (body instanceof Error) throw body;
        return new Response(JSON.stringify(body), { status: body === null ? 404 : 200 });
      }) as unknown as typeof fetch;
    const list = { data: { Media: { streamingEpisodes: three.map((title) => ({ title })) } } };
    expect((await fetchEpisodeNames(1, 10, answers(zip, list))).get(10)).toBe('Ten');
    expect(asked).toEqual(['api.ani.zip']);
    expect((await fetchEpisodeNames(1, 3, answers(null, list))).get(2)).toBe('Guild');
    expect((await fetchEpisodeNames(1, 3, answers(new Error('offline'), new Error('offline')))).size).toBe(0);
    expect((await fetchEpisodeNames(1, 3, answers(null, { data: { Media: null } }))).size).toBe(0);
  });
});
