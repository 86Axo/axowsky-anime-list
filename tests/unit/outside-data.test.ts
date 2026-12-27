import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AniListClient } from '../../scripts/lib/anilist';
import { checkMalInfo, cleanTitleText, communityProblems, listProblems, shrunk } from '../../scripts/lib/check';
import { inlineScripts, ownInlineScripts } from '../../scripts/lib/inline-scripts';
import { JikanClient, JikanUnavailableError, toMalInfo, type JikanAnime } from '../../scripts/lib/jikan';
import { bigChange, mergeSources } from '../../scripts/lib/merge';
import { parseOaListHtml } from '../../scripts/lib/oa-html';
import type { CommunityFile } from '../../src/lib/community';
import type { AnimeEntry, MalInfo, OaEntry } from '../../src/lib/types';

const good: MalInfo = {
  id: 7,
  url: 'https://myanimelist.net/anime/7',
  title: 'Witch Hunter Robin',
  titleEnglish: null,
  titleJapanese: 'ウィッチ　ハンター',
  image: 'https://s4.anilist.co/a.png',
  imageLarge: 'https://cdn.myanimelist.net/b.webp',
  type: 'TV',
  episodes: 26,
  durationMin: 25,
  airStatus: 'Finished Airing',
  airing: false,
  season: 'summer',
  year: 2002,
  score: 7.24,
  genres: ['Action', 'Drama'],
  themes: [],
  demographics: [],
  studios: ['Sunrise'],
};
const json = <T,>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

describe('data from Jikan and AniList', () => {
  it('stays as it is when nothing is wrong with it, wide Japanese spaces too', () => {
    const wrong: string[] = [];
    expect(checkMalInfo(good, null, wrong)).toEqual(good);
    expect(checkMalInfo({ ...good, source: 'anilist', url: `${good.url}/Witch_Hunter_Robin` })).toMatchObject({ source: 'anilist', url: `${good.url}/Witch_Hunter_Robin` });
    expect(wrong).toEqual([]);
  });

  const absurd: [keyof MalInfo, unknown][] = [
    ['year', 1e9], ['year', 20260], ['year', '2002'], ['episodes', '12<script>alert(1)</script>'], ['episodes', -3], ['episodes', 1.5], ['episodes', 1e9],
    ['durationMin', 1e9], ['durationMin', {}], ['score', 500], ['score', 1e9], ['score', -1], ['season', 'never'], ['title', 5], ['title', ' \u202e '],
    ['titleEnglish', {}], ['image', 'https://evil.example/x.png'], ['image', 'javascript:alert(1)'], ['imageLarge', 7], ['genres', 'Action'], ['genres', {}], ['studios', -1], ['type', []],
  ];
  it.each(absurd)('%s = %j is refused, and what was known before stays', (field, value) => {
    const wrong: string[] = [];
    const bad = { ...good, [field]: value } as MalInfo;
    expect(checkMalInfo(bad, good, wrong)).toEqual(good);
    expect(wrong).toEqual([`7: ${field}`]);
    const alone = checkMalInfo(bad);
    expect(listProblems([entry({ mal: alone })])).toEqual([]);
    expect(alone[field]).not.toEqual(value);
  });

  it('may say that something is not known: that is an answer', () => {
    expect(checkMalInfo({ ...good, episodes: null, year: null, studios: null as never }, good)).toMatchObject({ episodes: null, year: null, studios: [] });
  });

  it('is never taken from another title, and hidden characters are left out', () => {
    expect(checkMalInfo({ ...good, year: 1e9 }, { ...good, id: 8 }).year).toBeNull();
    expect(checkMalInfo({ ...good, url: 'https://myanimelist.net/anime/71', studios: ['A\u202eB', '', null as never, 'x'.repeat(500)] })).toMatchObject({ url: good.url, studios: ['AB', 'x'.repeat(80)] });
    expect(cleanTitleText('  One\n\u200e Piece  ')).toBe('One Piece');
    expect(() => checkMalInfo({ ...good, id: 'x' as never })).toThrow('MAL id');
  });

  it('that is not an anime at all never reaches the matching', async () => {
    const ok = { mal_id: 1, title: 'Cowboy Bebop' };
    const list = [null, 5, {}, { mal_id: '1', title: 'x' }, { mal_id: 2, title: null }, { mal_id: 3, title: 'x', title_synonyms: [null] }, { mal_id: 4, title: 'x', title_english: {} }, ok];
    const jikan = (data: unknown) => new JikanClient((async () => new Response(JSON.stringify({ data }))) as typeof fetch, 0);
    expect(await jikan(list).search('x', null)).toEqual([ok]);
    expect(await jikan('nothing').search('x', null)).toEqual([]);
    expect(await jikan(ok).byId(1)).toEqual(ok);
    expect(await jikan(ok).byId(2)).toBeNull();
    expect(checkMalInfo(toMalInfo({ ...ok, genres: 'x', studios: [null], aired: { from: 5 }, duration: '99999 hr' } as unknown as JikanAnime))).toMatchObject({ id: 1, year: null, genres: [], studios: [], durationMin: null });
  });

  it('that Jikan refuses to give stops asking Jikan, not the whole sync', async () => {
    const client = new JikanClient((async () => new Response('no', { status: 403 })) as typeof fetch, 0);
    await expect(client.byId(1)).rejects.toBeInstanceOf(JikanUnavailableError);
    expect(client.requests).toBe(1);
  });

  it('gives no community score that cannot be right', async () => {
    const media = (idMal: unknown, averageScore: unknown, more: object = {}) => ({ idMal, averageScore, meanScore: null, coverImage: { color: 5 }, relations: { edges: [null, { relationType: 'SEQUEL', node: { idMal: 'x', type: 'ANIME' } }] }, ...more });
    const answer = [null, media('1', 80), media(1, 500), media(2, '80'), media(3, 0), media(4, 80.4, { airingSchedule: { nodes: [null, { episode: 1e9, airingAt: 1767900000 }, { episode: 2, airingAt: 1e15 }, { episode: 2, airingAt: 1767900000 }] } })];
    const client = new AniListClient((async () => new Response(JSON.stringify({ data: { Page: { media: answer } } }))) as typeof fetch);
    const info = await client.communityScores([1, 2, 3, 4]);
    expect([...info].map(([id, r]) => [id, r.score])).toEqual([[1, undefined], [2, undefined], [3, null], [4, 80]]);
    expect(info.get(4)).toEqual({ score: 80, color: null, related: [], airs: [[2, 1767900000]] });
  });
});

