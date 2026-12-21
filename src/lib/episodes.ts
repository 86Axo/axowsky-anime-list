/**
 * Episode names for the "best episode" field of the admin panel, from AniList (asked by MAL id,
 * in my own browser, like the cast in characters.ts). They are only suggestions: AniList copies
 * them from streaming sites, which sometimes list the first season's episodes under a sequel.
 */
const ENDPOINT = 'https://graphql.anilist.co';
const QUERY = `query ($id: Int) { Media(idMal: $id, type: ANIME) { streamingEpisodes { title } } }`;

/** "Episode 3 - My Song" → [3, "My Song"]; null for anything else. */
export function parseEpisode(raw: unknown): [number, string] | null {
  const m = typeof raw === 'string' ? /^\s*Episode\s+(\d+)\s*[-–:]\s*(\S.*?)\s*$/i.exec(raw) : null;
  return m ? [Number(m[1]), m[2]!] : null;
}

/**
 * Names by episode number. Empty unless there is exactly one for every episode of the title: a
 * list of another length belongs to another season, and its names would be wrong.
 */
export function episodeNames(titles: unknown[], total: number | null): Map<number, string> {
  const names = new Map(titles.map(parseEpisode).filter((e): e is [number, string] => e !== null));
  const complete = total !== null && names.size === total && [...names.keys()].every((n) => n >= 1 && n <= total);
  return complete ? names : new Map();
}

export async function fetchEpisodeNames(malId: number, total: number | null, fetchImpl: typeof fetch = fetch): Promise<Map<number, string>> {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { id: malId } }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return new Map();
  const body = (await res.json()) as { data?: { Media?: { streamingEpisodes?: ({ title?: unknown } | null)[] | null } | null } };
  return episodeNames((body.data?.Media?.streamingEpisodes ?? []).map((e) => e?.title), total);
}
