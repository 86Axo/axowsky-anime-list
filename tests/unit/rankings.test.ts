import { describe, expect, it } from 'vitest';
import { annotationsFingerprint, characterKey, sanitizeAnnotation } from '../../src/lib/annotations';
import { annotate, bestEpisodes, episodesByPlace, favoriteCharacters, seasonPlace, unscoredCharacters, type ListItem } from '../../src/lib/model';
import { DEFAULT_STATE, searchList } from '../../src/lib/query';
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
    expect(charactersNote(chars)).toBe('4 characters, 2 ranked');
    const html = renderCharacters(chars);
    expect(html).toContain('/character/large/b1-x.png'); // sharp on the large card
    expect(html).toContain('<h3 class="rk-rest">More favorites</h3>');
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
    expect(html).not.toContain('More favorites');
    expect(charactersNote(favoriteCharacters(v))).toBe('7 characters, all ranked');
  });

  it('are found in the list by the name of the character, a typo included', () => {
    const v = view({ A: hero('Rimuru Tempest', 95), B: hero('Émile'), C: {} });
    const find = (q: string) => searchList(v, { ...DEFAULT_STATE, q });
    expect(find('rimuru').items.map((i) => i.title)).toEqual(['A']);
    expect(find('emile').items.map((i) => i.title)).toEqual(['B']);
    expect(find('rimuro')).toMatchObject({ close: true, items: [{ title: 'A' }] });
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
    expect(episodesNote(bestEpisodes(v))).toBe('3 episodes, 2 ranked');
  });

  it('keeps the section as it was while nothing has a score', () => {
    const chars = favoriteCharacters(view({ A: hero('Lena') }));
    expect(renderCharacters(chars)).not.toMatch(/rk-/);
    expect(charactersNote(chars)).toBe('1 character, from my best-rated titles down');
  });

  it('names the place of an episode in its season, unless its length is not known', () => {
    const place = (bestEpisode: number | null, total: number | null) => seasonPlace({ bestEpisode, total });
    expect([1, 2, 4, 5, 8, 9, 11, 12].map((e) => place(e, 12))).toEqual(['first', 'early', 'early', 'middle', 'middle', 'late', 'late', 'finale']);
    expect(place(1, 2)).toBe('first');
    expect(place(2, 2)).toBe('finale');
    for (const [ep, total] of [[null, 12], [3, null], [1, 1], [13, 12]] as const) expect(place(ep, total)).toBeNull();
  });

  it('piles the episodes up by their place, and says where most of them lie', () => {
    const at = [1, 12, 12, 12, 3, 6, 11, 11, 11];
    const v = view(Object.fromEntries(at.map((e, i) => [`T${i}`, { bestEpisode: e }])));
    expect(Object.values(episodesByPlace(v)).map((l) => l.length)).toEqual([1, 1, 1, 3, 3]);
    const html = renderEpisodes(bestEpisodes(v));
    // Three late ones and three finales: the later place wins.
    expect(html).toContain('<p class="places__sum"><strong>3</strong> <span>of 9 are the finale</span>');
    // Every column can be picked, and says what it stands for.
    const says = [...html.matchAll(/places__says vh">(.*?)<\/label>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ''));
    expect(says).toEqual([
      '1 of 9 is the first episode',
      '1 of 9 comes early in the season',
      '1 of 9 comes from the middle of the season',
      '3 of 9 come late in the season',
      '3 of 9 are the finale',
    ]);
    // Its link finds exactly these titles in the list.
    const found = (q: string) => searchList(v, { ...DEFAULT_STATE, q }).items.map((i) => i.title).sort();
    for (const [place, items] of Object.entries(episodesByPlace(v))) expect(found(`best:${place}`), place).toEqual(items.map((i) => i.title).sort());
    expect(found('Best:Finale t2')).toEqual(['T2']);
    expect(found('best:nowhere')).toEqual([]);
    expect(html.match(/class="places__tile"/g)).toHaveLength(9);
    // Too few episodes make no chart.
    expect(renderEpisodes(bestEpisodes(v).slice(0, 7))).not.toContain('places');
  });

  it('puts the four best episodes on the film strip, with a bar up to their place in the season', () => {
    const v = view(Object.fromEntries([6, 12, 3, 1, 2].map((e, i) => [`T${i}`, { bestEpisode: e, bestEpisodeTitle: `Name ${i}`, bestEpisodeScore: 99 - i }])));
    const html = renderEpisodes(bestEpisodes(v));
    expect(html.match(/class="ep ep--\d/g)).toHaveLength(4);
    expect(html).toContain('<i style="inline-size:50%"></i>');
    expect(html).toContain('<span class="ep__of">Episode 6 of 12</span>');
    expect(html).toContain('<ol class="rk-rows" start="5"');
    expect(html).toContain('<span class="vh">Episode 2 of 12, </span>');
  });

  it('puts only the first entries in the page until all are asked for, numbered through', () => {
    const v = view(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`T${i}`, { bestEpisode: 1, bestEpisodeScore: 100 - i }])));
    const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0;
    const some = renderEpisodes(bestEpisodes(v));
    expect(count(some, /<li /g)).toBe(4 + 9 + 8);
    expect(count(some, /<li data-cut /g)).toBe(8);
    const all = renderEpisodes(bestEpisodes(v), true);
    expect(count(all, /<li /g)).toBe(50);
    expect(all).not.toContain('data-cut');
    expect(all).toContain('<span class="vh">Rank </span>50</span>');
  });
});
