/**
 * HTML string templates shared by the static build and the browser.
 * The page is rendered once at build time; the client re-uses the same functions
 * when filters change or fresh annotations arrive, so both always agree.
 * Every value that comes from data goes through esc().
 */
import { PERFECT_LABEL, PERFECT_SCORE, tierById, tierFor, TOP_TIER_ID } from '../config/rating';
import { genreCounts, typeCounts, type Activity, type Stats, type ViewItem } from './model';
import { statusSlug } from './query';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, (ch) => ESC[ch]!);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym: string): string => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const fmt = (n: number): string => n.toLocaleString('en-US');

const CROWN =
  '<svg class="tier__crown" width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<path d="M2.5 7.5l5 4.2L12 4l4.5 7.7 5-4.2L19.4 19H4.6z"/></svg>';

/** `S · 92 · Exceptional`. `compact` drops the label. A perfect 100 wears a crown and its own label. */
export function tierBadge(score: number | null, compact = false): string {
  const tier = tierFor(score);
  if (!tier || score === null) return `<span class="tier tier--none">${compact ? '–' : 'Not rated'}</span>`;
  const perfect = score === PERFECT_SCORE && tier.id === TOP_TIER_ID;
  const label = perfect ? PERFECT_LABEL : tier.label;
  const look = tier.id === TOP_TIER_ID ? (perfect ? ' tier--top tier--perfect' : ' tier--top') : '';
  return (
    `<span class="tier${look}" data-tier="${tier.id}" title="${esc(`${tier.name} · ${score} · ${label}`)}">` +
    `<span class="tier__name">${perfect ? CROWN : ''}${esc(tier.name)}</span>` +
    `<span class="tier__num">${score}</span>` +
    (compact ? `<span class="vh"> ${esc(label)}</span>` : `<span class="tier__label">${esc(label)}</span>`) +
    `</span>`
  );
}

/**
 * Extra class names for a card. The top tier has its own look, a perfect 100 a stronger one;
 * a title I highlighted by hand gets a quieter version of it.
 */
const marks = (item: ViewItem, base: string): string =>
  base +
  (item.tierId === TOP_TIER_ID ? ` ${base}--top` : '') +
  (item.final === PERFECT_SCORE ? ` ${base}--perfect` : '') +
  (item.highlight ? ` ${base}--highlight` : '');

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
  const imgs = run.map((i) => `<img src="${esc(i.image)}" width="225" height="318" alt="" loading="lazy" decoding="async">`).join('');
  return `<div class="hero__track">${imgs}${imgs}</div>`;
}

/** A small gold rosette after the score of a title I gave an honorable mention. */
export const mentionChip = (item: Pick<ViewItem, 'highlight'>): string =>
  item.highlight
    ? `<span class="mention" title="Honorable mention"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
      `<path d="M12 2l2.4 2.1 3.2-.3.9 3.1 2.8 1.6-1.2 3 1.2 3-2.8 1.6-.9 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.9-3.1-2.8-1.6 1.2-3-1.2-3 2.8-1.6.9-3.1 3.2.3z" opacity=".35"/>` +
      `<path d="M12 6.2l1.7 3.5 3.9.6-2.8 2.7.7 3.8L12 15l-3.5 1.8.7-3.8-2.8-2.7 3.9-.6z"/></svg>` +
      `<span class="vh">Honorable mention</span></span>`
    : '';

/** How far along 1–100 a score is, as a thin bar in its tier color. */
export function scoreMeter(score: number | null): string {
  const tier = tierFor(score);
  if (!tier || score === null) return '';
  return `<span class="meter" data-tier="${tier.id}" aria-hidden="true"><span class="meter__fill" style="inline-size:${score}%"></span></span>`;
}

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
  else if (small && !eager) srcset = ` srcset="${esc(small)} 100w, ${esc(item.image)} 230w" sizes="auto"`;
  return (
    `<img class="cover" src="${esc(item.image)}"${srcset} width="225" height="318" alt="${esc(item.title)} cover"` +
    ` loading="${eager ? 'eager' : 'lazy'}" decoding="async"${priority ? ' fetchpriority="high"' : ''}>`
  );
}

/** Small "MAL" button next to a title. It opens the title's MyAnimeList page in a new tab. */
export const malButton = (item: ViewItem): string =>
  `<a class="mal-link" href="${esc(malUrl(item))}" target="_blank" rel="noopener" aria-label="MAL page of ${esc(item.title)}, opens in a new tab">MAL` +
  `<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M4.5 2.5h5v5M9.5 2.5l-7 7"/></svg></a>`;