function entry(extra: Partial<AnimeEntry> = {}): AnimeEntry {
  return { oaId: 1, slug: 'a', title: 'A', status: 'Completed', rawStatus: 'Obejrzane', score: 8, watched: 12, total: 12, type: 'TV', addedAt: '2024-01-01T10:00:00', key: 'mal:7', mal: good, match: { confidence: 'exact', score: 1 }, ...extra };
}

describe('the data in the repository', () => {
  it('has nothing in it that a page cannot be made from', () => {
    expect(listProblems(json<{ entries: AnimeEntry[] }>('data/anime.json').entries)).toEqual([]);
    expect(communityProblems(json<CommunityFile>('data/community.json'))).toEqual([]);
  });

  it('would be refused with a damaged row', () => {
    const damaged: Partial<AnimeEntry>[] = [{ key: 'x' }, { title: '' }, { status: 'Seen' as never }, { type: 'Film' as never }, { watched: 1e9 }, { total: '12' as never }, { score: 80 }, { addedAt: 'today' }, { slug: '../../x' }, { slug: '..' }, { mal: { ...good, year: 20260 } }, { mal: { ...good, id: 0 } }];
    for (const d of damaged) expect(listProblems([entry(d)]), JSON.stringify(d).slice(0, 60)).toHaveLength(1);
    expect(listProblems([entry(), entry()])).toEqual(['mal:7: key']);
    expect(listProblems([entry()])).toEqual([]);
    expect(communityProblems({ updated: '2026-01-01', source: 'anilist', scores: { 1: 500, 2: 80 }, colors: { 1: 'red' }, series: { 1: 1e9 }, airs: { 1: [[1]] }, checked: {} })).toHaveLength(4);
  });
});

