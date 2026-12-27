/**
 * HTML string templates shared by the static build and the browser.
 * The page is rendered once at build time; the client re-uses the same functions
 * when filters change or fresh annotations arrive, so both always agree.
 * Every value that comes from data goes through esc().
 */
import { PERFECT_LABEL, PERFECT_SCORE, tierById, tierFor, TIERS, TOP_TIER_ID } from '../config/rating';
import { COMMUNITY_NAME, type AirDates, type CommunitySource } from './community';
import {
  communityOf,
  episodesLeft,
  GAP_STEP,
  scoreGap,
  episodesByPlace,
  SEASON_PLACES,
  unscoredCharacters,
  type CharacterOrder,
  type SeasonPlace,
  type FavoriteCharacter,
  type GapStats,
  type GenreBest,
  type GenreView,
  type HotTakes,
  type Stats,
  type ViewItem,
  type WatchOrder,
} from './model';
import { statusSlug, type ListHead } from './query';
import { STATUSES } from './types';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, (ch) => ESC[ch]!);

const fmt = (n: number): string => n.toLocaleString('en-US');

/** `S  92  Exceptional`. `compact` drops the label. S+ has its own finish; a perfect 100 also its own label. */
export function tierBadge(score: number | null, compact = false): string {
  const tier = tierFor(score);
  if (!tier || score === null) return `<span class="tier tier--none">${compact ? '–' : 'Not rated'}</span>`;
  const perfect = score === PERFECT_SCORE && tier.id === TOP_TIER_ID;
  const label = perfect ? PERFECT_LABEL : tier.label;
  const look = tier.id === TOP_TIER_ID ? (perfect ? ' tier--top tier--perfect' : ' tier--top') : '';
  return (
    `<span class="tier${look}" data-tier="${tier.id}" title="${esc(`${tier.name} · ${score} · ${label}`)}">` +
    (look ? '<span class="tier__glint" aria-hidden="true"></span>' : '') +
    `<span class="tier__name">${esc(tier.name)}</span>` +
    `<span class="tier__num">${score}</span>` +
    (compact ? `<span class="vh"> ${esc(label)}</span>` : `<span class="tier__label">${esc(label)}</span>`) +
    `</span>`
  );
}

/**
 * Extra class names for a card. S+ gets a ring round its cover, a perfect 100 a stronger look;
 * a title with an honorable mention gets a gold bookmark and a gold edge.
 */
