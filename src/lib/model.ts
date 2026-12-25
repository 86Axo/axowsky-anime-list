import { finalScore, tierFor, TIERS } from '../config/rating';
import { applyProgress, characterKey, findAnnotation, indexAnnotations, settleStatus } from './annotations';
import { communityScore, coverColor, type Community, type CommunityFile } from './community';
import { STATUSES, type AnimeEntry, type AnimeType, type Annotation, type AnnotationMap, type Status } from './types';

/** What the page needs per entry. Built at build time and embedded as JSON for the client. */
export interface ListItem {
  key: string;
  /** Second annotation key (`oa:<slug>`), so notes survive a change of MAL match. */
  altKey: string | null;
  title: string;
  titleEn: string | null;
  /** MAL id; null when the title has no MAL match yet. */
  malId: number | null;
  /** ~225px wide cover (WebP). */
  image: string | null;
  status: Status;
  score: number | null;
  watched: number;
  total: number | null;
  type: AnimeType;
  added: string | null;
  genres: string[];
  year: number | null;
  malScore: number | null;
  studio: string | null;
  /** Minutes per episode (or for the whole film). */
  duration: number | null;
  /** Added by hand in the admin panel, not on my OglądajAnime list. */
  manual?: boolean;
  /** The community's score on my 1–100 scale (MyAnimeList, else AniList). Missing = derive from malScore. */
  community?: Community | null;
  /** Main color of the cover (#rrggbb), from AniList. */
  coverColor?: string | null;
}

/** A list item with my annotations and the final score applied. */
export interface ViewItem extends ListItem {
  final: number | null;
  tierId: string | null;
  tags: string[];
  review: string | null;
  favoriteCharacter: string | null;
  favoriteCharacterImage: string | null;
  favoriteCharacterScore: number | null;
  /** The best episode: its number, and its name if I gave one. */
  bestEpisode: number | null;
  bestEpisodeTitle: string | null;
  bestEpisodeScore: number | null;
  /** Manual position among titles with the same final score (lower first); null = automatic. */
  topOrder: number | null;
  /** Singled out by hand: shown with a quieter version of the S+ look. */
  highlight: boolean;
  /** A favorite quote or scene, and who says it. */
  quote: string | null;
  quoteBy: string | null;
}

const sameTitle = (a: string, b: string): boolean =>
  a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

export function toListItems(entries: AnimeEntry[], community?: CommunityFile | null): ListItem[] {
  return entries.map((e) => {
    const mal = e.mal;
    const english = mal?.titleEnglish && !sameTitle(mal.titleEnglish, e.title) ? mal.titleEnglish : null;
    return {
      key: e.key,
      altKey: e.slug && e.key !== `oa:${e.slug}` ? `oa:${e.slug}` : null,
      title: e.title,
      titleEn: english,
      malId: mal?.id ?? null,
      image: mal?.image ?? null,
      status: e.status,
      score: e.score,
      watched: e.watched,
      total: e.total ?? mal?.episodes ?? null,
      type: e.type,
      added: e.addedAt,
      genres: mal?.genres ?? [],
      year: mal?.year ?? null,
      malScore: mal?.score ?? null,
      studio: mal?.studios[0] ?? null,
      duration: mal?.durationMin ?? null,
      community: communityScore(mal?.id ?? null, mal?.score ?? null, community),
      coverColor: coverColor(mal?.id ?? null, community),
    };
  });
}

export function annotationFor(item: Pick<ListItem, 'key' | 'altKey'>, annotations: AnnotationMap): Annotation | undefined {
  return findAnnotation(item, annotations)?.annotation;
}

/**
 * The score a title shows: none while it is Plan to Watch (a score on something not started is a
 * hope, not a rating) or when I marked it "no score"; else my refined score or my list's. A
 * refined score is kept either way and comes back once the title is started or the mark is off.
 */
