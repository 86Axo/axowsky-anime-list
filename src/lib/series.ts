/**
 * Seasons, films and specials of one series, for "Group seasons" in the full list.
 *
 * AniList knows how titles are related (prequel, sequel, side story…). The weekly refresh
 * (`npm run community`) follows those links and stores one number per series in
 * `data/community.json`; the page only has to look it up.
 */
import type { ListItem, ViewItem } from './model';

/** MAL id → the lowest MAL id of its series. Only titles with company on my list are in it. */
export type SeriesMap = Record<string, number>;

/**
 * Join titles that are linked, directly or through titles that are not on my list (season 1 and 3
 * meet through season 2).
 */
export function joinSeries(links: Iterable<readonly [number, number]>, listed: Iterable<number>): SeriesMap {
  const parent = new Map<number, number>();
  const root = (id: number): number => {
    let r = id;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const [a, b] of links) {
    const [x, y] = [root(a), root(b)];
    if (x !== y) parent.set(x, y);
  }
  const groups = new Map<number, number[]>();
  for (const id of new Set(listed)) groups.set(root(id), [...(groups.get(root(id)) ?? []), id]);
  const out: [number, number][] = [];
  for (const ids of groups.values()) if (ids.length > 1) for (const id of ids) out.push([id, Math.min(...ids)]);
  return Object.fromEntries(out.sort((a, b) => a[0] - b[0]));
}

/**
 * The series of each title on the list, by the title's key. A title without a MAL match (a special
 * MAL does not list) joins the title its own name starts with.
 */
export function seriesOf(items: ListItem[], map: SeriesMap): Map<string, string> {
  const out = new Map<string, string>();
  for (const i of items) {
    const id = i.malId === null ? undefined : map[String(i.malId)];
    if (id !== undefined) out.set(i.key, String(id));
  }
  for (const i of items) {
    if (i.malId !== null) continue;
    const base = items
      .filter((o) => o.malId !== null && o.title.length >= 8 && i.title.startsWith(o.title) && !/^[\p{L}\p{N}]/u.test(i.title.slice(o.title.length)))
      .sort((a, b) => b.title.length - a.title.length)[0];
    if (!base) continue;
    const series = out.get(base.key) ?? base.key;
    out.set(base.key, series);
    out.set(i.key, series);
  }
  return out;
}

/**
 * The list as rows: a series takes the place of its first title in the current order, with the
 * others behind it from the oldest to the newest. A title on its own is a row of one.
 */
export function groupBySeries(items: ViewItem[], series: Map<string, string>): ViewItem[][] {
  const rows: ViewItem[][] = [];
  const bySeries = new Map<string, ViewItem[]>();
  for (const i of items) {
    const id = series.get(i.key);
    const row = id === undefined ? undefined : bySeries.get(id);
    if (row) row.push(i);
    else {
      const started = [i];
      rows.push(started);
      if (id !== undefined) bySeries.set(id, started);
    }
  }
  const age = (a: ViewItem, b: ViewItem) => (a.year ?? 9999) - (b.year ?? 9999) || (a.malId ?? Infinity) - (b.malId ?? Infinity) || a.title.localeCompare(b.title);
  return rows.map(([lead, ...rest]) => [lead!, ...rest.sort(age)]);
}
