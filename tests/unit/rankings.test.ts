import { describe, expect, it } from 'vitest';
import { annotationsFingerprint, characterKey, sanitizeAnnotation } from '../../src/lib/annotations';
import { annotate, bestEpisodes, favoriteCharacters, unscoredCharacters, type ListItem } from '../../src/lib/model';
import { charactersNote, episodesNote, renderCharacters, renderDetails, renderEpisodes, renderItem, renderPortraits } from '../../src/lib/render';

const item = (title: string, score = 8): ListItem =>
  ({
    key: `oa:${title.toLowerCase()}`, altKey: null, title, titleEn: null, url: null, malId: null, malUrl: null, image: null, status: 'Completed',
    type: 'TV', watched: 12, total: 12, duration: 24, genres: [], studio: null, year: 2020, malScore: null, score, added: null,
  }) as unknown as ListItem;
const img = 'https://s4.anilist.co/file/anilistcdn/character/medium/b1-x.png';
const view = (notes: Record<string, object>, scores: Record<string, number> = {}) =>
  annotate(
    Object.keys(notes).map((t) => item(t, scores[t])),
    Object.fromEntries(Object.entries(notes).map(([t, n]) => [`oa:${t.toLowerCase()}`, sanitizeAnnotation(n)])),
  );
const hero = (favoriteCharacter: string, favoriteCharacterScore: number | null = null) => ({ favoriteCharacter, favoriteCharacterScore, favoriteCharacterImage: img });
const order = (html: string) => [...html.matchAll(/data-open="oa:([^"]+)"/g)].map((m) => m[1]);

describe('scores of characters and episodes', () => {
  it('are kept as whole numbers from 1 to 100, and only next to what they score', () => {
    const a = sanitizeAnnotation({ favoriteCharacter: 'Lena', favoriteCharacterScore: 96.6, bestEpisode: 3, bestEpisodeScore: 88 });
    expect(a).toMatchObject({ favoriteCharacterScore: 97, bestEpisodeScore: 88 });
    expect(sanitizeAnnotation({ favoriteCharacterScore: 90, bestEpisodeScore: 90 })).toMatchObject({ favoriteCharacterScore: null, bestEpisodeScore: null });
    for (const bad of [0, 101, '90', NaN]) {
      expect(sanitizeAnnotation({ favoriteCharacter: 'Lena', favoriteCharacterScore: bad }).favoriteCharacterScore).toBeNull();
    }
    expect(annotationsFingerprint({ k: a })).not.toBe(annotationsFingerprint({ k: { ...a, bestEpisodeScore: 89 } }));
    expect(annotationsFingerprint({ k: a })).not.toBe(annotationsFingerprint({ k: { ...a, favoriteCharacterScore: 1 } }));
  });

  it('show in the row and in the details, and not at all without a score', () => {
    const [v] = view({ A: { ...hero('Lena', 97), bestEpisode: 3, bestEpisodeScore: 100 } });
    for (const html of [renderItem(v!), renderDetails(v!)]) {
      expect(html).toContain('title="My score: 97 · Masterpiece"');
      expect(html).toContain('title="My score: 100 · Perfect"');
    }
    expect(renderItem(view({ A: hero('Lena') })[0]!)).not.toContain('score-chip');
  });
});