export function shownScore(
  oaScore: number | null,
  a: Pick<Annotation, 'refinedScore' | 'noScore'> | null | undefined,
  status: Status,
): number | null {
  if (status === 'Plan to Watch' || a?.noScore) return null;
  return finalScore(oaScore, a?.refinedScore);
}

export function annotate(items: ListItem[], annotations: AnnotationMap): ViewItem[] {
  const index = indexAnnotations(annotations);
  return items.map((item) => {
    const a = findAnnotation(item, annotations, index)?.annotation;
    // Status and episodes changed in the admin panel, while my list has not moved on since; with
    // every episode watched, Completed.
    const progress = settleStatus(
      item.manual ? { status: item.status, watched: item.watched } : applyProgress(item, a?.progress),
      item.total,
    );
    const final = shownScore(item.score, a, progress.status);
    return {
      ...item,
      ...progress,
      final,
      tierId: tierFor(final)?.id ?? null,
      tags: a?.tags ?? [],
      review: a?.review || null,
      favoriteCharacter: a?.favoriteCharacter || null,
      favoriteCharacterImage: (a?.favoriteCharacter && a.favoriteCharacterImage) || null,
      favoriteCharacterScore: a?.favoriteCharacterScore ?? null,
      bestEpisode: a?.bestEpisode ?? null,
      bestEpisodeTitle: (a?.bestEpisode && a.bestEpisodeTitle) || null,
      bestEpisodeScore: a?.bestEpisodeScore ?? null,
      topOrder: a?.topOrder ?? null,
      highlight: a?.highlight ?? false,
      quote: a?.quote || null,
      quoteBy: (a?.quote && a.quoteBy) || null,
    };
  });
}

/** A title with a score that counts: in the Top 10, the mean score and the tier chart. */
export const isRated = (i: ViewItem): boolean => i.final !== null && i.status !== 'Plan to Watch';

export interface Stats {
  total: number;
  completed: number;
  episodes: number;
  hours: number | null;
  meanScore: number | null;
  rated: number;
  /** `count` includes Plan to Watch; `started` does not (as in the genre chart). */
  topGenre: { name: string; count: number; started: number } | null;
}

export function computeStats(items: ViewItem[]): Stats {
  const rated = items.filter(isRated);
  let minutes = 0;
  let timed = 0;
  for (const i of items) {
    if (i.duration !== null && i.watched > 0) {
      minutes += i.watched * i.duration;
      timed++;
    }
  }
  // The most common genre among titles I have started, counted over every title in it (Plan to
  // Watch included), so the number matches its card and the filtered list.
  const top = genreCounts(items)[0];
  return {
    total: items.length,
    completed: items.filter((i) => i.status === 'Completed').length,
    episodes: items.reduce((sum, i) => sum + i.watched, 0),
    hours: timed > 0 ? Math.round(minutes / 60) : null,
    meanScore: rated.length ? rated.reduce((sum, i) => sum + i.final!, 0) / rated.length : null,
    rated: rated.length,
    topGenre: top
      ? {
          name: top.name,
          count: items.filter((i) => i.genres.includes(top.name)).length,
          started: items.filter((i) => i.genres.includes(top.name) && i.status !== 'Plan to Watch').length,
        }
      : null,
  };
}

const byCountThenName = (a: { name: string; count: number }, b: { name: string; count: number }): number =>
  b.count - a.count || a.name.localeCompare(b.name);

function tally(values: Iterable<string>): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort(byCountThenName);
}

/** Genres of everything I have at least started, most common first. */
export function genreCounts(items: ViewItem[]): { name: string; count: number }[] {
  return tally(items.filter((i) => i.status !== 'Plan to Watch').flatMap((i) => i.genres));
}

export function typeCounts(items: ViewItem[]): { name: string; count: number }[] {
  return tally(items.map((i) => i.type));
}

export function statusCounts(items: ViewItem[]): Record<Status, number> {
  const out = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  for (const i of items) out[i.status]++;
  return out;
}

