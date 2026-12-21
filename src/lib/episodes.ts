/**
 * Episode names for the "best episode" field of the admin panel, looked up in my own browser when
 * I open a title there (like the cast in characters.ts). Nothing on the public page asks for them:
 * the name I pick is saved with my notes.
 *
 * ani.zip knows them per MAL entry, so a second season gets its own names. AniList stands in when
 * it has no answer; it copies names from streaming sites, which often list the first season's
 * episodes under a sequel, so there only a list that fits the title exactly is used.
 */
const ANIZIP = 'https://api.ani.zip/mappings';
const ANILIST = 'https://graphql.anilist.co';
const QUERY = `query ($id: Int) { Media(idMal: $id, type: ANIME) { streamingEpisodes { title } } }`;

export type EpisodeNames = Map<number, string>;

const clean = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/`/g, "'").replace(/\s+/g, ' ').trim();
  return name === '' || /^episode \d+$/i.test(name) ? null : name; // "Episode 5" is not a name
};

/** Names from ani.zip's answer: { episodes: { "1": { title: { en, "x-jat" } }, "S1": a special } }. */
export function aniZipNames(body: unknown, total: number | null): EpisodeNames {
  const episodes = (body as { episodes?: Record<string, { title?: Record<string, unknown> | null } | null> } | null)?.episodes ?? {};
  const names: EpisodeNames = new Map();
  for (const [key, e] of Object.entries(episodes)) {
    const n = Number(key); // specials ("S1") are not numbers
    const name = clean(e?.title?.en) ?? clean(e?.title?.['x-jat']);
    if (Number.isInteger(n) && n >= 1 && n <= (total ?? Infinity) && name) names.set(n, name);
  }
  return new Map([...names].sort((a, b) => a[0] - b[0]));
}

/** "Episode 3 - My Song" → [3, "My Song"]; null for anything else. */
export function parseEpisode(raw: unknown): [number, string] | null {
  const m = typeof raw === 'string' ? /^\s*Episode\s+(\d+)\s*[-–:]\s*(\S.*?)\s*$/i.exec(raw) : null;
  return m ? [Number(m[1]), m[2]!] : null;
}

/** Names from AniList's list; none unless there is exactly one for every episode of the title. */
export function aniListNames(titles: unknown[], total: number | null): EpisodeNames {
  const names = new Map(titles.map(parseEpisode).filter((e): e is [number, string] => e !== null));
  const complete = total !== null && names.size === total && [...names.keys()].every((n) => n >= 1 && n <= total);
  return complete ? new Map([...names].sort((a, b) => a[0] - b[0])) : new Map();
}

/** Episode names by number, in order; empty when neither source knows them. */
export async function fetchEpisodeNames(malId: number, total: number | null, fetchImpl: typeof fetch = fetch): Promise<EpisodeNames> {
  const json = async (url: string, init: RequestInit = {}): Promise<unknown> => {
    try {
      const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(8000) });
      return res.ok ? await res.json() : null;
    } catch {
      return null; // the name can still be typed by hand
    }
  };
  const names = aniZipNames(await json(`${ANIZIP}?mal_id=${malId}`), total);
  if (names.size > 0) return names;
  const body = (await json(ANILIST, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { id: malId } }),
  })) as { data?: { Media?: { streamingEpisodes?: ({ title?: unknown } | null)[] | null } | null } } | null;
  return aniListNames((body?.data?.Media?.streamingEpisodes ?? []).map((e) => e?.title), total);
}
