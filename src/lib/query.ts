import { STATUSES, type Status } from './types';
import { communityOf, isRated, scoreGap, type ViewItem } from './model';

/** `gap` is how far my score is above the community's. */
export type SortKey = 'score' | 'title' | 'community' | 'gap';
export type SortDir = 'asc' | 'desc';
export type ViewMode = 'list' | 'grid' | 'tiers';
export const VIEW_MODES: readonly ViewMode[] = ['list', 'grid', 'tiers'];

/** Filter / sort / view state of the full list. Mirrors the URL query string. */
export interface ListState {
  /** `all` or a status slug such as `plan-to-watch`. */
  status: string;
  q: string;
  genre: string;
  type: string;
  /** Tier id, `none` for unrated, `highlighted` for titles I singled out, or empty for any. */
  tier: string;
  sort: SortKey;
  dir: SortDir;
  view: ViewMode;
  /** List view only: the seasons of a series in one row. */
  group: boolean;
}

/** Rows rendered per step; more are added as the reader scrolls. */
export const PAGE_SIZE = 60;

export const SORT_KEYS: readonly SortKey[] = ['score', 'title', 'community', 'gap'];
export const DEFAULT_DIR: Record<SortKey, SortDir> = { score: 'desc', title: 'asc', community: 'desc', gap: 'desc' };

export const DEFAULT_STATE: ListState = {
  status: 'all',
  q: '',
  genre: '',
  type: '',
  tier: '',
  sort: 'score',
  dir: 'desc',
  view: 'list',
  group: false,
};

export const statusSlug = (s: Status): string => s.toLowerCase().replace(/ /g, '-');
export const STATUS_BY_SLUG: Record<string, Status> = Object.fromEntries(STATUSES.map((s) => [statusSlug(s), s]));

export function parseState(params: URLSearchParams): ListState {
  // Links from before the community column said "mal".
  const sortParam = params.get('sort') ?? '';
  const sortRaw = sortParam === 'mal' ? 'community' : sortParam;
  const sort = (SORT_KEYS as readonly string[]).includes(sortRaw) ? (sortRaw as SortKey) : DEFAULT_STATE.sort;
  const dirRaw = params.get('dir');
  const status = params.get('status') ?? 'all';
  return {
    status: status in STATUS_BY_SLUG ? status : 'all',
    q: (params.get('q') ?? '').slice(0, 100),
    genre: params.get('genre') ?? '',
    type: params.get('type') ?? '',
    tier: params.get('tier') ?? '',
    sort,
    dir: dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : DEFAULT_DIR[sort],
    view: (VIEW_MODES as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as ViewMode) : 'list',
    group: params.get('group') === '1',
  };
}

/** Query string for a state; defaults are left out so the plain URL stays clean. */
export function stateToQuery(state: ListState): string {
  const p = new URLSearchParams();
  if (state.status !== 'all') p.set('status', state.status);
  if (state.q.trim()) p.set('q', state.q.trim());
  if (state.genre) p.set('genre', state.genre);
  if (state.type) p.set('type', state.type);
  if (state.tier) p.set('tier', state.tier);
  if (state.sort !== DEFAULT_STATE.sort) p.set('sort', state.sort);
  if (state.dir !== DEFAULT_DIR[state.sort]) p.set('dir', state.dir);
  if (state.view !== 'list') p.set('view', state.view);
  if (state.group) p.set('group', '1');
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const isDefaultFilter = (s: ListState): boolean =>
  s.status === 'all' && !s.q.trim() && !s.genre && !s.type && !s.tier;

/**
 * Lower case, no accents, and punctuation as spaces, so "Eighty-Six", "eighty six" and
 * "86: Eighty Six" find each other. Runs of spaces become one.
 */
const fold = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\n]+/gu, ' ');

const searchText = (item: ViewItem): string => fold([item.title, item.titleEn ?? '', item.studio ?? '', ...item.tags].join(' \n '));

function matchesSearch(item: ViewItem, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const hay = searchText(item);
  return tokens.every((t) => hay.includes(t));
}

/**
 * Edit distance between two words, counting a swap of two neighbouring letters as one edit
 * ("atack" → "attack" is 1, "titna" → "titan" is 1). Gives up early once it is past `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      row.push(d);
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length]!;
}

/** Typos allowed in a search word: none up to 3 letters, one up to 7, two from 8. */
const typosAllowed = (word: string): number => (word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0);

/**
 * Each search word is in the title, or a word of it is within a typo or two ("atack on titan"
 * finds "Attack on Titan"); a word still being typed is compared with the start of the longer one.
 */
function matchesClosely(item: ViewItem, tokens: string[]): boolean {
  const hay = searchText(item);
  const words = hay.split(/\s+/).filter(Boolean);
  return tokens.every((t) => {
    if (hay.includes(t)) return true;
    const max = typosAllowed(t);
    if (max === 0) return false;
    return words.some(
      (w) => editDistance(t, w, max) <= max || (w.length > t.length + max && editDistance(t, w.slice(0, t.length), max) <= max),
    );
  });
}

/** Items without a value always sort last, whichever direction is chosen. */
function compareNullable(a: number | string | null, b: number | string | null, dir: SortDir): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const c = typeof a === 'string' ? a.localeCompare(b as string) : a - (b as number);
  return dir === 'asc' ? c : -c;
}

export function applyState(items: ViewItem[], state: ListState): ViewItem[] {
  return searchList(items, state).items;
}

/**
 * The titles to show, filtered and sorted. When no title on the whole list matches the search
 * exactly, close matches are shown instead (`close: true`), so a typo still finds its title.
 */
export function searchList(items: ViewItem[], state: ListState): { items: ViewItem[]; close: boolean } {
  const status = STATUS_BY_SLUG[state.status];
  const tokens = fold(state.q).split(/\s+/).filter(Boolean);
  // Decided over the whole list, so every status tab agrees on exact or close.
  const close = tokens.length > 0 && !items.some((i) => matchesSearch(i, tokens));
  const search = close ? matchesClosely : matchesSearch;
  const filtered = items.filter(
    (i) =>
      (!status || i.status === status) &&
      (!state.genre || i.genres.includes(state.genre)) &&
      (!state.type || i.type === state.type) &&
      (!state.tier ||
        (state.tier === 'none' ? i.tierId === null : state.tier === 'highlighted' ? i.highlight : i.tierId === state.tier)) &&
      search(i, tokens),
  );
  const byTitle = (a: ViewItem, b: ViewItem) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
  const cmp: Record<SortKey, (a: ViewItem, b: ViewItem) => number> = {
    score: (a, b) => compareNullable(a.final, b.final, state.dir),
    title: (a, b) => (state.dir === 'asc' ? byTitle(a, b) : byTitle(b, a)),
    community: (a, b) => compareNullable(communityOf(a)?.score ?? null, communityOf(b)?.score ?? null, state.dir),
    gap: (a, b) => compareNullable(isRated(a) ? scoreGap(a) : null, isRated(b) ? scoreGap(b) : null, state.dir),
  };
  return { items: filtered.sort((a, b) => cmp[state.sort](a, b) || byTitle(a, b)), close };
}