/** Rated titles per tier, in tier order (S+ first), including empty tiers. */
export function tierCounts(items: ViewItem[]): { id: string; name: string; label: string; count: number }[] {
  const rated = items.filter(isRated);
  return TIERS.map((t) => ({ id: t.id, name: t.name, label: t.label, count: rated.filter((i) => i.tierId === t.id).length }));
}

const cmpAddedDesc = (a: ViewItem, b: ViewItem): number => (b.added ?? '').localeCompare(a.added ?? '');

/**
 * Rated titles, best first. Within one final score the manual order decides (titles I placed
 * by hand come first, in that order), then the most recently added, then the title.
 */
export function rankRated(items: ViewItem[]): ViewItem[] {
  return items
    .filter(isRated)
    .sort(
      (a, b) =>
        b.final! - a.final! ||
        (a.topOrder ?? Infinity) - (b.topOrder ?? Infinity) ||
        cmpAddedDesc(a, b) ||
        a.title.localeCompare(b.title),
    );
}

export const topRated = (items: ViewItem[], n = 10): ViewItem[] => rankRated(items).slice(0, n);

/** Shows I am part-way through, most recently added first. */
export function inProgress(items: ViewItem[], n = 18): { shown: ViewItem[]; totalWatching: number } {
  const watching = items.filter((i) => i.status === 'Watching');
  const partial = watching.filter((i) => i.watched > 0 && (i.total === null || i.watched < i.total));
  return { shown: partial.sort((a, b) => cmpAddedDesc(a, b) || a.title.localeCompare(b.title)).slice(0, n), totalWatching: watching.length };
}

export interface Activity {
  /** One entry per calendar month from the first to the last month with data. */
  months: { month: string; count: number }[];
  /** Titles added on a single bulk-import day, left out of `months` so they do not flatten the chart. */
  bulk: { date: string; count: number } | null;
}

/**
 * "Added to list per month". A bulk import (one day with a very large number of
 * additions, such as the day the list was first filled in) is reported separately.
 */
export function activityByMonth(items: ViewItem[], bulkThreshold = 50): Activity {
  const perDay = new Map<string, number>();
  for (const i of items) if (i.added) perDay.set(i.added.slice(0, 10), (perDay.get(i.added.slice(0, 10)) ?? 0) + 1);
  const biggest = [...perDay].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const bulk = biggest && biggest[1] >= bulkThreshold ? { date: biggest[0], count: biggest[1] } : null;

  const perMonth = new Map<string, number>();
  for (const i of items) {
    if (!i.added || (bulk && i.added.startsWith(bulk.date))) continue;
    const m = i.added.slice(0, 7);
    perMonth.set(m, (perMonth.get(m) ?? 0) + 1);
  }
  const keys = [...perMonth.keys()].sort();
  const months: Activity['months'] = [];
  if (keys.length > 0) {
    let [y, m] = keys[0]!.split('-').map(Number) as [number, number];
    const last = keys.at(-1)!;
    for (;;) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      months.push({ month: key, count: perMonth.get(key) ?? 0 });
      if (key >= last) break;
      if (++m > 12) {
        m = 1;
        y++;
      }
    }
  }
  return { months, bulk };
}

// ── My score against the community's ─────────────────────────────────────────

/** The community's score for an item; items built without one fall back to their MAL score. */
export const communityOf = (i: Pick<ListItem, 'community' | 'malScore' | 'malId'>): Community | null =>
  i.community !== undefined ? i.community : communityScore(i.malId, i.malScore, null);

/**
 * How many points above (+) or below (−) the community I rate a title; null when either score is
 * missing. A Plan to Watch title I already gave a score has one too.
 */
export function scoreGap(i: ViewItem): number | null {
  const c = communityOf(i);
  return i.final !== null && c ? i.final - c.score : null;
}

export interface HotTakes {
  /** Titles I rate well above the community, biggest gap first. */
  higher: ViewItem[];
  /** Titles I rate well below the community, biggest gap first. */
  lower: ViewItem[];
}

