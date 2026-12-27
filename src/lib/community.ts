/**
 * The community's score for a title, to set my own rating against.
 *
 * MyAnimeList's score (from Jikan, 1–10 with decimals) is used whenever it is known, ×10 so it
 * sits on my 1–100 scale. While Jikan is down there is none, and AniList's community score
 * (already 0–100) stands in for it; `data/community.json` holds those, refreshed weekly by
 * `npm run community`.
 */
import type { SeriesMap } from './series';

export type CommunitySource = 'mal' | 'anilist';

export interface Community {
  /** 1–100. */
  score: number;
  source: CommunitySource;
}

/** MAL id → the episodes still to come out, soonest first: `[number, unix seconds]`. */
export type AirDates = Record<string, number[][]>;

export interface CommunityFile {
  /** `YYYY-MM-DD` of the last refresh. */
  updated: string;
  source: 'anilist';
  /** MAL id → AniList community score (0–100). */
  scores: Record<string, number>;
  /** MAL id → the cover's main color as AniList gives it (#rrggbb). */
  colors?: Record<string, string>;
  /** MAL id → its series, for titles with other seasons on my list (see series.ts). */
  series?: SeriesMap;
  /** MAL id → the episodes that were still to come out at the refresh. */
  airs?: AirDates;
  /** Every MAL id asked about, including those AniList has no score for. */
  checked: Record<string, true>;
}

export const COMMUNITY_NAME: Record<CommunitySource, string> = { mal: 'MyAnimeList', anilist: 'AniList' };

/** MAL score when known, else the AniList score from the file, else null. */
export function communityScore(malId: number | null, malScore: number | null, file: CommunityFile | null | undefined): Community | null {
  if (malScore !== null && Number.isFinite(malScore) && malScore > 0) return { score: Math.round(malScore * 10), source: 'mal' };
  if (malId === null || !file) return null;
  const s = file.scores[String(malId)];
  return typeof s === 'number' && s > 0 ? { score: Math.round(s), source: 'anilist' } : null;
}

/** The main color of a title's cover (`#rrggbb`), when AniList knows it. */
export function coverColor(malId: number | null, file: CommunityFile | null | undefined): string | null {
  if (malId === null || !file?.colors) return null;
  const c = file.colors[String(malId)];
  return typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c) ? c : null;
}
