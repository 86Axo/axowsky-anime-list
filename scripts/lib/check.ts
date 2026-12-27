/**
 * What comes from other services is checked before it is kept: one absurd answer (a year with nine
 * digits, a score of 500, text where a number belongs) would otherwise be saved by the nightly run
 * and break the page, or every later build of it, until someone mends the file by hand.
 */
import { imageUrl } from '../../src/lib/annotations';
import type { CommunityFile } from '../../src/lib/community';
import { ENTRY_LIMITS, int } from '../../src/lib/entries';
import { ANIME_TYPES, STATUSES, type AnimeEntry, type MalInfo, type OaEntry } from '../../src/lib/types';

const SEASONS = ['winter', 'spring', 'summer', 'fall'];
const MAX = { id: 10_000_000, title: 300, label: 80, names: 40 } as const;

const CONTROL = /[\u0000-\u001f\u007f-\u009f]+/g;
/** Characters that turn the reading direction of everything after them. */
const DIRECTION = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** Cleaned and cut to `max`; other spaces stay as they are (Japanese titles have a wide one of their own). */
const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  return v.replace(CONTROL, ' ').replace(DIRECTION, '').replace(/ {2,}/g, ' ').trim().slice(0, max).trimEnd() || null;
};
/** A title of my list without hidden characters and of a sane length; empty when nothing is left. */
export const cleanTitleText = (v: string): string => text(v, MAX.title) ?? '';
const between = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && v >= min && v <= max ? v : null);
const names = (v: unknown): string[] | null =>
  Array.isArray(v) ? [...new Set(v.map((n) => text(n, MAX.label)).filter((n): n is string => n !== null))].slice(0, MAX.names) : null;

export const isMalId = (v: unknown): v is number => int(v, 1, MAX.id) !== null;
/** An answer that can be worked with at all: an object with a MAL id and a title. */
export const isAnime = (a: unknown): boolean => {
  const r = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
  const none = (v: unknown): boolean => v === null || v === undefined;
  return (
    isMalId(r.mal_id) &&
    text(r.title, MAX.title) !== null &&
    (none(r.title_english) || typeof r.title_english === 'string') &&
    (none(r.title_synonyms) || (Array.isArray(r.title_synonyms) && r.title_synonyms.every((s) => typeof s === 'string')))
  );
};

/**
 * One title's data with every field in its range. An empty field is an answer ("not known") and is
 * kept as such; a wrong one is not, so what was known before stays, else the field is empty.
 * `wrong` collects what was refused.
 */
export function checkMalInfo(raw: MalInfo, before: MalInfo | null = null, wrong: string[] = []): MalInfo {
  const r = raw as unknown as Record<keyof MalInfo, unknown>;
  const id = int(r.id, 1, MAX.id);
  if (id === null) throw new Error('An answer without a usable MAL id');
  const old = before?.id === id ? before : null;
  const field = <K extends keyof MalInfo>(name: K, clean: MalInfo[K] | null, empty: MalInfo[K]): MalInfo[K] => {
    if (r[name] === null || r[name] === undefined) return empty;
    if (clean !== null) return clean;
    wrong.push(`${id}: ${name}`);
    return old ? old[name] : empty;
  };
  const address = `https://myanimelist.net/anime/${id}`;
  return {
    id,
    url: typeof r.url === 'string' && r.url.length <= 300 && (r.url === address || r.url.startsWith(`${address}/`)) ? r.url : address,
    title: field('title', text(r.title, MAX.title), `MAL ${id}`),
    titleEnglish: field('titleEnglish', text(r.titleEnglish, MAX.title), null),
    titleJapanese: field('titleJapanese', text(r.titleJapanese, MAX.title), null),
    image: field('image', imageUrl(r.image), null),
    imageLarge: field('imageLarge', imageUrl(r.imageLarge), null),
    type: field('type', text(r.type, MAX.label), null),
    episodes: field('episodes', int(r.episodes, 1, ENTRY_LIMITS.episodes), null),
    durationMin: field('durationMin', between(r.durationMin, 0.01, ENTRY_LIMITS.duration), null),
    airStatus: field('airStatus', text(r.airStatus, MAX.label), null),
    airing: r.airing === true,
    season: field('season', SEASONS.includes(r.season as string) ? (r.season as string) : null, null),
    year: field('year', int(r.year, 1900, new Date().getUTCFullYear() + 10), null),
    score: field('score', between(r.score, 0.01, 10), null),
    genres: field('genres', names(r.genres), []),
    themes: field('themes', names(r.themes), []),
    demographics: field('demographics', names(r.demographics), []),
    studios: field('studios', names(r.studios), []),
    ...(r.source === 'anilist' ? { source: 'anilist' as const } : {}),
  };
}