describe('the rankings', () => {
  it('finds the same character however the name was typed', () => {
    expect(characterKey('  Ann   Halford ')).toBe(characterKey('ann halford'));
  });

  it('ranks scored characters first, then the rest by their best title', () => {
    const v = view({ A: hero('Low', 60), B: hero('High', 99), C: hero('Best title'), D: hero('Other'), E: hero('HIGH', 99) }, { C: 10, D: 7, E: 9 });
    const chars = favoriteCharacters(v);
    expect(chars.map((c) => [c.name, c.score])).toEqual([['High', 99], ['Low', 60], ['Best title', null], ['Other', null]]);
    expect(charactersNote(chars)).toBe('2 ranked, 2 not scored yet');
    const html = renderCharacters(chars);
    expect(html).toContain('/character/large/b1-x.png'); // sharp on the large card
    expect(html).toContain('<h3 class="rk-rest">Not scored yet</h3>');
    expect(html.match(/class="cc cc--/g)).toHaveLength(2);
    expect(html).not.toContain('chars-tabs'); // two portraits need no orders
  });

  it('puts the five best characters on cards and numbers the rows on from there', () => {
    const v = view(Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`T${i}`, hero(`Hero ${i}`, 96 - i)])));
    const html = renderCharacters(favoriteCharacters(v));
    expect(html.match(/class="cc cc--\d/g)).toEqual([1, 2, 3, 4, 5].map((n) => `class="cc cc--${n}`));
    // Only an S+ character tilts like a foil card.
    expect(html.match(/ cc--top/g)).toHaveLength(2);
    expect(html).toContain('<ol class="rk-rows" start="6"');
    expect(html).toContain('<span class="vh">Rank </span>6</span>');
    expect(html).not.toContain('Not scored yet');
  });

  it('puts the characters without a score in the order asked for', () => {
    const v = view(
      { A: hero('Zoe'), B: hero('Émile'), C: hero('Mia'), D: hero('Mia'), E: hero('Fay'), F: hero('Best', 90) },
      { A: 10, B: 9, C: 8, D: 7, E: 6 },
    );
    const chars = favoriteCharacters(v);
    const names = (o?: 'rated' | 'titles' | 'name') => unscoredCharacters(chars, o).map((c) => c.name);
    expect(names()).toEqual(['Zoe', 'Émile', 'Mia', 'Fay']);
    expect(names('titles')).toEqual(['Mia', 'Zoe', 'Émile', 'Fay']);
    expect(names('name')).toEqual(['Émile', 'Fay', 'Mia', 'Zoe']);
    expect(names()).toEqual(['Zoe', 'Émile', 'Mia', 'Fay']); // sorting left the list itself alone
    expect(renderPortraits(chars, true, 'titles').match(/char__name open-btn/g)).toHaveLength(4);
  });

  it('offers the orders once there are enough portraits, and marks the chosen one', () => {
    const v = view(Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`T${i}`, hero(`Hero ${i}`)])));
    const html = renderCharacters(favoriteCharacters(v), false, 'name');
    expect(html).toContain('data-order="name" aria-pressed="true"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it('ranks episodes, and names one without a title by its number', () => {
    const v = view({
      A: { bestEpisode: 12, bestEpisodeTitle: '<i>End</i>', bestEpisodeScore: 90 },
      B: { bestEpisode: 1, bestEpisodeScore: 95 },
      C: { bestEpisode: 5 },
      D: { review: 'x' },
    });
    const html = renderEpisodes(bestEpisodes(v));
    expect(order(html)).toEqual(['b', 'a', 'c']);
    expect(html).toContain('>Episode 1</button>');
    expect(html).toContain('&lt;i&gt;End&lt;/i&gt;');
    expect(episodesNote(bestEpisodes(v))).toBe('2 ranked, 1 not scored yet');
  });

  it('keeps the section as it was while nothing has a score', () => {
    const chars = favoriteCharacters(view({ A: hero('Lena') }));
    expect(renderCharacters(chars)).not.toMatch(/rk-/);
    expect(charactersNote(chars)).toBe('1 character, from my best-rated titles down');
  });

  it('puts only the first entries in the page until all are asked for, numbered through', () => {
    const v = view(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`T${i}`, { bestEpisode: 1, bestEpisodeScore: 100 - i }])));
    const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0;
    const some = renderEpisodes(bestEpisodes(v));
    expect(count(some, /<li /g)).toBe(3 + 9 + 8);
    expect(count(some, /<li data-cut /g)).toBe(8);
    const all = renderEpisodes(bestEpisodes(v), true);
    expect(count(all, /<li /g)).toBe(50);
    expect(all).not.toContain('data-cut');
    expect(all).toContain('<span class="vh">Rank </span>50</span>');
  });
});
