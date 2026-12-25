/**
 * The section "Charts": what it counts, and its HTML. The page is built with it, and the script of
 * the section (`src/scripts/charts.ts`) uses the same functions again when something is picked.
 *
 * All charts count the titles I have started. Whatever is picked in one of them (a tier, a genre, a
 * format, a year, a studio) is the "lens": the others then show how its titles spread there.
 */
import { tierById, tierFor, TIERS } from '../config/rating';
import { isRated, type ViewItem } from './model';
import { cover, esc, tierRange, tintOf, titleHtml } from './render';

export type LensKey = 'tier' | 'genre' | 'type' | 'year' | 'studio';
export interface Lens {
  by: LensKey;
  value: string;
}
export type BarOrder = 'count' | 'mean';

const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');
const plural = (n: number, one: string): string => `${fmt(n)} ${one}${n === 1 ? '' : 's'}`;

export const startedOnly = (items: ViewItem[]): ViewItem[] => items.filter((i) => i.status !== 'Plan to Watch');

/** What a title counts under. A title without a score that counts has no tier here. */
function valuesOf(item: ViewItem, by: LensKey): string[] {
  if (by === 'genre') return item.genres;
  const one = by === 'tier' ? (isRated(item) ? item.tierId : null) : by === 'year' ? item.year : by === 'studio' ? item.studio : item.type;
  return one === null ? [] : [String(one)];
}
export const inLens = (item: ViewItem, { by, value }: Lens): boolean => valuesOf(item, by).includes(value);

const hoursOf = (i: ViewItem): number => (i.watched * (i.duration ?? 0)) / 60;

export interface Sum {
  count: number;
  rated: number;
  mean: number | null;
  hours: number;
}
export function sumUp(items: ViewItem[]): Sum {
  const scores = items.filter(isRated).map((i) => i.final!);
  return {
    count: items.length,
    rated: scores.length,
    mean: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    hours: items.reduce((sum, i) => sum + hoursOf(i), 0),
  };
}

export interface Group extends Sum {
  value: string;
}
function groupsBy(items: ViewItem[], by: LensKey): Group[] {
  const groups = new Map<string, ViewItem[]>();
  for (const i of items) {
    for (const v of valuesOf(i, by)) {
      const group = groups.get(v);
      if (group) group.push(i);
      else groups.set(v, [i]);
    }
  }
  return [...groups].map(([value, list]) => ({ value, ...sumUp(list) }));
}

/** Rows of a chart, and the rated titles a row needs to stand among the best rated. */
const ROWS = { genre: { most: 12, rated: 10 }, studio: { most: 10, rated: 4 }, type: { most: 12, rated: Infinity } } as const;
export type BarKey = keyof typeof ROWS;

/** The most common genres, formats or studios of the titles I have started, or the ones I rate highest. */
export function topGroups(items: ViewItem[], by: BarKey, order: BarOrder = 'count'): Group[] {
  const groups = groupsBy(items, by).filter((g) => order === 'count' || g.rated >= ROWS[by].rated);
  const name = (a: Group, b: Group) => a.value.localeCompare(b.value);
  return groups
    .sort((a, b) => (order === 'mean' ? b.mean! - a.mean! : 0) || b.count - a.count || name(a, b))
    .slice(0, ROWS[by].most);
}

/** Every year from the oldest title to the newest, those without a title included. */
export function yearCounts(items: ViewItem[]): { year: number; count: number }[] {
  const counts = new Map(groupsBy(items, 'year').map((g) => [Number(g.value), g.count]));
  if (counts.size === 0) return [];
  const from = Math.min(...counts.keys());
  return Array.from({ length: Math.max(...counts.keys()) - from + 1 }, (_, i) => ({ year: from + i, count: counts.get(from + i) ?? 0 }));
}

export interface TimeRow {
  /** The oldest title of the series. */
  lead: ViewItem;
  titles: number;
  episodes: number;
  hours: number;
}
/** The series that took the most time, seasons and films together. */
export function mostTime(items: ViewItem[], series: Map<string, string>): TimeRow[] {
  const groups = new Map<string, ViewItem[]>();
  for (const i of items) {
    if (hoursOf(i) === 0) continue;
    const id = series.get(i.key) ?? i.key;
    groups.set(id, [...(groups.get(id) ?? []), i]);
  }
  const age = (i: ViewItem) => (i.year ?? 9999) * 1e7 + (i.malId ?? 9e6);
  return [...groups.values()]
    .map((list) => ({
      lead: list.reduce((a, b) => (age(b) < age(a) ? b : a)),
      titles: list.length,
      episodes: list.reduce((n, i) => n + i.watched, 0),
      hours: list.reduce((n, i) => n + hoursOf(i), 0),
    }))
    .sort((a, b) => b.hours - a.hours);
}
const TIME_ROWS = 6;