const progressText = (item: ViewItem): string => `${item.watched} / ${item.total ?? '?'}`;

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
  const stat = (label: string, value: string, note = ''): string =>
    `<div class="stat"><dt class="stat__label">${esc(label)}</dt><dd class="stat__value">${value}` +
    (note ? `<span class="stat__note">${note}</span>` : '') +
    `</dd></div>`;
  return [
    stat('Anime', fmt(s.total)),
    stat('Completed', fmt(s.completed)),
    stat('Episodes', fmt(s.episodes)),
    stat('Hours watched', s.hours === null ? '–' : fmt(s.hours), s.hours === null ? '' : `${(s.hours / 24).toFixed(1)} days`),
    stat(
      'Mean score',
      s.meanScore === null ? '–' : s.meanScore.toFixed(1),
      tier ? `${esc(tier.name)} · ${esc(tier.label)} · ${s.rated} rated` : '',
    ),
    stat('Top genre', s.topGenre ? esc(s.topGenre.name) : '–', s.topGenre ? `${s.topGenre.count} titles` : ''),
  ].join('');
}

// ── Currently watching ───────────────────────────────────────────────────────

export function renderWatching(shown: ViewItem[], totalWatching: number): string {
  if (shown.length === 0) return `<li class="watch-empty">Nothing in progress right now.</li>`;
  // The first cards are on screen (or nearly) at load: fetch them right away, the very first with priority.
  const cards = shown.map(
    (item, idx) =>
      `<li class="${marks(item, 'watch-card')}">` +
      `<div class="watch-card__cover">${cover(item, { eager: idx < 3, priority: idx === 0 })}</div>` +
      `<span class="watch-card__title">${esc(item.title)}</span>` +
      progressBar(item) +
      `<span class="card-foot">${item.final === null ? '' : tierBadge(item.final, true)}${mentionChip(item)}${malButton(item)}</span>` +
      `</li>`,
  );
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
export function renderTop(items: ViewItem[]): string {
  if (items.length === 0) return `<li class="top-empty">No rated titles yet.</li>`;
  return items
    .map((item, idx) => {
      const rank = idx + 1;
      const podium = rank <= 3;
      const meta = [item.titleEn, item.type, item.year, item.studio].filter(Boolean).map(esc).join(' · ');
      const body =
        `<div class="top-item__body">` +
        `<p class="title-line"><span class="vh">Rank ${rank}: </span><span class="top-item__title">${esc(item.title)}</span>${malButton(item)}</p>` +
        (meta && rank === 1 ? `<p class="top-item__meta">${meta}</p>` : '') +
        `<span class="badge-row">${tierBadge(item.final, !podium)}${mentionChip(item)}</span>` +
        `</div>`;
      if (!podium) {
        return (
          `<li class="${marks(item, 'top-item')}">` +
          `<span class="top-item__rank" aria-hidden="true">${rank}</span>` +
          `<div class="top-item__cover">${cover(item)}</div>` +
          body +
          `</li>`
        );
      }
      return (
        `<li class="${marks(item, 'top-item')} top-item--podium top-item--p${rank}">` +
        `<div class="top-item__cover">${cover(item, { large: true, sizes: rank === 1 ? '(min-width: 720px) 230px, 150px' : '(min-width: 720px) 170px, 110px' })}</div>` +
        body +
        `<span class="top-item__step" aria-hidden="true"><span class="top-item__rank">${rank}</span></span>` +
        `</li>`
      );
    })
    .join('');
}

// ── Full list ────────────────────────────────────────────────────────────────

export function renderItem(item: ViewItem): string {
  const meta = [item.titleEn, item.type, item.year, item.studio].filter(Boolean).map(esc).join(' · ');
  const chips = item.tags.length
    ? `<ul class="chips" aria-label="Tags">${item.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
    : '';
  // The favorite character is always visible; only the longer review sits behind an expandable line.
  const favorite = item.favoriteCharacter
    ? `<p class="fav">` +
      (item.favoriteCharacterImage
        ? `<img class="fav__avatar" src="${esc(item.favoriteCharacterImage)}" width="28" height="28" alt="" loading="lazy" decoding="async">`
        : '') +
      `<span class="fav__label">Favorite character</span><span class="fav__name">${esc(item.favoriteCharacter)}</span></p>`
    : '';
  const note = item.review
    ? `<details class="note"><summary>Review</summary><div class="note__body"><p>${esc(item.review)}</p></div></details>`
    : '';
  return (
    `<li class="${marks(item, 'item')}" data-key="${esc(item.key)}">` +
    `<div class="item__cover">${cover(item)}</div>` +
    `<div class="item__body">` +
    `<p class="title-line"><span class="item__title">${esc(item.title)}</span>${malButton(item)}</p>` +
    (meta ? `<p class="item__meta">${meta}</p>` : '') +
    favorite +
    chips +
    note +
    `</div>` +
    `<span class="item__status"><span class="dot dot--${statusSlug(item.status)}" aria-hidden="true"></span>${esc(item.status)}</span>` +
    `<span class="item__progress"><span class="vh">Progress </span>${esc(progressText(item))}</span>` +
    `<span class="item__score"><span class="badge-row">${tierBadge(item.final)}${mentionChip(item)}</span>${scoreMeter(item.final)}</span>` +
    `<span class="item__mal"><span class="vh">MAL score </span>${item.malScore === null ? '–' : item.malScore.toFixed(2)}</span>` +
    `</li>`
  );
}

export const renderItems = (items: ViewItem[]): string => items.map(renderItem).join('');

// ── Charts ───────────────────────────────────────────────────────────────────

export interface BarRow {
  label: string;
  value: number;
  /** Secondary text after the label, e.g. a tier label. */
  sub?: string;
  /** Tier id: the bar takes that tier's color. Without it the bar uses the single chart hue. */
  tier?: string;
}

/**
 * Ranked horizontal bars: label, thin bar on a shared baseline, value at the tip.
 * Every value is printed, so the list is its own table view.
 */
export function barList(rows: BarRow[], total: number): string {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return rows
    .map((r) => {
      const share = total > 0 ? Math.round((r.value / total) * 100) : 0;
      const tier = r.tier ? ` data-tier="${esc(r.tier)}"` : '';
      return (
        `<li class="bars__row" title="${esc(`${r.label}: ${r.value} (${share}%)`)}">` +
        `<span class="bars__label">${esc(r.label)}${r.sub ? `<span class="bars__sub"> ${esc(r.sub)}</span>` : ''}</span>` +
        `<span class="bars__plot"><span class="bars__bar"${tier} style="--v:${(r.value / max).toFixed(4)}"></span>` +
        `<span class="bars__value">${fmt(r.value)}</span></span>` +
        `</li>`
      );
    })
    .join('');
}

/** Titles by format. */
export function renderTypeChart(items: ViewItem[]): string {
  return `<ul class="bars">${barList(typeCounts(items).map((t) => ({ label: t.name, value: t.count })), items.length)}</ul>`;
}

/** Most common genres among titles I have started. */
export function renderGenreChart(items: ViewItem[]): string {
  const genres = genreCounts(items);
  if (genres.length === 0) return '<p class="chart-empty">Genre data is not available yet.</p>';
  const started = items.filter((i) => i.status !== 'Plan to Watch').length;
  return `<ul class="bars">${barList(genres.slice(0, 12).map((g) => ({ label: g.name, value: g.count })), started)}</ul>`;
}

/** `<option>`s for a filter select, keeping the first "all" option. */
export const renderOptions = (allLabel: string, values: string[]): string =>
  `<option value="">${esc(allLabel)}</option>` + values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');

export function renderTierChart(counts: { id: string; name: string; label: string; count: number }[]): string {
  const total = counts.reduce((s, c) => s + c.count, 0);
  return barList(
    counts.map((c) => ({ label: c.name, sub: tierById(c.id)?.label ?? c.label, value: c.count, tier: c.id })),
    total,
  );
}

/** Round an axis maximum up to a clean number with a clean midpoint. */
export function niceMax(n: number): number {
  if (n <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(n));
  for (const step of [1, 2, 4, 5, 10]) if (n <= step * pow) return step * pow;
  return 10 * pow;
}

/** Column chart: titles added to the list per month. One series, so no legend. */
export function renderActivity({ months, bulk }: Activity): string {
  if (months.length === 0) return `<p class="chart-empty">No dates yet.</p>`;
  const max = niceMax(Math.max(...months.map((m) => m.count)));
  const cols = months
    .map((m) => {
      const h = m.count === 0 ? 0 : Math.max(1.5, (m.count / max) * 100);
      const january = m.month.endsWith('-01');
      return (
        `<li class="cols__col${january ? ' cols__col--year' : ''}" data-tip="${esc(`${monthLabel(m.month)}|${m.count}`)}">` +
        `<span class="cols__bar" style="block-size:${h.toFixed(2)}%"></span>` +
        (january ? `<span class="cols__tick">${m.month.slice(0, 4)}</span>` : '') +
        `</li>`
      );
    })
    .join('');
  const rows = months.map((m) => `<tr><th scope="row">${monthLabel(m.month)}</th><td>${m.count}</td></tr>`).join('');
  const bulkNote = bulk
    ? `<p class="chart-note">Not shown: ${bulk.count} titles added in one bulk import on ${Number(bulk.date.slice(8, 10))} ${monthLabel(bulk.date)}.</p>`
    : '';
  return (
    `<div class="cols" role="img" aria-label="${esc(`Column chart of titles added per month, ${monthLabel(months[0]!.month)} to ${monthLabel(months.at(-1)!.month)}. The data table follows.`)}">` +
    `<div class="cols__axis" aria-hidden="true"><span>${max}</span><span>${max / 2}</span><span>0</span></div>` +
    `<ol class="cols__plot" aria-hidden="true">${cols}</ol>` +
    `<div class="cols__tip" hidden></div>` +
    `</div>` +
    bulkNote +
    `<details class="chart-table"><summary>Show as table</summary><div class="chart-table__scroll"><table>` +
    `<thead><tr><th scope="col">Month</th><th scope="col">Titles added</th></tr></thead><tbody>${rows}</tbody></table></div></details>`
  );
}