/** First letter of a name, shown in place of a picture that cannot be loaded. */
const initialOf = (name: string | null): string => (name ?? '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase();

const marks = (item: ViewItem, base: string): string =>
  base +
  (item.tierId === TOP_TIER_ID ? ` ${base}--top` : '') +
  (item.final === PERFECT_SCORE ? ` ${base}--perfect` : '') +
  (item.highlight ? ` ${base}--highlight` : '');

/**
 * Covers of the header that load without waiting (the first few ahead of other pictures): as many
 * as a phone shows. More would make phones download covers nobody has seen yet.
 */
const HERO_FIRST = 3;
const HERO_EAGER = 5;
/**
 * Backdrop of the header: the covers of the best-rated titles on a track that drifts from
 * left to right and loops. The track holds the same run of covers twice, so that sliding it
 * by half its width shows exactly the same picture again. Purely decorative.
 */
export function renderHeroCovers(items: ViewItem[]): string {
  const covers = items.filter((i) => i.image).slice(0, 10);
  if (covers.length === 0) return '';
  // A short Top 10 is repeated, so one run is always wider than the screen.
  const run = Array.from({ length: Math.ceil(12 / covers.length) }, () => covers).flat();
  const img = (i: ViewItem, attrs: string) => `<img src="${esc(i.image)}" width="225" height="318" alt="" ${attrs} decoding="async">`;
  // The drift starts half a track to the left, so the second run is what the page opens with:
  // its covers load at once. The first run shows the same files a little later.
  const first = run.map((i) => img(i, 'loading="lazy"')).join('');
  const second = run
    .map((i, n) => img(i, n < HERO_FIRST ? 'loading="eager" fetchpriority="high"' : n < HERO_EAGER ? 'loading="eager"' : 'loading="lazy"'))
    .join('');
  return `<div class="hero__track">${first}${second}</div>`;
}

const STAR = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2l-6.1 3.4 1.4-6.8L2.2 9.1l6.9-.8z"/></svg>`;

/** My score for a character or an episode: just the number, on a small chip in its tier's color. */
export function scoreChip(score: number | null): string {
  const tier = tierFor(score);
  return tier
    ? `<span class="score-chip" data-tier="${tier.id}" title="${esc(`My score: ${score} · ${score === PERFECT_SCORE ? PERFECT_LABEL : tier.label}`)}"><span class="vh">My score </span>${score}</span>`
    : '';
}

/** The words "Honorable mention" in gold, under the score of a title I gave one. */
export const mentionChip = (item: Pick<ViewItem, 'highlight'>): string =>
  item.highlight ? `<span class="mention">Honorable mention</span>` : '';

/**
 * A gold bookmark hanging from the top edge of the cover of a title with an honorable mention.
 * Where no caption says it in words, `label` adds the words for screen readers.
 */
/** The turning frame of a perfect cover (drawn by CSS; nothing for any other title). */
const ring = (item: Pick<ViewItem, 'final'>): string =>
  item.final === PERFECT_SCORE ? '<span class="cover-ring" aria-hidden="true"></span>' : '';

export const ribbon = (item: Pick<ViewItem, 'highlight'>, label = true): string =>
  item.highlight
    ? `<span class="ribbon" title="Honorable mention"${label ? '' : ' aria-hidden="true"'}>${label ? '<span class="vh">Honorable mention</span>' : ''}</span>`
    : '';

/** MAL page for a title. Unmatched titles link to a MAL search instead. */
export const malUrl = (item: Pick<ViewItem, 'malId' | 'title'>): string =>
  item.malId !== null
    ? `https://myanimelist.net/anime/${item.malId}`
    : `https://myanimelist.net/anime.php?q=${encodeURIComponent(item.title)}&cat=anime`;

/**
 * Larger version of a cover. MAL serves ~425px under the same name with an "l" suffix;
 * AniList (the backup source) keeps its sizes in sibling folders.
 */
export const largeCover = (url: string): string =>
  url.includes('anilist.co') ? url.replace('/cover/medium/', '/cover/large/') : url.replace(/(\.\w+)$/, 'l$1');

/** AniList also serves a ~100px version, enough for the small thumbnails. MAL has no useful equivalent. */
export const smallCover = (url: string): string | null =>
  url.includes('anilist.co') && url.includes('/cover/medium/') ? url.replace('/cover/medium/', '/cover/small/') : null;

interface CoverOptions {
  /** Offer the ~425px version too (for the featured cover). */
  large?: boolean;
  /** Load right away instead of lazily (covers near the top of the page). */
  eager?: boolean;
  /** Ask the browser to fetch this one first (the likely largest image on first paint). */
  priority?: boolean;
  sizes?: string;
}

/** Cover image with a fixed 225:318 box so nothing shifts while it loads. */
export function cover(item: ViewItem, { large = false, eager = false, priority = false, sizes }: CoverOptions = {}): string {
  if (!item.image) {
    return `<span class="cover cover--empty" aria-hidden="true">${esc(item.title.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase())}</span>`;
  }
  const small = smallCover(item.image);
  let srcset = '';
  if (large) srcset = ` srcset="${esc(item.image)} 225w, ${esc(largeCover(item.image))} 425w" sizes="${esc(sizes ?? '225px')}"`;
  // sizes="auto" lets the browser pick by the rendered width, which differs between list and grid view.
  else if (small && !eager) srcset = ` srcset="${esc(small)} 100w, ${esc(item.image)} 230w" sizes="${esc(sizes ?? 'auto')}"`;
  // The cover's own main color stands in while it loads, and if it never does.
  const tint = item.coverColor && /^#[0-9a-f]{6}$/.test(item.coverColor) ? ` style="background-color:${item.coverColor}"` : '';
  return (
    `<img class="cover" src="${esc(item.image)}"${srcset} width="225" height="318" alt="${esc(item.title)} cover"${tint}` +
    ` loading="${eager ? 'eager' : 'lazy'}" decoding="async"${priority ? ' fetchpriority="high"' : ''}>`
  );
}

const hasEn = (item: Pick<ViewItem, 'title' | 'titleEn'>): boolean => Boolean(item.titleEn && item.titleEn !== item.title);
/**
 * The title in both namings. The page shows one of them: romaji by default, English when the
 * reader picked it (html[data-titles="en"]), so switching needs no re-render and never flashes.
 */
export function titleHtml(item: Pick<ViewItem, 'title' | 'titleEn'>): string {
  if (!hasEn(item)) return esc(item.title);
  return `<span class="t-ro">${esc(item.title)}</span><span class="t-en">${esc(item.titleEn!)}</span>`;
}
/** The other naming, for the line under the title; null when there is only one. */
function altTitleHtml(item: Pick<ViewItem, 'title' | 'titleEn'>): string | null {
  if (!hasEn(item)) return null;
  return `<span class="t-ro">${esc(item.titleEn!)}</span><span class="t-en">${esc(item.title)}</span>`;
}
/** "English title · TV · 2021 · Studio", already escaped, in two parts: a phone shows the second one first. */
function metaLine(item: ViewItem): string {
  const alt = altTitleHtml(item);
  const facts = [item.type, item.year, item.studio].filter(Boolean).map((v) => esc(String(v))).join(' · ');
  if (!alt) return facts && `<span class="item__facts">${facts}</span>`;
  return `<span class="item__alt">${alt}</span>` + (facts ? ` <span class="item__facts">${facts}</span>` : '');
}

/** Small "MAL" button next to a title. It opens the title's MyAnimeList page in a new tab. */
export const malButton = (item: ViewItem): string =>
  `<a class="mal-link" href="${esc(malUrl(item))}" target="_blank" rel="noopener" aria-label="MAL page of ${esc(item.title)}, opens in a new tab">MAL` +
  `<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M4.5 2.5h5v5M9.5 2.5l-7 7"/></svg></a>`;

// An unknown episode count is usually a season not announced in full yet.
const progressText = (item: ViewItem): string => `${item.watched} / ${item.total ?? 'TBA'}`;

function progressBar(item: ViewItem): string {
  const pct = item.total ? Math.min(100, Math.round((item.watched / item.total) * 100)) : 0;
  const label = item.total ? `${item.watched} of ${item.total} episodes watched` : `${item.watched} episodes watched, total unknown`;
  return (
    `<span class="progress" role="img" aria-label="${esc(label)}">` +
    `<span class="progress__track"><span class="progress__fill" style="inline-size:${pct}%"></span></span>` +
    `<span class="progress__text" aria-hidden="true">${esc(progressText(item))}</span></span>`
  );
}

// ── Profile stats ────────────────────────────────────────────────────────────

export function renderStats(s: Stats): string {
  const tier = tierFor(s.meanScore === null ? null : Math.round(s.meanScore));
  const share = (part: number): number => (s.total ? Math.round((part / s.total) * 100) : 0);
  /** A bar over the first `percent` of the line above a number. */
  const bar = (percent: number, color = 'var(--accent)'): string => `linear-gradient(to right, ${color} ${percent}%, transparent 0)`;
  // The whole list by status, in the colors the list uses, with a small gap after each.
  let from = 0;
  const parts = STATUSES.filter((st) => s.statuses[st] > 0).map((st) => {
    const [start, end] = [from, (from += (s.statuses[st] / s.total) * 100)];
    return `var(--st-${statusSlug(st)}) ${start.toFixed(1)}% calc(${end.toFixed(1)}% - 2px), transparent 0 ${end.toFixed(1)}%`;
  });
  const stat = (o: { label: string; value: string; to: string; about: string; note?: string; more?: string; bar?: string }): string =>
    `<div class="stat"${o.bar ? ` style="--bar:${esc(o.bar)}"` : ''}><dt class="stat__label">${o.label}</dt>` +
    `<dd class="stat__value${o.value.length > 8 ? ' stat__value--long' : ''}">` +
    // Links into the list set its filters in place (see app.ts).
    `<a class="stat__link" href="${esc(o.to)}"${o.to.endsWith('#list') ? ' data-list-link' : ''}>${o.value}<span class="vh">, ${o.about}</span></a>` +
    (o.note ? `<span class="stat__note">${o.note}${o.more ? `<span class="stat__more">${o.more}</span>` : ''}</span>` : '') +
    `</dd></div>`;
  const { Watching: watching, 'Plan to Watch': planned } = s.statuses;
  const genre = s.topGenre;
  return [
    stat({
      label: 'Anime',
      value: fmt(s.total),
      to: '?#list', // the question mark: without any filter that is set now
      about: 'all in the list',
      note: `${fmt(watching)} watching`,
      more: planned ? `, ${fmt(planned)} planned` : '',
      bar: parts.length ? `linear-gradient(to right, ${parts.join(', ')})` : '',
    }),
    stat({
      label: 'Completed',
      value: fmt(s.completed),
      to: '?status=completed#list',
      about: 'show them in the list',
      note: `${share(s.completed)}% of my list`,
      bar: bar(share(s.completed), 'var(--st-completed)'),
    }),
    stat({
      label: 'Episodes',
      value: fmt(s.episodes),
      to: '#watching',
      about: 'to what I am watching',
      note: s.left ? `${fmt(s.left)} to go` : '',
      bar: bar(s.episodes ? Math.floor((s.episodes / (s.episodes + s.left)) * 100) : 0),
    }),
    stat({
      label: 'Hours watched',
      value: s.hours === null ? '–' : fmt(s.hours),
      to: '#time',
      about: 'where the time went',
      note: s.hours === null ? '' : `${(s.hours / 24).toFixed(1)} days`,
    }),
    stat({
      label: 'Mean score',
      value: s.meanScore === null ? '–' : s.meanScore.toFixed(1),
      to: '#tier-scale',
      about: 'the scale',
      note: tier ? `${esc(tier.name)} ${esc(tier.label)}` : '',
      more: tier ? `, ${s.rated} rated` : '',
      bar: tier ? bar(Math.round(s.meanScore!), `var(--tier-${tier.id}-solid)`) : '',
    }),
    stat({
      label: 'Top genre',
      value: genre ? esc(genre.name) : '–',
      to: genre ? `?genre=${encodeURIComponent(genre.name)}#list` : '#genres',
      about: 'show its titles in the list',
      // Counted with Plan to Watch; the genre chart counts only started titles, so the planned ones are named.
      note: genre ? `${fmt(genre.count)} titles` : '',
      more: genre && genre.started !== genre.count ? ` (${genre.count - genre.started} planned)` : '',
      bar: genre ? bar(share(genre.count)) : '',
    }),
  ].join('');
}

// ── Currently watching ───────────────────────────────────────────────────────

const plural = (n: number, one: string): string => `${fmt(n)} ${one}${n === 1 ? '' : 's'}`;
/** "2 h 48 min", "24 min". */
const minutesText = (min: number): string => [min >= 60 ? `${Math.floor(min / 60)} h` : '', min % 60 ? `${min % 60} min` : ''].filter(Boolean).join(' ');

/** What is still to see in the shows of a tab: "304 episodes · 123 h left". */
export function watchNote(shown: ViewItem[]): string {
  const left = shown.reduce((n, i) => n + (episodesLeft(i) ?? 0), 0);
  const hours = Math.round(shown.reduce((n, i) => n + (episodesLeft(i) ?? 0) * (i.duration ?? 24), 0) / 60);
  return left === 0 ? 'In progress' : `${plural(left, 'episode')}${hours > 0 ? ` · ${hours} h` : ''} left`;
}

/** More episodes than this would be ticks too thin to count: a plain bar instead. */
const MAX_TICKS = 30;
/** One tick per episode, filled up to where I am; my best episode so far is gold. */
function episodeTicks(item: ViewItem): string {
  const best = item.bestEpisode !== null && item.bestEpisode <= item.watched ? item.bestEpisode : null;
  const label = `${item.watched} of ${item.total ?? 'an unknown number of'} episodes watched${best ? `, the best so far: episode ${best}` : ''}`;
  const attrs = `role="img" aria-label="${esc(label)}"${best ? ` title="Best so far: episode ${best}${item.bestEpisodeTitle ? `, ${esc(item.bestEpisodeTitle)}` : ''}"` : ''}`;
  if (!item.total || item.total > MAX_TICKS) {
    const pct = item.total ? Math.round((item.watched / item.total) * 100) : 0;
    return `<span class="ticks" ${attrs}><span class="progress__track"><span class="progress__fill" style="inline-size:${pct}%"></span></span></span>`;
  }
  // Drawn by the styles from these numbers: an element per tick would be a thousand of them.
  return `<span class="ticks ticks--each" style="--n:${item.total};--at:${item.watched}${best ? `;--best:${best}` : ''}" ${attrs}>${best ? '<i></i>' : ''}</span>`;
}

/** "airs Fri 1 Jan" for an episode that is not out yet (`now` in ms); empty when it is, or nobody knows. */
export function airsText(item: Pick<ViewItem, 'malId' | 'watched'>, airs: AirDates, now: number): string {
  const at = (item.malId !== null ? airs[String(item.malId)] : undefined)?.find(([episode]) => episode === item.watched + 1)?.[1];
  if (at === undefined || at * 1000 <= now) return '';
  const day = (ms: number): string => new Date(ms).toDateString();
  const when = new Date(at * 1000);
  if (day(+when) === day(now)) return `airs today at ${when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  if (day(+when) === day(now + 86_400_000)) return 'airs tomorrow';
  return `airs ${when.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}`;
}

/** The first line of a card: the next episode, when it airs, and what the cards are ordered by if they do not say it anyway. */
export function watchNext(item: ViewItem, order: WatchOrder, airs: AirDates, now: number): string {
  const c = order === 'community' ? communityOf(item) : null;
  const by = c ? `${COMMUNITY_NAME[c.source]} ${c.score}` : order === 'year' && item.year ? String(item.year) : '';
  return [item.total === 1 ? item.type : `Next: episode ${item.watched + 1}`, airsText(item, airs, now), by].filter(Boolean).join(' · ');
}

/**
 * The shows of one tab, all on the same kind of card; the last one leads to every title marked
 * Watching. `airs` is left out at build time: the dates are in the reader's own time zone.
 */
export function renderWatching(shown: ViewItem[], totalWatching: number, order: WatchOrder = 'left', airs: AirDates = {}, now = Date.now()): string {
  if (shown.length === 0) return `<li class="watch-empty">Nothing in progress right now.</li>`;
  const cards = shown.map((item) => {
    const left = episodesLeft(item);
    return (
      `<li class="${marks(item, 'watch-card')}"${tintStyle(item)}>` +
      `<div class="watch-card__cover">${cover(item)}${ribbon(item)}${ring(item)}</div>` +
      `<div class="watch-card__body">` +
      `<p class="watch-card__next"><span>${esc(watchNext(item, order, airs, now))}</span>${scoreChip(item.final)}</p>` +
      `<p class="watch-card__line"><button class="watch-card__title open-btn" type="button" data-open="${esc(item.key)}">${titleHtml(item)}</button></p>` +
      episodeTicks(item) +
      `<p class="watch-card__left"><strong>${esc(progressText(item))}</strong>${left === null ? '' : ` · ${left} to go${item.duration ? ` · ${minutesText(left * item.duration)}` : ''}`}</p>` +
      `</div></li>`
    );
  });
  if (totalWatching > shown.length) {
    cards.push(
      `<li class="watch-card watch-card--more"><a href="?status=watching#list" data-status-link="watching">` +
        `<span class="watch-card__more-num">${totalWatching}</span><span>on the watching list</span><span aria-hidden="true">→</span></a></li>`,
    );
  }
  return cards.join('');
}

// ── Top 10 ───────────────────────────────────────────────────────────────────

/**
 * Top 10. The first three stand on a podium (2 · 1 · 3), each on a step whose height shows its
 * place; the rest follow as compact rows. DOM order stays 1 → 10 for screen readers.
 */
/** A podium step takes the main color of its cover. Only a checked #rrggbb value gets into the markup. */
export const tintOf = (item: ViewItem): string => (item.coverColor && /^#[0-9a-f]{6}$/.test(item.coverColor) ? `--cover-tint:${item.coverColor}` : '');
const tintStyle = (item: ViewItem): string => (tintOf(item) ? ` style="${tintOf(item)}"` : '');

/** Why it is up here: my favorite character of the title and its best episode, as two small pills. */
function topPicks(item: ViewItem): string {
  const picks = [
    item.favoriteCharacter
      ? `<span class="fav" title="Favorite character">` +
        (item.favoriteCharacterImage
          ? `<img class="fav__avatar" src="${esc(item.favoriteCharacterImage)}" width="24" height="24" alt="" loading="lazy" decoding="async" data-initial="${esc(initialOf(item.favoriteCharacter))}">`
          : '') +
        `<span class="vh">Favorite character: </span><span class="fav__name">${esc(item.favoriteCharacter)}</span></span>`
      : '',
    // A film has one episode, which says nothing.
    item.bestEpisode && item.total !== 1
      ? `<span class="fav fav--ep" title="Best episode${item.bestEpisodeTitle ? `: ${esc(item.bestEpisodeTitle)}` : ''}"><span class="fav__star">${STAR}</span>` +
        `<span class="vh">Best episode: </span><span class="fav__ep">Ep ${item.bestEpisode}</span>` +
        `${item.bestEpisodeTitle ? `<span class="fav__name">${esc(item.bestEpisodeTitle)}</span>` : ''}</span>`
      : '',
  ].join('');
  return picks ? `<div class="top-item__picks">${picks}</div>` : '';
}

/**
 * Widths to say a cover of the Top 10 has. On a phone a smaller one than it really has, so that the
 * browser takes the 230px file: on such a small cover that is still nearly two dots of the picture
 * for each one of the page, for a third of the bytes. First place always gets the large file, and
 * so do the other two on the podium unless it is a PNG (three to five times the size of a JPEG).
 */
const topSizes = (item: ViewItem, rank: number): string => {
  const real = rank === 1 ? '240px' : rank <= 3 ? '200px' : '150px';
  return rank > 3 || (rank > 1 && item.image?.endsWith('.png')) ? `(max-width: 44.99rem) 75px, ${real}` : real;
};

/**
 * The first three stand on a podium, with the reasons on its steps; the rest follow in one row of
 * covers. `among`: how many titles of its series one is the best of, to be said next to its score.
 */
export function renderTop(items: ViewItem[], among: ReadonlyMap<string, number> = new Map()): string {
  if (items.length === 0) return `<p class="top-empty">No rated titles yet.</p>`;
  const title = (item: ViewItem, rank: number) =>
    `<p class="title-line"><span class="vh">Rank ${rank}: </span><button class="top-item__title open-btn" type="button" data-open="${esc(item.key)}">${titleHtml(item)}</button></p>`;
  const bestOf = (item: ViewItem) => (among.has(item.key) ? `<span class="top-item__of">best of ${among.get(item.key)}</span>` : '');
  const podium = items.slice(0, 3).map((item, idx) => {
    const rank = idx + 1;
    const meta = [item.type, item.year, item.studio].filter(Boolean).map((v) => esc(String(v))).join(' · ');
    return (
      `<li class="${marks(item, 'top-item')} top-item--podium top-item--p${rank}"${tintStyle(item)}>` +
      `<div class="top-item__cover">${cover(item, { large: true, sizes: topSizes(item, rank) })}${ribbon(item)}${ring(item)}</div>` +
      `<div class="top-item__step"><span class="top-item__rank" aria-hidden="true">${rank}</span>` +
      title(item, rank) +
      (meta ? `<p class="top-item__meta">${meta}</p>` : '') +
      `<span class="badge-row">${tierBadge(item.final)}${bestOf(item)}</span>` +
      topPicks(item) +
      `</div></li>`
    );
  });
  const rest = items.slice(3).map(
    (item, idx) =>
      `<li class="${marks(item, 'top-item')}">` +
      `<div class="top-item__cover">${cover(item, { large: true, sizes: topSizes(item, idx + 4) })}${ribbon(item)}${ring(item)}</div>` +
      `<span class="top-item__rank" aria-hidden="true">${idx + 4}</span>` +
      title(item, idx + 4) +
      `<span class="badge-row">${tierBadge(item.final, true)}${bestOf(item)}</span></li>`,
  );
  return `<ol class="top__podium">${podium.join('')}</ol>` + (rest.length > 0 ? `<ol class="top__rest" start="4">${rest.join('')}</ol>` : '');
}

/**
 * The honorable mentions under the Top 10, on small cards; nothing without any. Their covers are
 * 56px wide: the `sizes` makes every screen take the 100px file, a third of the next one.
 */
export function renderMentions(items: ViewItem[]): string {
  if (items.length === 0) return '';
  const cards = items.map(
    (item) =>
      `<li class="hm"><div class="hm__cover">${cover(item, { sizes: '33px' })}${ribbon(item, false)}</div><div class="hm__body">` +
      `<p class="title-line"><button class="hm__title open-btn" type="button" data-open="${esc(item.key)}">${titleHtml(item)}</button></p>` +
      `<p class="hm__meta">${item.final === null ? '' : scoreChip(item.final)}${esc([item.final === null ? item.status : null, item.type, item.year].filter(Boolean).join(' · '))}</p>` +
      `</div></li>`,
  );
  return (
    `<div class="hms__head"><h3 class="hms__title">Honorable mentions</h3><p class="section__note">Worth a nod, whatever their score</p>` +
    `<a class="group-btn" href="?tier=highlighted#list" data-list-link>Show in the list</a></div>` +
    `<ul class="hms">${cards.join('')}</ul>`
  );
}

// ── Full list ────────────────────────────────────────────────────────────────

export function renderItem(item: ViewItem): string {
  const meta = metaLine(item);
  const chips = item.tags.length
    ? `<ul class="chips" aria-label="Tags">${item.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
    : '';
  // My favorite character and best episode, always visible, as two pills in the style of the tags and
  // the status; only the longer review sits behind an expandable line.
  const picks = [
    item.favoriteCharacter
      ? `<span class="fav" title="Favorite character">` +
        (item.favoriteCharacterImage
          ? `<img class="fav__avatar" src="${esc(item.favoriteCharacterImage)}" width="24" height="24" alt="" loading="lazy" decoding="async" data-initial="${esc(initialOf(item.favoriteCharacter))}">`
          : '') +
        `<span class="fav__label">Favorite character</span> <span class="fav__name">${esc(item.favoriteCharacter)}</span>${scoreChip(item.favoriteCharacterScore)}</span>`
      : '',
    item.bestEpisode
      ? `<span class="fav fav--ep" title="Best episode"><span class="fav__star">${STAR}</span>` +
        `<span class="fav__label">Best episode</span> <span class="fav__ep">Ep ${item.bestEpisode}</span>` +
        (item.bestEpisodeTitle ? `<span class="fav__name">${esc(item.bestEpisodeTitle)}</span>` : '') +
        `${scoreChip(item.bestEpisodeScore)}</span>`
      : '',
  ].join('');
  const note = item.review
    ? `<details class="note"><summary>Review</summary><div class="note__body"><p>${esc(item.review)}</p></div></details>`
    : '';
  return (
    `<li class="${marks(item, 'item')}" data-key="${esc(item.key)}">` +
    `<div class="item__cover">${cover(item)}${ribbon(item, false)}${ring(item)}</div>` +
    `<div class="item__body">` +
    `<p class="title-line"><button class="item__title open-btn" type="button" data-open="${esc(item.key)}">${titleHtml(item)}</button></p>` +
    (meta ? `<p class="item__meta">${meta}</p>` : '') +
    (picks ? `<div class="favs">${picks}</div>` : '') +
    chips +
    note +
    `</div>` +
    `<span class="item__status st st--${statusSlug(item.status)}" title="${esc(item.status)}"><span class="dot dot--${statusSlug(item.status)}" aria-hidden="true"></span><span class="st__label">${esc(item.status)}</span></span>` +
    `<span class="item__progress st--${statusSlug(item.status)}" style="--seen:${seenPart(item)}%"><span class="vh">Progress </span>${esc(progressText(item))}</span>` +
    `<span class="item__score">${tierBadge(item.final)}${mentionChip(item)}</span>` +
    communityCell(item) +
    `</li>`
  );
}

/** How far the thin line under the progress is filled, in percent. */
const seenPart = ({ watched, total }: ViewItem): number => (total ? Math.min(100, Math.round((watched / total) * 100)) : 0);

export const renderItems = (items: ViewItem[]): string => items.map(renderItem).join('');

/** A heading in the list; it stays under the top bar until the next one arrives. */
export function renderHead({ id, tier, label, count }: ListHead): string {
  const name = tier ? tierById(tier)!.name : id.length === 1 ? id : '';
  const range = tier ? tierRange(tier) : null;
  return (
    `<li class="lhead"${tier ? ` data-tier="${tier}"` : ''}><h3 class="lhead__title">` +
    (name ? `<span class="lhead__mark${tier === TOP_TIER_ID ? ' lhead__mark--top' : ''}">${esc(name)}</span>` : '') +
    (label === name ? '' : ` <span>${esc(label)}</span>`) +
    `</h3>${range ? `<span class="lhead__range">${range}</span>` : ''}<span class="lhead__count">${count}</span></li>`
  );
}

/**
 * Rows `from`–`to` of the list, with the headings that stand before them. With "Group seasons" on,
 * a row is a whole series: its first title, the others folded under it.
 */
export const renderRows = (rows: ViewItem[][], heads: ReadonlyMap<number, ListHead> = new Map(), from = 0, to = rows.length): string =>
  rows
    .slice(from, to)
    .map(([lead, ...rest], i) => {
      const head = heads.get(from + i);
      return (head ? renderHead(head) : '') + renderItem(lead!) + (rest.length > 0 ? renderSeason(lead!, rest) : '');
    })
    .join('');

/** The titles of each tier, `none` for those without a score. */
export function tierSpread(items: readonly ViewItem[]): Record<string, number> {
  const spread: Record<string, number> = { none: 0 };
  for (const t of TIERS) spread[t.id] = 0;
  for (const i of items) spread[i.tierId ?? 'none']!++;
  return spread;
}

/** Height of a column of the filter by tier, 0–1, on the scale of the fullest tier. */
export function spreadHeight(id: string, spread: Record<string, number>): number {
  const most = Math.max(1, ...TIERS.map((t) => spread[t.id]!));
  const n = spread[id]!;
  // Even a single title is seen; the many without a score only fill their column.
  return n === 0 ? 0 : Math.max(0.08, Math.min(1, Math.round((n / most) * 100) / 100));
}

/**
 * The filter by tier: my scores as a small bar chart whose columns are buttons. Radio buttons, so
 * the keyboard has one stop and the arrows; the script keeps the numbers in step with the other filters.
 */
export function renderSpread(items: readonly ViewItem[]): string {
  const spread = tierSpread(items);
  /** `more` is the rest of the name, for the tooltip and for screen readers. */
  const option = (value: string, name: string, more: string, count: number, bar = '') =>
    `<label class="spread__opt"${bar && value !== 'none' ? ` data-tier="${value}"` : ''} title="${esc(`${name} ${more}`)}">` +
    `<input class="vh" type="radio" name="tier" value="${value}"${value ? '' : ' checked'}>` +
    `<span class="spread__count">${count}</span>${bar}<span class="spread__name">${esc(name)}</span><span class="vh"> ${esc(more)}</span></label>`;
  const bar = (id: string) => `<span class="spread__bar"><i style="--h:${spreadHeight(id, spread)}"></i></span>`;
  return (
    option('', 'All', 'tiers', items.length) +
    TIERS.map((t) => option(t.id, t.name, `${t.label}, ${tierRange(t.id)}`, spread[t.id]!, bar(t.id))).join('') +
    option('none', '–', 'Not rated', spread.none!, bar('none'))
  );
}

function renderSeason(lead: ViewItem, rest: ViewItem[]): string {
  const scores = [lead, ...rest].flatMap((i) => (i.final === null ? [] : [i.final]));
  const mean = scores.length > 1 ? `average score ${Math.round(scores.reduce((sum, n) => sum + n, 0) / scores.length)}` : '';
  return (
    `<li class="series"><details class="series__box"><summary><span class="series__more">+${rest.length}</span>` +
    `<span>more from this series${mean ? `<span class="series__mean"> · ${mean}</span>` : ''}</span></summary>` +
    `<ul class="list series__list" data-view="list" aria-label="${esc(`More from the series of ${lead.title}`)}">${renderItems(rest)}</ul></details></li>`
  );
}

/** `<option>`s for a filter select, keeping the first "all" option. */
export const renderOptions = (allLabel: string, values: string[]): string =>
  `<option value="">${esc(allLabel)}</option>` + values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');

/** The scores a tier covers, e.g. "95–100" for S+ (the tiers run top to bottom without gaps). */
export function tierRange(id: string): string | null {
  const i = TIERS.findIndex((t) => t.id === id);
  if (i < 0) return null;
  const top = i === 0 ? 100 : TIERS[i - 1]!.min - 1;
  const min = TIERS[i]!.min;
  return min === top ? String(min) : `${min}–${top}`;
}

// ── My score against the community's ────────────────────────────────────────

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

/** `+12` / `−8`: how far my score is from the community's. */
export function gapChip(item: ViewItem): string {
  const g = scoreGap(item);
  const c = communityOf(item);
  if (g === null || !c) return '';
  const dir = g > 0 ? 'up' : g < 0 ? 'down' : 'even';
  const words = g === 0 ? 'the same as' : `${Math.abs(g)} points ${g > 0 ? 'above' : 'below'}`;
  return `<span class="gap gap--${dir}" title="${esc(`My score is ${words} the ${COMMUNITY_NAME[c.source]} community score`)}">${signed(g)}</span>`;
}

/** List column: the community's score and my gap to it. */
function communityCell(item: ViewItem): string {
  const c = communityOf(item);
  if (!c) return `<span class="item__community"><span class="vh">Community score </span>–</span>`;
  return (
    `<span class="item__community"><span class="vh">${esc(COMMUNITY_NAME[c.source])} community score </span>` +
    `<span class="community__num">${c.score}</span>${gapChip(item)}</span>`
  );
}

/** "18 to 22 points below", for one bar of the chart. */
function gapRange(at: number): string {
  const near = Math.abs(at) - Math.floor(GAP_STEP / 2);
  return at === 0 ? `within ${Math.floor(GAP_STEP / 2)} points` : `${near} to ${near + GAP_STEP - 1} points ${at > 0 ? 'above' : 'below'}`;
}

/** All my gaps as one small chart, with my mean: am I the harsher or the kinder critic? */
function renderTilt(stats: GapStats, source: string): string {
  const most = Math.max(...stats.steps.map((s) => s.count));
  const mean = Math.round(stats.mean * 10) / 10;
  const dir = mean > 0 ? 'up' : mean < 0 ? 'down' : 'even';
  const verdict = mean === 0 ? `points: on average I score just like ${source}` : `points ${mean > 0 ? 'above' : 'below'} ${source} on average`;
  const bars = stats.steps
    .map(
      (s, i) =>
        `<span class="tilt__step tilt__step--${s.at > 0 ? 'up' : s.at < 0 ? 'down' : 'even'}" style="--i:${i}" title="${s.count} ${s.count === 1 ? 'title' : 'titles'}: ${gapRange(s.at)}">` +
        `<i style="block-size:${s.count === 0 ? 0 : Math.max(3, Math.round((s.count / most) * 100))}%"></i>` +
        (s.at % 25 === 0 ? `<b>${signed(s.at).replace('±', '')}</b>` : '') +
        `</span>`,
    )
    .join('');
  return (
    `<div class="tilt"><div class="tilt__sum">` +
    `<p class="tilt__mean"><strong class="tilt__num tilt__num--${dir}">${Math.abs(mean)}</strong> <span>${esc(verdict)}</span></p>` +
    `<p class="tilt__split">Of ${stats.rated} titles I score <strong>${stats.lower}</strong> lower, <strong>${stats.higher}</strong> higher and <strong>${stats.same}</strong> the same.</p></div>` +
    `<div class="tilt__chart" role="img" aria-label="${esc(
      `How far my scores are from ${source}'s. ${stats.steps.filter((s) => s.count > 0).map((s) => `${gapRange(s.at)}: ${s.count}`).join(', ')}.`,
    )}">${bars}</div></div>`
  );
}