/** Where I disagree with the community most. Gaps under `min` points are not hot takes. */
export function hotTakes(items: ViewItem[], n = 5, min = 5): HotTakes {
  // Only titles I have watched (some or all of): Plan to Watch stays out of the hot takes.
  const gaps = items.filter(isRated).flatMap((i) => {
    const g = scoreGap(i);
    return g === null ? [] : [{ i, g }];
  });
  const byTitle = (a: ViewItem, b: ViewItem) => a.title.localeCompare(b.title);
  return {
    higher: gaps.filter((x) => x.g >= min).sort((a, b) => b.g - a.g || byTitle(a.i, b.i)).slice(0, n).map((x) => x.i),
    lower: gaps.filter((x) => x.g <= -min).sort((a, b) => a.g - b.g || byTitle(a.i, b.i)).slice(0, n).map((x) => x.i),
  };
}

// ── Best titles per genre ────────────────────────────────────────────────────

/**
 * My best-rated titles in each of the most common genres (most common among titles I have
 * started). Every title shows once: the genres take turns, each picking its best title still
 * free, so a strong title in five genres does not fill five cards. Genres with nothing rated are
 * left out. `count` is every title in the genre, Plan to Watch included, so it matches the list
 * the card links to.
 */
export function bestByGenre(items: ViewItem[], genres = 8, per = 3): { genre: string; count: number; items: ViewItem[] }[] {
  const free = new Set(rankRated(items)); // a Set keeps the order: best first
  const cards = genreCounts(items)
    .slice(0, genres)
    .map((g) => ({ genre: g.name, count: items.filter((i) => i.genres.includes(g.name)).length, items: [] as ViewItem[] }));
  for (let turn = 0; turn < per; turn++) {
    for (const card of cards) {
      const pick = [...free].find((i) => i.genres.includes(card.genre));
      if (!pick) continue;
      card.items.push(pick);
      free.delete(pick);
    }
  }
  return cards.filter((g) => g.items.length > 0);
}

// ── Favorite characters ──────────────────────────────────────────────────────

export interface FavoriteCharacter {
  name: string;
  image: string;
  /** My score for the character, or null while I have not given one. */
  score: number | null;
  /** Titles I picked this character for, best rated first. */
  items: ViewItem[];
}

/**
 * Every favorite character with a picture, once each (the same character picked for several
 * seasons is one entry). The ones I scored come first, highest first; the rest, and equal scores,
 * go by the best score among their titles.
 */
export function favoriteCharacters(items: ViewItem[]): FavoriteCharacter[] {
  const groups = new Map<string, FavoriteCharacter>();
  for (const i of items) {
    if (!i.favoriteCharacter || !i.favoriteCharacterImage) continue;
    const key = characterKey(i.favoriteCharacter);
    const g = groups.get(key);
    if (g) g.items.push(i);
    else groups.set(key, { name: i.favoriteCharacter.trim(), image: i.favoriteCharacterImage, score: null, items: [i] });
  }
  const best = (g: FavoriteCharacter) => g.items[0]!.final ?? -1;
  for (const g of groups.values()) {
    g.items.sort((a, b) => (b.final ?? -1) - (a.final ?? -1) || a.title.localeCompare(b.title));
    g.image = g.items[0]!.favoriteCharacterImage!;
    g.score = g.items.find((i) => i.favoriteCharacterScore !== null)?.favoriteCharacterScore ?? null;
  }
  return [...groups.values()].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || best(b) - best(a) || a.name.localeCompare(b.name));
}

/** Every title with a best episode: the episodes I scored first, highest first, then by the title's own score. */
export function bestEpisodes(items: ViewItem[]): ViewItem[] {
  return items
    .filter((i) => i.bestEpisode !== null)
    .sort(
      (a, b) =>
        (b.bestEpisodeScore ?? -1) - (a.bestEpisodeScore ?? -1) || (b.final ?? -1) - (a.final ?? -1) || a.title.localeCompare(b.title),
    );
}
