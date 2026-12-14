import { SITE } from '../config/site';
import { sanitizeAnnotationMap } from './annotations';
import { sanitizeEntries, type ManualEntry } from './entries';
import type { AnnotationMap } from './types';

const cache = new Map<string, Promise<unknown>>();
/** GET a JSON field from the live read-only API (once per build), or undefined on any failure. */
function fromLiveApi(path: string, field: string): Promise<unknown> {
  const key = `${path}#${field}`;
  if (!cache.has(key)) cache.set(key, fetchLive(path, field));
  return cache.get(key)!;
}
async function fetchLive(path: string, field: string): Promise<unknown> {
  if (import.meta.env.DEV || process.env.BAKE_ANNOTATIONS === '0') return undefined;
  try {
    const res = await fetch(new URL(path, SITE.url), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return undefined;
    return ((await res.json()) as Record<string, unknown>)[field];
  } catch {
    return undefined;
  }
}

/**
 * Annotations as they are at build time, read from the live read-only API.
 * Baking them in means the first paint already shows refined scores and notes;
 * the browser then re-checks the API and patches anything newer.
 * Any failure (first deploy, offline build) just means "no annotations yet".
 */
export async function loadBakedAnnotations(): Promise<AnnotationMap> {
  return sanitizeAnnotationMap(await fromLiveApi('/api/annotations', 'annotations'));
}

/**
 * The day (YYYY-MM-DD) of my newest note or hand-added title, or null if there are none.
 * Notes carry the time they were saved; hand-added titles the time they were added.
 */
export async function loadNotesUpdated(): Promise<string | null> {
  const notes = await fromLiveApi('/api/annotations', 'annotations');
  const dates: string[] = [];
  if (notes && typeof notes === 'object') {
    for (const a of Object.values(notes as Record<string, { updatedAt?: unknown }>)) {
      if (typeof a?.updatedAt === 'string') dates.push(a.updatedAt);
    }
  }
  for (const e of await loadBakedEntries()) dates.push(e.added);
  const days = dates.map((d) => d.slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return days.length ? days.sort().at(-1)! : null;
}

/** Titles I added by hand, as they are at build time. Same rules as the annotations. */
export async function loadBakedEntries(): Promise<ManualEntry[]> {
  return sanitizeEntries(await fromLiveApi('/api/entries', 'entries'));
}