/** AniList's community score, 1–100. */
export const communityPoints = (v: unknown): number | null => {
  const n = between(v, 0.01, 100);
  return n === null ? null : Math.max(1, Math.round(n));
};
/** An episode still to come out: its number and time (unix seconds, this century). */
export const isAirDate = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && int(v[0], 1, ENTRY_LIMITS.episodes) !== null && int(v[1], 946_684_800, 4_102_444_800) !== null;

/** What cannot be right in one row of my list. */
export function rowProblems(e: OaEntry): string[] {
  const out: string[] = [];
  if (e.title === '' || cleanTitleText(e.title) !== e.title) out.push('title');
  if (!STATUSES.includes(e.status)) out.push('status');
  if (!ANIME_TYPES.includes(e.type)) out.push('type');
  if (int(e.watched, 0, ENTRY_LIMITS.episodes) === null) out.push('watched');
  if (e.total !== null && int(e.total, 1, ENTRY_LIMITS.episodes) === null) out.push('total');
  if (e.score !== null && int(e.score, 1, 10) === null) out.push('score');
  if (e.addedAt !== null && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(e.addedAt)) out.push('date');
  // The slug becomes part of a file name (src/pages/a/[id].astro).
  if (e.slug !== null && (cleanTitleText(e.slug) !== e.slug || /[/\\]|^\.*$/.test(e.slug))) out.push('slug');
  return out;
}

/** What is wrong with the list data; empty when a page can be made from it. The sync writes nothing else. */
export function listProblems(entries: readonly AnimeEntry[]): string[] {
  const out: string[] = [];
  const keys = new Set<string>();
  for (const e of entries) {
    const bad = rowProblems(e);
    if (!/^(mal|oa|title):./.test(e.key) || keys.has(e.key)) bad.push('key');
    keys.add(e.key);
    if (e.mal && !isMalId(e.mal.id)) bad.push('MAL id');
    else if (e.mal && JSON.stringify(checkMalInfo(e.mal)) !== JSON.stringify(e.mal)) bad.push('data from MAL or AniList');
    if (bad.length > 0) out.push(`${e.key.slice(0, 80)}: ${bad.join(', ')}`);
  }
  return out;
}

/** The same for the community file. */
export function communityProblems(file: CommunityFile): string[] {
  const out: string[] = [];
  const each = (name: string, part: Record<string, unknown> | undefined, ok: (v: unknown) => boolean): void => {
    for (const [id, v] of Object.entries(part ?? {})) if (!isMalId(Number(id)) || !ok(v)) out.push(`${name} ${id.slice(0, 20)}`);
  };
  each('score', file.scores, (v) => int(v, 1, 100) !== null);
  each('color', file.colors, (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v));
  each('series', file.series, isMalId);
  each('air dates', file.airs, (v) => Array.isArray(v) && v.length <= 25 && v.every(isAirDate));
  return out;
}

/** More than a fifth of what there was is gone at once: rather a half answer than a real change. */
export const shrunk = (now: number, before: number): boolean => before - now > Math.max(10, before * 0.2);
