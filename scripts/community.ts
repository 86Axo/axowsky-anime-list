/**
 * Community scores for comparing my ratings with everyone else's, each cover's main color
 * (AniList provides it; the Top 10 podium tints its steps with it), which titles are seasons
 * of one series (for "Group seasons" in the list), and when the next episodes of a show that is
 * still coming out are due (for "Currently watching").
 *
 *   npm run community            refresh when the file is older than a week or new titles appeared
 *   npm run community -- --force refresh now
 *
 * MyAnimeList scores come from Jikan and stay empty while Jikan is down. Until then the page
 * compares against AniList's community score instead: it is on the same 1–100 scale as mine,
 * and every AniList entry carries its MAL id. Eight small requests cover the whole list.
 * If AniList cannot be reached, or answers with far less than before or with values that cannot be
 * right, the previous file is kept and the run still succeeds.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnimeEntry } from '../src/lib/types';
import type { CommunityFile } from '../src/lib/community';
import { joinSeries } from '../src/lib/series';
import { SITE } from '../src/config/site';
import { AniListClient } from './lib/anilist';
import { communityProblems, shrunk } from './lib/check';

const DATA = join(import.meta.dirname, '..', 'data');
const PATH = join(DATA, 'community.json');
const REFRESH_DAYS = 7;
const FORCE = process.argv.includes('--force');

const dataset = JSON.parse(readFileSync(join(DATA, 'anime.json'), 'utf8')) as { entries: AnimeEntry[] };
let previous: CommunityFile | null = null;
try {
  previous = JSON.parse(readFileSync(PATH, 'utf8')) as CommunityFile;
} catch {
  /* first run */
}

/**
 * Titles I added by hand live in the database, not in anime.json. Their MAL ids come from the
 * public list API (one GET), else from the daily backup in data/backup/entries.json.
 */
async function handAddedIds(): Promise<number[]> {
  const pick = (raw: unknown): number[] =>
    Array.isArray(raw) ? raw.flatMap((e) => (e && typeof e === 'object' && Number.isInteger((e as { malId?: unknown }).malId) ? [(e as { malId: number }).malId] : [])) : [];
  try {
    const res = await fetch(new URL('/api/entries', SITE.url), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (res.ok) return pick(((await res.json()) as { entries?: unknown }).entries);
  } catch (err) {
    console.warn(`Could not read the hand-added titles from the site (${(err as Error).message}); using the backup.`);
  }
  try {
    return pick(JSON.parse(readFileSync(join(DATA, 'backup', 'entries.json'), 'utf8')));
  } catch {
    return [];
  }
}

const ids = [...new Set([...dataset.entries.flatMap((e) => (e.mal ? [e.mal.id] : [])), ...(await handAddedIds())])].sort((a, b) => a - b);
const today = new Date().toISOString().slice(0, 10);
const age = previous ? (Date.parse(today) - Date.parse(previous.updated)) / 86_400_000 : Infinity;
const known = new Set(Object.keys(previous?.checked ?? {}).map(Number));
const missing = ids.filter((id) => !known.has(id));

if (!FORCE && age < REFRESH_DAYS && missing.length === 0 && previous?.series && previous.airs) {
  console.log(`Community scores are ${Math.round(age)} days old and cover every title; nothing to do.`);
  process.exit(0);
}

try {
  const client = new AniListClient();
  const scores: Record<string, number> = {};
  const colors: Record<string, string> = {};
  const airs: Record<string, [number, number][]> = {};
  const links: [number, number][] = [];
  for (let i = 0; i < ids.length; i += 50) {
    for (const [id, r] of await client.communityScores(ids.slice(i, i + 50))) {
      // A score that cannot be right: the one known before stays.
      const score = r.score === undefined ? previous?.scores[String(id)] : r.score;
      if (score) scores[String(id)] = score;
      if (r.color) colors[String(id)] = r.color;
      if (r.airs.length > 0) airs[String(id)] = r.airs;
      for (const other of r.related) links.push([id, other]);
    }
  }
  const file: CommunityFile = {
    updated: today,
    source: 'anilist',
    scores,
    colors,
    series: joinSeries(links, ids),
    airs,
    // Every id asked about, so a title AniList has no score for is not asked again every day.
    checked: Object.fromEntries(ids.map((id) => [String(id), true])),
  };
  const before = Object.keys(previous?.scores ?? {}).filter((id) => file.checked[id]).length;
  if (shrunk(Object.keys(scores).length, before)) throw new Error(`only ${Object.keys(scores).length} scores came back, there were ${before}`);
  const problems = communityProblems(file);
  if (problems.length > 0) throw new Error(`values that cannot be right: ${problems.slice(0, 5).join('; ')}`);
  writeFileSync(PATH, JSON.stringify(file, null, 2) + '\n');
  console.log(`Community scores: ${Object.keys(scores).length} of ${ids.length} titles (AniList, ${client.requests} requests).`);
} catch (err) {
  console.warn(`The community scores were not refreshed (${(err as Error).message}); keeping the previous ones.`);
}