/** A score as a place on a scale from 0 to 100. */
const onScale = (score: number): number => Math.min(100, Math.max(0, score));

/** Hot takes: how my scores compare as a whole, then where I rate a title far above or far below the community. */
export function renderHotTakes(takes: HotTakes, stats: GapStats): string {
  const first = [...takes.higher, ...takes.lower][0];
  const source = COMMUNITY_NAME[first ? communityOf(first)!.source : 'anilist'];
  const row = (item: ViewItem, i: number): string => {
    const c = communityOf(item)!;
    return (
      `<li class="${marks(item, 'take')}" style="--i:${i};--me:${onScale(item.final!)};--them:${onScale(c.score)}">` +
      `<div class="take__cover">${cover(item)}${ribbon(item)}</div>` +
      `<button class="take__title open-btn" type="button" data-open="${esc(item.key)}">${titleHtml(item)}</button>` +
      `<span class="take__gap">${gapChip(item)}</span>` +
      `<div class="take__scale"><div class="take__track"><span class="take__bar"></span>` +
      `<span class="take__them"><span class="take__score"><span class="vh">${esc(COMMUNITY_NAME[c.source])} score </span>${c.score}</span></span>` +
      `<span class="take__me"><span class="take__score">${scoreChip(item.final)}</span></span></div></div>` +
      `</li>`
    );
  };
  const col = (dir: 'up' | 'down', title: string, note: string, list: ViewItem[], count: number): string =>
    `<div class="takes__col takes__col--${dir}"><h3 class="takes__title">${esc(title)}` +
    (list.length
      ? `<a class="takes__all" href="?sort=gap${dir === 'up' ? '' : '&amp;dir=asc'}#list" data-gap-link="${dir === 'up' ? 'desc' : 'asc'}">` +
        `All ${count}<span class="vh"> in the list, biggest gap first</span><span class="takes__arrow" aria-hidden="true">→</span></a>`
      : '') +
    `</h3><p class="takes__note">${esc(note)}</p>` +
    (list.length ? `<ol class="takes__list">${list.map(row).join('')}</ol>` : `<p class="chart-empty">None yet.</p>`) +
    `</div>`;
  return (
    (stats.rated > 0 ? renderTilt(stats, source) : '') +
    `<div class="takes__cols">` +
    col('up', 'I rate higher', 'Titles I like far more than most people', takes.higher, stats.higher) +
    col('down', 'I rate lower', 'Titles most people like far more than I do', takes.lower, stats.lower) +
    `</div>` +
    `<p class="takes__key" aria-hidden="true"><span class="takes__dot takes__dot--them"></span>${esc(source)}'s score<span class="takes__dot takes__dot--me"></span>My score<span class="takes__range">on a scale from 0 to 100</span></p>`
  );
}