// ── HTML ─────────────────────────────────────────────────────────────────────

/** A mean score in the color of its tier. */
export function meanChip(mean: number | null): string {
  const tier = mean === null ? null : tierFor(Math.round(mean));
  if (!tier || mean === null) return '<span class="bars__none">–</span>';
  return `<span class="score-chip" data-tier="${tier.id}"><span class="vh">, my mean </span>${Math.round(mean)}</span>`;
}

const radio = ({ by, value }: Lens, off = false): string =>
  `<input class="vh" type="radio" name="lens-${by}" value="${esc(value)}"${off ? ' disabled' : ''}>`;

const HEADS: Record<BarOrder, string> = { count: 'Titles', mean: 'My mean' };

/** Rows of one kind: name, bar, titles, my mean. Each is a radio button that picks the lens. */
export function renderBars(items: ViewItem[], by: BarKey, order: BarOrder = 'count'): string {
  const rows = topGroups(items, by, order);
  if (rows.length === 0) return `<p class="chart-empty">Nothing to count yet.</p>`;
  const max = Math.max(...rows.map((r) => r.count));
  const least = ROWS[by].rated;
  const head = (o: BarOrder) =>
    `<button type="button" data-order="${o}" aria-pressed="${o === order}"${o === 'mean' && topGroups(items, by, 'mean').length < 2 ? ' disabled' : ''}` +
    ` title="${o === 'mean' ? `Highest mean first, from at least ${least} rated titles` : 'Most titles first'}">${HEADS[o]}</button>`;
  return (
    // Formats have few rows and hardly any scores to rank them by: no order to choose.
    (by === 'type' ? '' : `<div class="bars__head" role="group" aria-label="Order" data-by="${by}">${head('count')}${head('mean')}</div>`) +
    `<div class="bars" role="radiogroup" aria-label="${{ genre: 'Genres', type: 'Formats', studio: 'Studios' }[by]}">` +
    rows
      .map(
        (r) =>
          `<label class="bars__row" style="--v:${(r.count / max).toFixed(3)}" title="${esc(`${r.value}: ${plural(r.count, 'title')} of ${items.length} (${Math.round((r.count / items.length) * 100)}%)`)}">` +
          `${radio({ by, value: r.value })}<span class="bars__label">${esc(r.value)}</span><span class="bars__bar"></span>` +
          `<span class="bars__value">${fmt(r.count)}</span><span class="bars__mean">${meanChip(r.mean)}</span></label>`,
      )
      .join('') +
    `</div>`
  );
}

/** One row per tier, a step of its bar per title. The script puts a tile on every step. */
export function renderTierChart(items: ViewItem[]): string {
  const counts = new Map(groupsBy(items, 'tier').map((g) => [g.value, g.count]));
  return (
    `<div class="bars bars--tiers" role="radiogroup" aria-label="Tiers" style="--most:${Math.max(1, ...counts.values())}">` +
    TIERS.map((t, i) => {
      const n = counts.get(t.id) ?? 0;
      const range = tierRange(t.id)!;
      return (
        `<label class="bars__row" data-tier="${t.id}" style="--n:${n};--i:${i}">` +
        radio({ by: 'tier', value: t.id }, n === 0) +
        `<span class="bars__label"><span class="bars__name">${esc(t.name)}</span><span class="bars__sub"> ${esc(t.label)}</span>` +
        `<span class="bars__range"><span class="vh">, scores </span>${range}</span></span>` +
        `<span class="bars__plot"><span class="bars__bar"></span><span class="bars__value">${n}</span></span></label>`
      );
    }).join('') +
    `</div>`
  );
}

/** A column per year of release, a step per title. Narrow screens name every fifth year. */
export function renderYears(items: ViewItem[]): string {
  const years = yearCounts(items);
  if (years.length === 0) return `<p class="chart-empty">No release years are known yet.</p>`;
  return (
    `<div class="years" role="radiogroup" aria-label="Years of release" style="--most:${Math.max(...years.map((y) => y.count))}">` +
    years
      .map(
        ({ year, count }, i) =>
          `<label class="years__col${year % 5 === 0 ? ' years__col--five' : ''}" style="--n:${count};--i:${i}">${radio({ by: 'year', value: String(year) }, count === 0)}` +
          `<span class="years__name">${year}</span><span class="years__plot"><span class="years__value">${count || ''}</span><span class="years__bar"></span></span></label>`,
      )
      .join('') +
    `</div>`
  );
}

