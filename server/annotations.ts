import { characterKey, isEmptyAnnotation, LIMITS, sanitizeAnnotation } from '../src/lib/annotations';
import type { Annotation, AnnotationMap } from '../src/lib/types';

interface Row {
  key: string;
  refined_score: number | null;
  /** 1 = no score. Missing (undefined) until migration 0009 has run. */
  no_score?: number | null;
  review: string | null;
  tags: string;
  favorite_character: string | null;
  favorite_character_image: string | null;
  top_order: number | null;
  /** The highlight flag. The column keeps its first name; any non-empty value means "highlighted". */
  distinction: string | null;
  /** Missing (undefined) until migration 0007 has run. */
  quote?: string | null;
  quote_by?: string | null;
  /** JSON (see Progress). Missing until migration 0008 has run. */
  progress?: string | null;
  /** Missing until migration 0010 has run. */
  best_episode?: number | null;
  best_episode_title?: string | null;
  /** Missing until migration 0011 has run. */
  favorite_character_score?: number | null;
  best_episode_score?: number | null;
  /** JSON array of the title's other keys. */
  aliases: string | null;
  updated_at: string;
}

const parseJson = (cell: string | null | undefined): unknown => {
  if (!cell) return null;
  try {
    return JSON.parse(cell);
  } catch {
    return null; // a corrupt cell reads as "no change"
  }
};

const parseList = (cell: string | null): unknown => {
  if (!cell) return [];
  try {
    return JSON.parse(cell);
  } catch {
    return []; // a corrupt cell reads as "none"
  }
};

function fromRow(row: Row): Annotation {
  return sanitizeAnnotation({
    refinedScore: row.refined_score,
    noScore: row.no_score === 1,
    review: row.review,
    tags: parseList(row.tags),
    favoriteCharacter: row.favorite_character,
    favoriteCharacterImage: row.favorite_character_image,
    favoriteCharacterScore: row.favorite_character_score ?? null,
    bestEpisode: row.best_episode ?? null,
    bestEpisodeTitle: row.best_episode_title ?? null,
    bestEpisodeScore: row.best_episode_score ?? null,
    topOrder: row.top_order,
    highlight: row.distinction !== null && row.distinction !== '',
    quote: row.quote ?? null,
    quoteBy: row.quote_by ?? null,
    progress: parseJson(row.progress),
    aliases: parseList(row.aliases),
    updatedAt: row.updated_at,
  });
}

export async function listAnnotations(db: D1Database): Promise<AnnotationMap> {
  const { results } = await db.prepare('SELECT * FROM annotations ORDER BY key').all<Row>();
  const out: AnnotationMap = {};
  for (const row of results) out[row.key] = fromRow(row);
  return out;
}

/** The notes under this key belong to a different title. */
export class AnnotationConflictError extends Error {}

/** The notes changed since the panel loaded them. Carries what is stored now. */
export class AnnotationChangedError extends Error {
  constructor(readonly current: Annotation | null) {
    super('These notes were changed somewhere else since this page was opened.');
  }
}

export interface SavedAnnotation {
  annotation: Annotation | null;
  /** The keys of other titles that got the character's score with this save (and its `updatedAt`). */
  also: string[];
}

/**
 * Insert or replace one annotation. An empty annotation deletes the row.
 *
 * Three guards keep my notes from being lost:
 * - A save is refused when the row under this key belongs to a different OglądajAnime
 *   title (its aliases name another `oa:` slug). That can only happen after a sync has
 *   matched a second title to the same MAL id; the admin panel then saves elsewhere.
 * - Aliases are only ever added, never dropped, so a title can always be found again.
 * - `baseUpdatedAt` is the `updatedAt` of the notes the body was edited from (null or missing: there
 *   were none). A save is refused when the stored notes are not that version, so neither an old tab
 *   nor a body that does not know of them can overwrite or delete them.
 *
 * The character picture comes from the admin panel (it looks the character up on AniList
 * in the browser). sanitizeAnnotation only lets through https URLs on the known image hosts.
 * When a save carries no picture and the name did not change, the stored picture is kept.
 *
 * A character has one score, whichever titles they are picked for: it is written to all of them.
 */