// ── Best titles per genre ────────────────────────────────────────────────────

/** The section's grid: the first genres, or all of them, and the comparison with the community as the last card. */
export function renderGenreBest(view: GenreView, all = false): string {
  if (view.cards.length === 0) return `<li class="chart-empty">Genre data is not available yet.</li>`;
  return renderGenreCards(view.cards.slice(0, view.shown), view.source) + (all ? renderGenreRest(view) : renderGenreGaps(view, view.shown));
}

/** What "Show 8 more genres" puts in the place of the comparison: the other genres, and the comparison after them. */
export const renderGenreRest = (view: GenreView): string => renderGenreCards(view.cards.slice(view.shown), view.source) + renderGenreGaps(view, view.cards.length);

/** The words on the button under the grid. */
export const genresMore = (view: GenreView, all: boolean): string => {
  const more = view.cards.length - view.shown;
  return all ? 'Show fewer' : `Show ${more} more ${more === 1 ? 'genre' : 'genres'}`;
};

/** Where I am kinder than the community and where I am harsher, a bar per genre. Each row opens the genre in the list. */
function renderGenreGaps({ gaps, source }: GenreView, cards: number): string {
  if (gaps.length === 0) return '';
  const name = COMMUNITY_NAME[source];
  // The line for "the same" stands where the longest bar on each side just fits.
  const [least, most] = [Math.min(0, ...gaps.map((g) => g.gap!)), Math.max(0, ...gaps.map((g) => g.gap!))];
  const place = (n: number): number => Math.round(((n - least) / (most - least || 1)) * 1000) / 10;
  const rows = gaps.map((g) => {
    const gap = g.gap!;
    return (
      `<li><a class="gcmp__row" href="?genre=${encodeURIComponent(g.genre)}#list" data-genre-link="${esc(g.genre)}" title="${esc(`${g.rated} rated: my mean ${g.mean.toFixed(1)}, ${name} ${g.them!.toFixed(1)}`)}">` +
      `<span class="gcmp__name">${esc(g.genre)}</span>` +
      `<span class="gcmp__track" aria-hidden="true"><i class="gcmp__bar gcmp__bar--${gap < 0 ? 'down' : 'up'}" style="inset-inline-start:${place(Math.min(0, gap))}%;inline-size:${Math.round((place(Math.max(0, gap)) - place(Math.min(0, gap))) * 10) / 10}%"></i></span>` +
      `<span class="gcmp__gap">${gap > 0 ? '+' : gap < 0 ? '−' : '±'}${Math.abs(gap).toFixed(1)}</span></a></li>`
    );
  });
  return (
    // It fills what the last row has left, of four cards or of three.
    `<li class="gcmp" style="--of4:${4 - (cards % 4)};--of3:${3 - (cards % 3)};--zero:${place(0)}%"><h3 class="gcmp__title">Me and ${esc(name)}</h3>` +
    `<p class="gcmp__note">My mean score against theirs</p><ol class="gcmp__list">${rows.join('')}</ol></li>`
  );
}