export function renderTime(items: ViewItem[], series: Map<string, string>): string {
  const rows = mostTime(items, series).slice(0, TIME_ROWS);
  if (rows.length === 0) return `<li class="chart-empty">No episodes watched here yet.</li>`;
  return rows
    .map(
      ({ lead, titles, episodes, hours }) =>
        `<li class="time__row" style="--v:${(hours / rows[0]!.hours).toFixed(3)};${tintOf(lead)}">${cover(lead)}` +
        `<span class="time__name"><button class="time__title open-btn" type="button" data-open="${esc(lead.key)}">${titleHtml(lead)}</button>` +
        `<span class="time__sub">${titles > 1 ? `${plural(titles, 'title')} · ` : ''}${plural(episodes, 'episode')}</span></span>` +
        `<span class="time__value">${hours < 10 ? hours.toFixed(1) : fmt(hours)} h</span><span class="time__bar"></span></li>`,
    )
    .join('');
}

/** "Half of my scores are between 55 and 82." */
export function tierNote(items: ViewItem[]): string {
  const scores = items.filter(isRated).map((i) => i.final!).sort((a, b) => a - b);
  const at = (part: number) => scores[Math.floor((scores.length - 1) * part)];
  return `${scores.length < 4 ? '' : `Half of my scores are between ${at(0.25)} and ${at(0.75)}. `}Every tile is a title, in the color of its cover`;
}
/** "54% of them came out in 2021 or later": the latest year of which that is still half. */
export function yearNote(items: ViewItem[]): string {
  const years = yearCounts(items);
  const total = years.reduce((n, y) => n + y.count, 0);
  let since = 0;
  for (const { year, count } of [...years].reverse()) {
    since += count;
    if (since * 2 >= total && total > 0) return `When the titles came out: ${Math.round((since / total) * 100)}% of them in ${year} or later`;
  }
  return 'When the titles came out';
}
/** "The top three took 38% of 2,609 hours." */
export function timeNote(items: ViewItem[], series: Map<string, string>): string {
  const rows = mostTime(items, series);
  const total = rows.reduce((n, r) => n + r.hours, 0);
  const three = rows.slice(0, 3).reduce((n, r) => n + r.hours, 0);
  return rows.length > 3 ? `Of ${fmt(total)} hours, the top three took ${Math.round((three / total) * 100)}%` : `${fmt(total)} hours in all`;
}

/** The section as rendered at build time and after fresh notes: element id → its HTML. */
export function renderCharts(all: ViewItem[], series: Map<string, string>) {
  const items = startedOnly(all);
  return {
    'charts-note': `${plural(items.length, 'title')} I have started`,
    'tier-note': tierNote(items),
    'tier-chart': renderTierChart(items),
    'genre-chart': renderBars(items, 'genre'),
    'type-chart': renderBars(items, 'type'),
    'year-note': yearNote(items),
    'year-chart': renderYears(items),
    'studio-chart': renderBars(items, 'studio'),
    'time-note': timeNote(items, series),
    'time-chart': renderTime(items, series),
  };
}

/** Where the full list shows the titles of a lens. Years and studios are found by the search. */
export function lensLink({ by, value }: Lens): string {
  const [key, v] = by === 'year' ? ['q', `year:${value}`] : by === 'studio' ? ['q', `studio:"${value}"`] : [by, value];
  return `?${new URLSearchParams({ [key]: v })}#list`;
}

/** "Action · 231 titles · my mean 68 · 1,530 h" */
export function renderLens(lens: Lens, items: ViewItem[]): string {
  const { count, mean, hours } = sumUp(items);
  const tier = lens.by === 'tier' ? tierById(lens.value) : null;
  return (
    `<strong class="lens__name"${tier ? ` data-tier="${tier.id}"` : ''}>${esc(tier ? `${tier.name} ${tier.label}` : lens.value)}</strong>` +
    `<span>${plural(count, 'title')}</span>` +
    (mean === null ? '' : `<span class="lens__mean">my mean <span class="score-chip" data-tier="${tierFor(Math.round(mean))!.id}">${Math.round(mean)}</span></span>`) +
    `<span class="lens__hours">${fmt(hours)} h</span>`
  );
}
