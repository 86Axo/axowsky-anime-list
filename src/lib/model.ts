import { finalScore, tierFor, TIERS, TOP_TIER_ID } from '../config/rating';
import { applyProgress, characterKey, findAnnotation, indexAnnotations, settleStatus } from './annotations';
import { groupBySeries } from './series';
import { communityScore, coverColor, type Community, type CommunityFile, type CommunitySource } from './community';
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
  statuses: Record<Status, number>;
  /** Episodes still to come of the titles on the go, the number "Currently watching" names. */
  left: number;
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
  const statuses = statusCounts(items);
  return {
    statuses,
    left: watchGroups(items).going.reduce((sum, i) => sum + (episodesLeft(i) ?? 0), 0),
    total: items.length,
    completed: statuses.Completed,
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

/** The titles behind "Draw an anime": everything I rate A+ or better, with a cover to show. */
export const drawPool = (items: ViewItem[]): ViewItem[] => items.filter((i) => i.image && i.tierId !== null && ['sp', 's', 'ap'].includes(i.tierId));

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

/** What the Top 10 can be picked from: its tab, and the heading and file name of its picture. */
export type TopView = 'all' | 'series' | 'movies';
export const TOP_VIEWS: Record<TopView, { name: string; title: string; heading: string; file: string }> = {
  all: { name: 'All titles', title: 'Every title I rated', heading: 'Top 10 anime', file: 'axo86-top-10.png' },
  series: { name: 'One per series', title: 'Only the best title of each series', heading: 'Top 10 anime, one per series', file: 'axo86-top-10-series.png' },
  movies: { name: 'Movies', title: 'Movies only', heading: 'Top 10 anime movies', file: 'axo86-top-10-movies.png' },
};

/**
 * The ten best of a view. With one title per series, `among` says how many rated titles of its
 * series each one is the best of (only where there is more than one).
 */
export function topOf(items: ViewItem[], view: TopView, series: Map<string, string>, n = 10): { top: ViewItem[]; among: Map<string, number> } {
  const ranked = rankRated(items);
  if (view !== 'series') return { top: (view === 'movies' ? ranked.filter((i) => i.type === 'Movie') : ranked).slice(0, n), among: new Map() };
  const rows = groupBySeries(ranked, series).slice(0, n);
  return { top: rows.map(([best]) => best!), among: new Map(rows.filter((r) => r.length > 1).map((r) => [r[0]!.key, r.length])) };
}

/** The titles I singled out that did not make the Top 10: rated ones first, the best first. */
export function honorableMentions(items: ViewItem[]): ViewItem[] {
  const top = new Set(topRated(items));
  return items.filter((i) => i.highlight && !top.has(i)).sort((a, b) => (b.final ?? -1) - (a.final ?? -1) || a.title.localeCompare(b.title));
}

/**
 * Shows I am part-way through, for the tabs of "Currently watching". One watched episode is often
 * just a title I meant to try, so those are apart from the shows I am really following, and so are
 * the ones without a single episode seen. By default the soonest finished comes first.
 */
export function watchGroups(items: ViewItem[], order: WatchOrder = 'left'): WatchGroups {
  const watching = items.filter((i) => i.status === 'Watching');
  const open = watching.filter((i) => i.total === null || i.watched < i.total).sort(WATCH_ORDER[order]);
  const going = open.filter((i) => i.watched > 1);
  return {
    going,
    nearly: going.filter((i) => (episodesLeft(i) ?? Infinity) <= NEARLY_DONE),
    fresh: open.filter((i) => i.watched === 1),
    none: open.filter((i) => i.watched === 0),
    total: watching.length,
  };
}
export type WatchTab = 'going' | 'nearly' | 'fresh' | 'none';
export type WatchOrder = 'left' | 'community' | 'year' | 'title';
/** Minutes still to see (a usual episode where the length is not known); Infinity without an end in sight. */
const minutesLeft = (i: ViewItem): number => (i.total === null ? Infinity : episodesLeft(i)! * (i.duration ?? 24));
/** Biggest first; -1 for what is not known. */
const desc = (a: number, b: number): number => b - a;
const byTitle = (a: ViewItem, b: ViewItem): number => a.title.localeCompare(b.title);
const WATCH_ORDER: Record<WatchOrder, (a: ViewItem, b: ViewItem) => number> = {
  // With as much left in both, the longer show is the one I am further through.
  left: (a, b) => (minutesLeft(a) === minutesLeft(b) ? b.watched - a.watched : minutesLeft(a) - minutesLeft(b)) || byTitle(a, b),
  community: (a, b) => desc(communityOf(a)?.score ?? -1, communityOf(b)?.score ?? -1) || byTitle(a, b),
  year: (a, b) => desc(a.year ?? -1, b.year ?? -1) || byTitle(a, b),
  title: byTitle,
};
export interface WatchGroups extends Record<WatchTab, ViewItem[]> {
  /** Everything marked Watching. */
  total: number;
}
/** With this many episodes to go, or fewer, a show counts as nearly done. */
const NEARLY_DONE = 3;
/** Episodes still to see; null while nobody knows how many there will be. */
export const episodesLeft = (i: Pick<ViewItem, 'watched' | 'total'>): number | null => (i.total === null ? null : Math.max(0, i.total - i.watched));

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

/** How my scores compare with the community's over every title both of us rated. */
export interface GapStats {
  /** Titles with both scores. */
  rated: number;
  /** My mean distance from the community, in points; negative when I am the harsher one. */
  mean: number;
  higher: number;
  same: number;
  lower: number;
  /** The gaps in steps of five points, lowest first, empty steps included. `at` is the middle of a step. */
  steps: { at: number; count: number }[];
}
/** Half a step on either side of its middle: 20 stands for the gaps from 18 to 22. */
export const GAP_STEP = 5;

export function gapStats(items: ViewItem[]): GapStats {
  const gaps = items.filter(isRated).flatMap((i) => scoreGap(i) ?? []);
  const counts = new Map<number, number>();
  for (const g of gaps) {
    const at = Math.round(g / GAP_STEP) * GAP_STEP || 0; // no "-0"
    counts.set(at, (counts.get(at) ?? 0) + 1);
  }
  const steps: GapStats['steps'] = [];
  if (gaps.length > 0) {
    // At least ten points to each side, so that the middle is never at the very edge.
    const [from, to] = [Math.min(-2 * GAP_STEP, ...counts.keys()), Math.max(2 * GAP_STEP, ...counts.keys())];
    for (let at = from; at <= to; at += GAP_STEP) steps.push({ at, count: counts.get(at) ?? 0 });
  }
  return {
    rated: gaps.length,
    mean: gaps.length ? gaps.reduce((sum, g) => sum + g, 0) / gaps.length : 0,
    higher: gaps.filter((g) => g > 0).length,
    same: gaps.filter((g) => g === 0).length,
    lower: gaps.filter((g) => g < 0).length,
    steps,
  };
}

// ── Best titles per genre ────────────────────────────────────────────────────

/** The genres I watch most, or the ones I give the highest scores on average. */
export type GenreOrder = 'watched' | 'rated';
/** A genre with fewer rated titles than this says too little to stand among the best rated. */
const GENRE_MIN_RATED = 10;

export interface GenreBest {
  genre: string;
  /** Every title in the genre, Plan to Watch included, so it matches the list the card links to. */
  count: number;
  /** My mean score in the genre and how many titles it comes from. */
  mean: number;
  rated: number;
  /** The community's mean score of the same titles, and how far mine is from it; null without community scores. */
  them: number | null;
  gap: number | null;
  /** How those scores spread, best first: S+, S, then a letter at a time, the last one for the rest. */
  spread: { id: string; name: string; count: number }[];
  items: ViewItem[];
}

export interface GenreView {
  /** Every genre worth a card, in order. */
  cards: GenreBest[];
  /** How many of them stand on the page before the rest is asked for. */
  shown: number;
  /** The genres to compare with the community, from where I am kindest to where I am harshest. */
  gaps: GenreBest[];
  /** Whose scores `them` and the gaps are from. */
  source: CommunitySource;
}
/** Two rows of four: with the comparison as the last one, seven are left for the genres. */
const GENRE_CELLS = 8;
/** Fewer genres than this are no comparison. */
const GENRE_GAPS_MIN = 3;

/** Whether any genre has enough rated titles for the order by my mean score. */
export const canRankGenres = (items: ViewItem[]): boolean => genreCounts(items.filter(isRated)).some((g) => g.count >= GENRE_MIN_RATED);

function genreSpread(rated: ViewItem[]): GenreBest['spread'] {
  const out: GenreBest['spread'] = [];
  for (const t of tierCounts(rated)) {
    const letter = t.name[0]!;
    // S+ stands alone; A+ and A are one band, and everything under D is the last one.
    const name = t.id === TOP_TIER_ID ? t.name : letter > 'D' && letter !== 'S' ? 'E or lower' : letter;
    const band = out.find((b) => b.name === name);
    if (band) Object.assign(band, { id: name.length === 1 ? t.id : band.id, count: band.count + t.count });
    else out.push({ id: t.id, name, count: t.count });
  }
  return out.filter((b) => b.count > 0);
}

const meanOf = (list: number[]): number => (list.length ? list.reduce((sum, n) => sum + n, 0) / list.length : 0);
const oneDecimal = (n: number): number => Math.round(n * 10) / 10;

/**
 * My best-rated titles in each genre: the most common genres among the titles I have started come
 * first, or the ones with my highest mean score. Every title shows once: the genres take turns,
 * each picking its best title still free, so a strong title in five genres does not fill five
 * cards. The genres on the page at the start pick before the rest, so showing the rest changes
 * nothing on their cards. Genres with nothing rated are left out, and so are those with few rated
 * titles, unless they are among the most common.
 */
export function bestByGenre(items: ViewItem[], order: GenreOrder = 'watched', per = 3): GenreView {
  const free = new Set(rankRated(items)); // a Set keeps the order: best first
  let cards: GenreBest[] = genreCounts(items).map(({ name }) => {
    const all = items.filter((i) => i.genres.includes(name));
    const rated = all.filter(isRated);
    const both = rated.filter((i) => communityOf(i) !== null);
    const them = both.length ? meanOf(both.map((i) => communityOf(i)!.score)) : null;
    return {
      genre: name,
      count: all.length,
      mean: meanOf(rated.map((i) => i.final!)),
      rated: rated.length,
      them,
      // From the rounded means, so that it is the difference of the two numbers a reader sees.
      gap: them === null ? null : oneDecimal(oneDecimal(meanOf(both.map((i) => i.final!))) - oneDecimal(them)),
      spread: genreSpread(rated),
      items: [],
    };
  });
  const enough = cards.filter((g) => g.rated >= GENRE_MIN_RATED);
  const compared = enough.filter((g) => g.gap !== null).sort((a, b) => b.gap! - a.gap! || a.genre.localeCompare(b.genre));
  const gaps = compared.length < GENRE_GAPS_MIN ? [] : compared;
  const first = GENRE_CELLS - (gaps.length > 0 ? 1 : 0);
  cards = order === 'rated' ? enough.sort((a, b) => b.mean - a.mean) : cards.filter((g, n) => n < first || g.rated >= GENRE_MIN_RATED);
  const deal = (group: GenreBest[]): GenreBest[] => {
    for (let turn = 0; turn < per; turn++) {
      for (const card of group) {
        const pick = [...free].find((i) => i.genres.includes(card.genre));
        if (!pick) continue;
        card.items.push(pick);
        free.delete(pick);
      }
    }
    return group.filter((g) => g.items.length > 0);
  };
  const start = deal(cards.slice(0, first));
  const source = items.some((i) => communityOf(i)?.source === 'anilist') ? 'anilist' : 'mal';
  return { cards: [...start, ...deal(cards.slice(first))], shown: start.length, gaps, source };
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

/** The orders for the characters without a score: by their best title, by how many titles I picked them for, by name. */
export type CharacterOrder = 'rated' | 'titles' | 'name';

/** The characters without a score. They come in the order of `favoriteCharacters`, which also settles a tie. */
export function unscoredCharacters(chars: FavoriteCharacter[], order: CharacterOrder = 'rated'): FavoriteCharacter[] {
  const rest = chars.filter((c) => c.score === null);
  if (order === 'titles') rest.sort((a, b) => b.items.length - a.items.length);
  if (order === 'name') rest.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return rest;
}

/** Where in its season an episode lies. */
export type SeasonPlace = 'first' | 'early' | 'middle' | 'late' | 'finale';
export const SEASON_PLACES: SeasonPlace[] = ['first', 'early', 'middle', 'late', 'finale'];

/** The place of a title's best episode, or null while the length of the season is not known. */
export function seasonPlace({ bestEpisode: ep, total }: Pick<ViewItem, 'bestEpisode' | 'total'>): SeasonPlace | null {
  if (ep === null || total === null || total < 2 || ep > total) return null;
  if (ep === 1) return 'first';
  if (ep === total) return 'finale';
  const at = (ep - 1) / (total - 1);
  return at <= 1 / 3 ? 'early' : at < 2 / 3 ? 'middle' : 'late';
}

/** The titles with a best episode by its place in the season, in the order given. */
export function episodesByPlace(items: ViewItem[]): Record<SeasonPlace, ViewItem[]> {
  const out: Record<SeasonPlace, ViewItem[]> = { first: [], early: [], middle: [], late: [], finale: [] };
  for (const i of items) {
    const place = seasonPlace(i);
    if (place) out[place].push(i);
  }
  return out;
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