/** One card per genre: my three best as a hand of cards, the mean scores, how mine spread, and the titles. */
function renderGenreCards(groups: GenreBest[], source: CommunitySource): string {
  return groups
    .map((g, n) => {
      const tint = g.items[0]!.coverColor;
      const spread = g.spread.map((b) => `${b.name}: ${b.count}`).join(' · ');
      return (
        `<li class="gbest" style="--i:${n}${tint && /^#[0-9a-f]{6}$/.test(tint) ? `;--cover-tint:${tint}` : ''}">` +
        // The genre name is a link whose hit area covers the card; the titles inside stay above it.
        `<h3 class="gbest__name"><a class="gbest__open" href="?genre=${encodeURIComponent(g.genre)}#list" data-genre-link="${esc(g.genre)}">${esc(g.genre)}<span class="vh">: show all ${g.count} in the list</span></a>` +
        `<span class="gbest__count" aria-hidden="true">${g.count} titles<span class="gbest__arrow">→</span></span></h3>` +
        `<p class="gbest__mean" title="${esc(`${g.rated} rated · ${spread}`)}"><span>Mean<span class="gbest__word"> score</span> <strong>${g.mean.toFixed(1)}</strong></span>` +
        (g.them === null ? '' : `<span class="gbest__them">${esc(COMMUNITY_NAME[source])} <strong>${g.them.toFixed(1)}</strong></span>`) +
        `<span class="gbest__spread" role="img" aria-label="${esc(`Scores of ${g.rated} titles by tier: ${spread}`)}">` +
        `${g.spread.map((b) => `<i data-tier="${b.id}" style="flex-grow:${b.count}"></i>`).join('')}</span></p>` +
        `<ol class="gbest__list">` +
        g.items
          .map(
            (item, i) =>
              `<li class="${marks(item, 'gbest-item')}">` +
              `<div class="gbest-item__cover">${cover(item)}${ribbon(item)}</div>` +
              `<div class="gbest-item__row"><span class="gbest-item__rank" aria-hidden="true">${i + 1}</span>` +
              `<button class="gbest-item__title open-btn" type="button" data-open="${esc(item.key)}">${titleHtml(item)}</button>` +
              `${scoreChip(item.final)}</div></li>`,
          )
          .join('') +
        `</ol></li>`
      );
    })
    .join('');
}