export async function saveAnnotation(db: D1Database, key: string, input: unknown): Promise<SavedAnnotation> {
  const a = sanitizeAnnotation(input);
  const previous = await db.prepare('SELECT * FROM annotations WHERE key = ?').bind(key).first<Row>();

  if (previous) {
    const before = sanitizeAnnotation({ aliases: parseList(previous.aliases) }).aliases;
    const theirOa = [key, ...before].filter((k) => k.startsWith('oa:'));
    const ourOa = [key, ...a.aliases].filter((k) => k.startsWith('oa:'));
    if (theirOa.length > 0 && ourOa.length > 0 && !ourOa.some((k) => theirOa.includes(k))) {
      throw new AnnotationConflictError(`The notes under ${key} belong to another title.`);
    }
    a.aliases = [...new Set([...before, ...a.aliases])].filter((k) => k !== key).slice(0, LIMITS.aliases);
  } else {
    a.aliases = a.aliases.filter((k) => k !== key);
  }
  const base = (input as { baseUpdatedAt?: unknown } | null)?.baseUpdatedAt;
  const version = previous?.updated_at ?? null;
  if ((base ?? null) !== version) throw new AnnotationChangedError(previous ? fromRow(previous) : null);
  // Another save can come between the look above and the write below. So the write itself names the
  // version it replaces, and changes nothing when that one is gone.
  const overtaken = async (): Promise<never> => {
    const now = await db.prepare('SELECT * FROM annotations WHERE key = ?').bind(key).first<Row>();
    throw new AnnotationChangedError(now ? fromRow(now) : null);
  };

  if (isEmptyAnnotation(a)) {
    const gone = await db.prepare('DELETE FROM annotations WHERE key = ? AND updated_at IS ?').bind(key, version).run();
    if (previous && gone.meta.changes === 0) await overtaken();
    return { annotation: null, also: [] };
  }
  if (a.favoriteCharacter && !a.favoriteCharacterImage) {
    if (previous?.favorite_character === a.favoriteCharacter && previous.favorite_character_image) {
      a.favoriteCharacterImage = previous.favorite_character_image;
    }
  }
  const updatedAt = new Date().toISOString();
  const save = db
    .prepare(
      `INSERT INTO annotations (key, refined_score, review, tags, favorite_character, favorite_character_image, top_order, distinction, quote, quote_by, progress, aliases, updated_at, no_score, best_episode, best_episode_title, favorite_character_score, best_episode_score)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
       ON CONFLICT (key) DO UPDATE SET
         refined_score = excluded.refined_score,
         no_score = excluded.no_score,
         review = excluded.review,
         tags = excluded.tags,
         favorite_character = excluded.favorite_character,
         favorite_character_image = excluded.favorite_character_image,
         favorite_character_score = excluded.favorite_character_score,
         best_episode_score = excluded.best_episode_score,
         best_episode = excluded.best_episode,
         best_episode_title = excluded.best_episode_title,
         top_order = excluded.top_order,
         distinction = excluded.distinction,
         quote = excluded.quote,
         quote_by = excluded.quote_by,
         progress = excluded.progress,
         aliases = excluded.aliases,
         updated_at = excluded.updated_at
       WHERE annotations.updated_at IS ?19`,
    )
    .bind(
      key,
      a.refinedScore,
      a.review,
      JSON.stringify(a.tags),
      a.favoriteCharacter,
      a.favoriteCharacterImage,
      a.topOrder,
      a.highlight ? '1' : null,
      a.quote,
      a.quoteBy,
      a.progress ? JSON.stringify(a.progress) : null,
      a.aliases.length > 0 ? JSON.stringify(a.aliases) : null,
      updatedAt,
      a.noScore ? 1 : 0,
      a.bestEpisode,
      a.bestEpisodeTitle,
      a.favoriteCharacterScore,
      a.bestEpisodeScore,
      version,
    );
  // All or nothing, so the character's score can never differ between titles.
  const also = await scoredElsewhere(db, key, a);
  const share = db.prepare(
    `UPDATE annotations SET favorite_character_score = ?1, updated_at = ?2
     WHERE key = ?3 AND EXISTS (SELECT 1 FROM annotations WHERE key = ?4 AND updated_at = ?2)`,
  );
  const [saved] = await db.batch([save, ...also.map((k) => share.bind(a.favoriteCharacterScore, updatedAt, k, key))]);
  if (saved!.meta.changes === 0) await overtaken();
  return { annotation: { ...a, updatedAt }, also };
}

/** The other titles with this character that have another score for it. */
async function scoredElsewhere(db: D1Database, key: string, a: Annotation): Promise<string[]> {
  if (!a.favoriteCharacter) return [];
  const { results } = await db
    .prepare('SELECT key, favorite_character, favorite_character_score FROM annotations WHERE favorite_character IS NOT NULL AND key <> ?')
    .bind(key)
    .all<Pick<Row, 'key' | 'favorite_character' | 'favorite_character_score'>>();
  const who = characterKey(a.favoriteCharacter);
  return results
    .filter((r) => characterKey(r.favorite_character!) === who && (r.favorite_character_score ?? null) !== a.favoriteCharacterScore)
    .map((r) => r.key);
}

export async function deleteAnnotation(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM annotations WHERE key = ?').bind(key).run();
}
