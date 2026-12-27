import { readFileSync } from 'node:fs';
import { SITE } from '../config/site';
import { sanitizeAnnotationMap } from './annotations';
import { sanitizeEntries, type ManualEntry } from './entries';
import type { AnnotationMap } from './types';

type Field = 'annotations' | 'entries';

/** GET one field of a JSON file on the live site. Throws when it cannot be read. */
async function fromSite(path: string, field: Field): Promise<object> {
  const res = await fetch(new URL(path, SITE.url), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const value = ((await res.json()) as Record<string, unknown>)[field];
  if (!value || typeof value !== 'object') throw new Error(`no ${field}`);
  return value;
}

/**
 * Where my notes are read from, in this order. The database can be down, or its free daily limit
 * used up, while the site is built. The page that is live now is a plain file and still there: it
 * holds the notes of the last build, at most a quarter of an hour old. After it comes the daily
 * copy in the repository.
 */
const SOURCES: { name: string; tries: number; read: (field: Field) => Promise<object> }[] = [
  { name: 'the database', tries: 3, read: (field) => fromSite(`/api/${field}`, field) },
  { name: 'the live page', tries: 2, read: (field) => fromSite('/data.json', field) },
  { name: 'the backup in the repository', tries: 1, read: async (field) => JSON.parse(readFileSync(`data/backup/${field}.json`, 'utf8')) as object },
];

/**
 * My notes or hand-added titles, from the first source that has any. An empty answer counts only
 * when no source has more. With no answer at all this throws, and so does the build: the site
 * stays as it is instead of being published without my notes.
 */
export async function readNotes(field: Field, sources = SOURCES, pause = 2000): Promise<object> {
  let empty: object | null = null;
  for (const [i, { name, tries, read }] of sources.entries()) {
    for (let n = 1; n <= tries; n++) {
      if (n > 1) await new Promise((ok) => setTimeout(ok, pause));
      try {
        const value = await read(field);
        if (Object.keys(value).length > 0) {
          if (i > 0) console.warn(`::warning::Built with the ${field} from ${name}, because the database did not give any.`);
          return value;
        }
        empty ??= value;
        break;
      } catch (err) {
        console.warn(`  ${field} from ${name}, try ${n}: ${(err as Error).message}`);
      }
    }
  }
  if (empty) return empty;
  throw new Error(`The ${field} could not be read from anywhere, so the site is not built without them.`);
}

const cache = new Map<Field, Promise<unknown>>();
/** Read once per build. Nothing in development and in the tests (`BAKE_ANNOTATIONS=0`). */
function notes(field: Field): Promise<unknown> {
  if (import.meta.env.DEV || process.env.BAKE_ANNOTATIONS === '0') return Promise.resolve(undefined);
  if (!cache.has(field)) cache.set(field, readNotes(field));
  return cache.get(field)!;
}

/**
 * Annotations as they are at build time. Baking them in means the first paint already shows
 * refined scores and notes; the browser then re-checks the API and patches anything newer.
 */
export async function loadBakedAnnotations(): Promise<AnnotationMap> {
  return sanitizeAnnotationMap(await notes('annotations'));
}

/**
 * The day (YYYY-MM-DD) of my newest note or hand-added title, or null if there are none.
 * Notes carry the time they were saved; hand-added titles the time they were added.
 */
export async function loadNotesUpdated(): Promise<string | null> {
  const annotations = await notes('annotations');
  const dates: string[] = [];
  if (annotations && typeof annotations === 'object') {
    for (const a of Object.values(annotations as Record<string, { updatedAt?: unknown }>)) {
      if (typeof a?.updatedAt === 'string') dates.push(a.updatedAt);
    }
  }
  for (const e of await loadBakedEntries()) dates.push(e.added);
  const days = dates.map((d) => d.slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return days.length ? days.sort().at(-1)! : null;
}

/** Titles I added by hand, as they are at build time. Same rules as the annotations. */
export async function loadBakedEntries(): Promise<ManualEntry[]> {
  return sanitizeEntries(await notes('entries'));
}