// ── Rankings: favorite characters and best episodes ─────────────────────────
//
// Both sections put the ones I scored highest on large cards (five characters, four episodes), the
// other scored ones in numbered rows, and below them the picks I have not scored yet. Only about
// two screens of each go into the page; "Show all" renders the rest in the browser.

/** How many entries a list shows before "Show all"; the browser rounds it up to whole rows. */
const ROWS_SHOWN = 9;
/** Entries in the page beyond that number, so that there is something to round up with. */
const SPARE = 8;

/** A list in a section that is cut to `target` entries until all of it is asked for. */
function cutList(tag: 'ol' | 'ul', cls: string, attrs: string, entries: string[], target: number, all: boolean): string {
  if (entries.length === 0) return '';
  const html = all
    ? entries
    : entries.slice(0, target + SPARE).map((li, i) => (i < target ? li : li.replace('<li ', '<li data-cut ')));
  return `<${tag} class="${cls}"${attrs}${all ? '' : ` data-target="${target}"`}>${html.join('')}</${tag}>`;
}

interface RankEntry {
  /** The title whose panel it opens. */
  item: ViewItem;
  score: number | null;
  /** Already escaped HTML; `sub` is the whole line under the name. */
  name: string;
  sub: string;
  picture: string;
}

/** A numbered row, or without `rank` the same row for a pick I have not scored. */
function rankRow(e: RankEntry, rank: number | null): string {
  return (
    `<li class="rk-row"${tintStyle(e.item)}>` +
    (rank === null ? '' : `<span class="rk-row__num"><span class="vh">Rank </span>${rank}</span>`) +
    `<div class="rk-row__pic">${e.picture}</div>` +
    `<div class="rk-row__body"><button class="rk__name open-btn" type="button" data-open="${esc(e.item.key)}">${e.name}</button>` +
    `${e.sub}</div>` +
    (e.score === null ? '' : tierBadge(e.score, true)) +
    `</li>`
  );
}

/** The places after the large cards, as numbered rows. */
function rankRows(ranked: RankEntry[], from: number, all: boolean): string {
  const rows = ranked.slice(from).map((e, i) => rankRow(e, from + i + 1));
  return cutList('ol', 'rk-rows', ` start="${from + 1}"`, rows, ROWS_SHOWN, all);
}

/** The heading over the picks without a score; only needed below a ranking. */
const unscoredHead = (ranked: number, rest: number): string => (ranked > 0 && rest > 0 ? '<h3 class="rk-rest">Not scored yet</h3>' : '');

/** "12 ranked, 161 not scored yet", or what the order is while nothing has a score. */
const picksNote = (what: string, ranked: number, total: number): string =>
  ranked === 0
    ? `${total} ${what}${total === 1 ? '' : 's'}, from my best-rated titles down`
    : `${ranked} ranked${total > ranked ? `, ${total - ranked} not scored yet` : ''}`;
export const charactersNote = (chars: FavoriteCharacter[]): string =>
  picksNote('character', chars.filter((c) => c.score !== null).length, chars.length);
export const episodesNote = (items: ViewItem[]): string =>
  picksNote('episode', items.filter((i) => i.bestEpisodeScore !== null).length, items.length);

/** AniList serves character pictures about 230px wide next to the ~100px ones. */
const largePortrait = (url: string): string => url.replace('/character/medium/', '/character/large/');

/**
 * The title a character is from. When I picked them for more, the line is a <details> that opens a
 * small list of all of them over the page; each opens its own panel. One list is open at a time (`name`).
 * As a `badge` it is the "+1" alone, for a portrait with the title on a line of its own.
 */