describe('a live list that changed a lot at once', () => {
  const rows = Array.from({ length: 100 }, (_, i): OaEntry => ({ oaId: i + 1, slug: `t${i}`, title: `Title ${i}`, status: i % 2 ? 'Completed' : 'Watching', rawStatus: '', score: i % 10 ? 7 : null, watched: 1, total: 12, type: 'TV', addedAt: null }));
  const merge = (html: OaEntry[], acceptBigChange = false) => mergeSources({ csv: null, csvIsNew: false, html, previous: rows, acceptBigChange });

  it('is believed after an ordinary day of mine, a busy one too', () => {
    const busy = [...rows.slice(15).map((r, i) => (i < 15 ? { ...r, status: 'Dropped' as const, score: null } : r)), ...Array.from({ length: 60 }, (_, i) => ({ ...rows[0]!, oaId: 500 + i, title: `New ${i}` }))];
    expect(bigChange(busy, rows)).toBeNull();
    expect(merge(busy)).toMatchObject({ source: 'html', refused: null });
  });

  it.each<[string, OaEntry[], RegExp]>([
    ['cut off in the middle', rows.slice(0, 51), /49 of 100 titles are missing/],
    ['as long, but of other titles', rows.map((r) => ({ ...r, oaId: r.oaId! + 1000, title: `Other ${r.title}` })), /100 of 100 titles are missing/],
    ['far longer', Array.from({ length: 40 }, (_, k) => rows.map((r) => ({ ...r, oaId: r.oaId! + k * 1000, title: `${r.title} ${k}` }))).flat(), /4000 titles/],
    ['without scores', rows.map((r) => ({ ...r, score: null })), /90 of 90 titles lost their score/],
    ['with one status for all', rows.map((r) => ({ ...r, status: 'Dropped' as const })), /100 of 100 titles changed their status/],
    ['with a number that cannot be right', rows.map((r, i) => (i ? r : { ...r, watched: 1e9 })), /1 titles in it/],
  ])('is not used when it is %s, unless I say it is right', (_, html, why) => {
    const r = merge(html);
    expect(r).toMatchObject({ source: 'previous', refused: expect.stringMatching(why) });
    expect(r.entries).toBe(rows);
    expect(merge(html, true)).toMatchObject({ source: 'html', refused: null });
  });

  it('is compared by title when the last list came from a CSV without ids', () => {
    expect(bigChange(rows, rows.map((r) => ({ ...r, oaId: null })))).toBeNull();
  });

  it('is measured with some room for a short list', () => {
    expect([shrunk(90, 100), shrunk(80, 100), shrunk(79, 100), shrunk(0, 10), shrunk(0, 11)]).toEqual([false, false, true, false, true]);
  });

  it('is read without hidden characters', () => {
    const html = `<tr id="anime_list_item_5"><td></td><td></td><td><a href="/anime/x">A&#x202e;bc&#10;d</a></td><td>Oglądam</td><td>7</td><td>1/12</td><td>TV</td></tr>`;
    expect(parseOaListHtml(html)[0]).toMatchObject({ oaId: 5, title: 'Abc d' });
  });
});

describe('scripts in the built pages', () => {
  it('are found as a browser would find them, not in attributes or text', () => {
    const page = `<!doctype html><!-- <script>no</script> --><title><script>no</script></title><meta content="a > <script>no</script>"><script src="/a.js"></script>
      <script type="application/ld+json">{"no":1}</script><SCRIPT data-x='>'>one</SCRIPT><p title=x><script async>two</script ><textarea><script>no</script></textarea><style>a{}</style><script>three`;
    expect(inlineScripts(page)).toEqual(['one', 'two', 'three']);
  });

  it('of mine are those the layout has', () => {
    const own = ownInlineScripts(readFileSync('src/layouts/Layout.astro', 'utf8'));
    expect(own).toHaveLength(1);
    expect(own[0]).toContain("localStorage.getItem('theme')");
  });
});