function fromTitles(c: FavoriteCharacter, badge = false): string {
  const [first, ...others] = c.items;
  if (others.length === 0) return badge ? '' : `<span class="rk__sub">${titleHtml(first!)}</span>`;
  const words = `and ${others.length} more title${others.length === 1 ? '' : 's'}`;
  return (
    `<details class="also${badge ? ' also--badge' : ''}" name="also"><summary title="Show every title">${badge ? '' : `<span class="also__first">${titleHtml(first!)}</span>`}` +
    `<span class="also__more"><span aria-hidden="true">+${others.length}</span><span class="vh">${words}</span></span></summary>` +
    `<ul class="also__list">${c.items.map((i) => `<li><button type="button" data-open="${esc(i.key)}">${titleHtml(i)}</button></li>`).join('')}</ul></details>`
  );
}

/** How many characters stand on cards of their own. */
const CARDS = 5;

/** One of the characters I scored highest: a card with the whole portrait, their name, title and score on it. */
function characterCard(c: FavoriteCharacter, idx: number): string {
  const top = tierFor(c.score)?.id === TOP_TIER_ID;
  return (
    `<li class="cc cc--${idx + 1}${top ? ' cc--top' : ''}" style="--i:${idx};${tintOf(c.items[0]!)}"><div class="cc__card">` +
    `<div class="cc__pic"><img class="cc__img" src="${esc(largePortrait(c.image))}" width="230" height="345" alt="" loading="lazy" decoding="async" data-initial="${esc(initialOf(c.name))}"></div>` +
    `<div class="cc__body"><span class="vh">Rank ${idx + 1}: </span>` +
    `<button class="cc__name open-btn" type="button" data-open="${esc(c.items[0]!.key)}">${esc(c.name)}</button>` +
    `${fromTitles(c)}${tierBadge(c.score)}</div>` +
    `<span class="cc__num" aria-hidden="true">${idx + 1}</span></div></li>`
  );
}

/** The characters without a score as round portraits; the ring takes the main color of the cover of their best-rated title. */
export function renderPortraits(chars: FavoriteCharacter[], all = false, order: CharacterOrder = 'rated'): string {
  const rest = unscoredCharacters(chars, order).map(
    (c) =>
      `<li class="char"${tintStyle(c.items[0]!)}>` +
      `<img class="char__img" src="${esc(c.image)}" width="96" height="96" alt="" loading="lazy" decoding="async" data-initial="${esc(initialOf(c.name))}">` +
      `<button class="char__name open-btn" type="button" data-open="${esc(c.items[0]!.key)}">${esc(c.name)}</button>` +
      `<span class="char__titles"><span class="char__from">${titleHtml(c.items[0]!)}</span>` +
      // On hover the title in full, over the cut-off line (sighted users only: the line above says it already).
      `<span class="char__full" aria-hidden="true">${titleHtml(c.items[0]!)}</span></span>` +
      `${fromTitles(c, true)}</li>`,
  );
  return cutList('ul', 'chars', '', rest, Math.max(6, 17 - (chars.length - rest.length)), all);
}

const CHARACTER_ORDERS: [CharacterOrder, string, string][] = [
  ['rated', 'Best titles', 'From my best-rated titles down'],
  ['titles', 'Most titles', 'The ones I picked for the most titles first'],
  ['name', 'A–Z', 'By name'],
];
/** With fewer portraits than this there is nothing to look for, so no orders to choose from. */
const ORDER_FROM = 13;

/** My favorite characters: the best on cards, the next ones as rows, then the unscored ones as round portraits. */
export function renderCharacters(chars: FavoriteCharacter[], all = false, order: CharacterOrder = 'rated'): string {
  if (chars.length === 0) return `<p class="chart-empty">No favorite characters yet.</p>`;
  const scored = chars.filter((c) => c.score !== null);
  const rest = chars.length - scored.length;
  const rows = scored.map(
    (c): RankEntry => ({
      item: c.items[0]!,
      score: c.score,
      name: esc(c.name),
      sub: fromTitles(c),
      picture: `<img class="rk__portrait" src="${esc(c.image)}" width="48" height="48" alt="" loading="lazy" decoding="async" data-initial="${esc(initialOf(c.name))}">`,
    }),
  );
  const tabs =
    rest < ORDER_FROM
      ? ''
      : `<div class="tabs chars-tabs" role="group" aria-label="Order of the characters without a score">` +
        CHARACTER_ORDERS.map(
          ([id, name, title]) => `<button class="tab" type="button" data-order="${id}" aria-pressed="${id === order}" title="${title}">${name}</button>`,
        ).join('') +
        `</div>`;
  const head = unscoredHead(scored.length, rest);
  return (
    (scored.length ? `<ol class="ccs">${scored.slice(0, CARDS).map(characterCard).join('')}</ol>` : '') +
    rankRows(rows, CARDS, all) +
    (head || tabs ? `<div class="chars-head">${head}${tabs}</div>` : '') +
    renderPortraits(chars, all, order)
  );
}

/** How many episodes are frames of the film strip. */
const FRAMES = 4;

const episodeName = (item: ViewItem): string => (item.bestEpisodeTitle ? esc(item.bestEpisodeTitle) : `Episode ${item.bestEpisode}`);
/** "Episode 6 of 14", or without the length of the season when it is not known. */
const episodeOf = (item: ViewItem): string =>
  `Episode ${item.bestEpisode}${item.total !== null && item.total >= item.bestEpisode! ? ` of ${item.total}` : ''}`;

/**
 * The cover cropped to the shape of a video, with the number of the episode in its corner and a
 * bar along the lower edge, filled up to where the episode lies in its season.
 */
function episodeFrame(item: ViewItem, large = false): string {
  const known = item.total !== null && item.total >= item.bestEpisode!;
  return (
    `<div class="frame"><div class="frame__pic">${cover(item, large ? { large: true, sizes: '320px' } : {})}</div>` +
    `<span class="frame__ep" aria-hidden="true">EP ${item.bestEpisode}</span>` +
    (known ? `<span class="frame__bar" aria-hidden="true"><i style="inline-size:${Math.round((item.bestEpisode! / item.total!) * 1000) / 10}%"></i></span>` : '') +
    `</div>`
  );
}

/** One of the episodes I scored highest, as a frame of the film strip with its name, title and score below. */
const episodeCard = (item: ViewItem, idx: number): string =>
  `<li class="ep ep--${idx + 1}"${tintStyle(item)}>` +
  `<div class="ep__film">${episodeFrame(item, true)}<span class="ep__num" aria-hidden="true">${idx + 1}</span></div>` +
  `<div class="ep__body"><span class="vh">Rank ${idx + 1}: </span>` +
  `<button class="ep__name open-btn" type="button" data-open="${esc(item.key)}">${episodeName(item)}</button>` +
  `<span class="ep__title">${titleHtml(item)}</span><span class="ep__of">${episodeOf(item)}</span>${tierBadge(item.bestEpisodeScore)}</div></li>`;

const PLACES: Record<SeasonPlace, { label: string; one: string; many: string }> = {
  first: { label: 'First', one: 'is the first episode', many: 'are the first episode' },
  early: { label: 'Early', one: 'comes early in the season', many: 'come early in the season' },
  middle: { label: 'Middle', one: 'comes from the middle of the season', many: 'come from the middle of the season' },
  late: { label: 'Late', one: 'comes late in the season', many: 'come late in the season' },
  finale: { label: 'Finale', one: 'is the finale', many: 'are the finale' },
};
/** With fewer episodes than this the chart would say nothing. */
const PLACES_FROM = 8;

/**
 * Where in the season my best episodes fall: a small tile per episode in the color of its cover.
 * A tile opens its title for the mouse; everything in it is in the lists as well, so for a screen
 * reader the chart is one picture with a description.
 */
function renderPlaces(items: ViewItem[]): string {
  const by = episodesByPlace(items);
  const total = SEASON_PLACES.reduce((n, p) => n + by[p].length, 0);
  if (total < PLACES_FROM) return '';
  // Of two places with as many, the later one.
  const top = SEASON_PLACES.reduce((best, p) => (by[p].length >= by[best].length ? p : best));
  const tile = (i: ViewItem): string =>
    `<span class="places__tile"${tintStyle(i)} data-open="${esc(i.key)}" title="${esc(`${i.bestEpisodeTitle ?? `Episode ${i.bestEpisode}`} · ${i.title}, episode ${i.bestEpisode} of ${i.total}`)}"></span>`;
  return (
    `<div class="places"><p class="places__sum"><strong>${by[top].length}</strong><span>of ${total} ${by[top].length === 1 ? PLACES[top].one : PLACES[top].many}</span></p>` +
    `<div class="places__chart" role="img" aria-label="${esc(`Where in the season my best episodes fall. ${SEASON_PLACES.map((p) => `${PLACES[p].label}: ${by[p].length}`).join(', ')}.`)}">` +
    SEASON_PLACES.map(
      (p) =>
        `<div class="places__col"><div class="places__tiles">${by[p].map(tile).join('')}</div>` +
        `<span class="places__label">${PLACES[p].label} <b>${by[p].length}</b></span></div>`,
    ).join('') +
    `</div></div>`
  );
}

/** The best episode of each title I picked one for (see bestEpisodes): a film strip, the rest as rows. */
export function renderEpisodes(items: ViewItem[], all = false): string {
  if (items.length === 0) return `<p class="chart-empty">No best episodes yet.</p>`;
  const row = (item: ViewItem): RankEntry => ({
    item,
    score: item.bestEpisodeScore,
    name: episodeName(item),
    sub: `<span class="rk__sub"><span class="vh">${episodeOf(item)}, </span>${titleHtml(item)}</span>`,
    picture: episodeFrame(item),
  });
  const ranked = items.filter((i) => i.bestEpisodeScore !== null);
  const rest = items.filter((i) => i.bestEpisodeScore === null).map((i) => rankRow(row(i), null));
  return (
    (ranked.length ? `<ol class="film">${ranked.slice(0, FRAMES).map(episodeCard).join('')}</ol>` : '') +
    rankRows(ranked.map(row), FRAMES, all) +
    renderPlaces(items) +
    unscoredHead(ranked.length, rest.length) +
    cutList('ul', 'rk-rows', '', rest, Math.max(6, 11 - ranked.length), all)
  );
}

// ── Tier list view ───────────────────────────────────────────────────────────

/** The list as a tier list: one row per tier, its covers in score order. Unrated titles come last. */
export function renderTierList(items: ViewItem[]): string {
  const byScore = (a: ViewItem, b: ViewItem) => (b.final ?? 0) - (a.final ?? 0) || a.title.localeCompare(b.title);
  const groups = [
    ...TIERS.map((t) => ({ id: t.id, name: t.name, label: t.label, items: items.filter((i) => i.tierId === t.id) })),
    { id: 'none', name: '–', label: 'Not rated', items: items.filter((i) => i.tierId === null) },
  ].filter((g) => g.items.length > 0);
  return groups
    .map(
      (g) =>
        `<section class="tl__row"${g.id === 'none' ? ' data-none' : ` data-tier="${g.id}"`} aria-label="${esc(`${g.name} ${g.label}, ${g.items.length} titles`)}">` +
        `<div class="tl__label${g.id === TOP_TIER_ID ? ' tl__label--top' : ''}" aria-hidden="true">` +
        `<span class="tl__name">${esc(g.name)}</span><span class="tl__sub">${esc(g.label)}</span><span class="tl__count">${g.items.length}</span></div>` +
        `<ul class="tl__items">` +
        [...g.items]
          .sort(byScore)
          .map(
            (item) =>
              `<li class="${marks(item, 'tl-item')}">` +
              `<button class="tl-item__open" type="button" data-open="${esc(item.key)}" title="${esc(`${item.title}${item.final === null ? '' : ` · ${item.final}`}`)}">` +
              `<span class="tl-item__cover">${cover(item)}${ribbon(item, false)}</span>` +
              `<span class="vh">${esc(item.title)}${item.final === null ? '' : `, ${item.final}`}${item.highlight ? ', honorable mention' : ''}</span>` +
              `</button></li>`,
          )
          .join('') +
        `</ul></section>`,
    )
    .join('');
}

// ── Details panel ────────────────────────────────────────────────────────────

/** Everything about one title, for the panel that opens from any row, card or cover. */
export function renderDetails(item: ViewItem): string {
  const c = communityOf(item);
  const meta = [item.type, item.year, item.studio].filter(Boolean).map(esc).join(' · ');
  const fact = (label: string, value: string): string => `<div class="details__fact"><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
  const length =
    item.duration === null ? null : item.type === 'Movie' ? `${Math.round(item.duration)} min` : `${Math.round(item.duration)} min per episode`;
  const facts = [
    fact('Status', `<span class="dot dot--${statusSlug(item.status)}" aria-hidden="true"></span>${esc(item.status)}`),
    fact('Progress', progressBar(item)),
    length ? fact('Length', esc(length)) : '',
    item.genres.length ? fact('Genres', esc(item.genres.join(', '))) : '',
  ].join('');
  const community = c
    ? `<p class="details__community"><span>${esc(COMMUNITY_NAME[c.source])} community</span><strong>${c.score}</strong>${gapChip(item)}</p>`
    : '';
  const favorite = item.favoriteCharacter
    ? `<div class="details__fav">` +
      (item.favoriteCharacterImage
        ? `<img class="details__fav-img" src="${esc(item.favoriteCharacterImage)}" width="48" height="48" alt="" loading="lazy" decoding="async" data-initial="${esc(initialOf(item.favoriteCharacter))}">`
        : '') +
      `<p><span class="fav__label">Favorite character</span><span class="details__fav-name">${esc(item.favoriteCharacter)}</span></p>${scoreChip(item.favoriteCharacterScore)}</div>`
    : '';
  const best = item.bestEpisode
    ? `<div class="details__fav">` +
      `<span class="ep-tile" aria-hidden="true"><span class="ep-tile__ep">EP</span><span class="ep-tile__num">${item.bestEpisode}</span></span>` +
      `<p><span class="fav__label">Best episode</span><span class="details__fav-name">` +
      (item.bestEpisodeTitle
        ? `<span class="vh">Episode ${item.bestEpisode}: </span>${esc(item.bestEpisodeTitle)}`
        : `Episode ${item.bestEpisode}`) +
      `</span></p>${scoreChip(item.bestEpisodeScore)}</div>`
    : '';
  const tags = item.tags.length ? `<ul class="chips" aria-label="Tags">${item.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  const review = item.review ? `<div class="details__review"><h3>Review</h3><p>${esc(item.review)}</p></div>` : '';
  const quote = item.quote
    ? `<figure class="details__quote"><blockquote><p>${esc(item.quote)}</p></blockquote>` +
      (item.quoteBy ? `<figcaption>${esc(item.quoteBy)}</figcaption>` : '') +
      `</figure>`
    : '';
  return (
    `<div class="${marks(item, 'details')}"${item.tierId ? ` data-tier="${item.tierId}"` : ''}>` +
    `<button class="icon-btn details__close" type="button" data-close aria-label="Close">` +
    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` +
    `<div class="details__cover">${cover(item, { large: true, eager: true, sizes: '260px' })}${ribbon(item)}${ring(item)}</div>` +
    `<div class="details__body">` +
    (meta ? `<p class="details__meta">${meta}</p>` : '') +
    `<h2 class="details__title" id="details-title">${titleHtml(item)}</h2>` +
    (hasEn(item) ? `<p class="details__alt">${altTitleHtml(item)}</p>` : '') +
    `<div class="details__score">${tierBadge(item.final)}${mentionChip(item)}</div>` +
    community +
    `<dl class="details__facts">${facts}</dl>` +
    (favorite || best ? `<div class="details__picks">${favorite}${best}</div>` : '') +
    quote +
    tags +
    review +
    `<p class="details__links">${malButton(item)}` +
    `<button class="mal-link copy-link" type="button" data-copy-link>Copy link</button>` +
    `<span class="copy-link__done" role="status"></span></p>` +
    `</div></div>`
  );
}
