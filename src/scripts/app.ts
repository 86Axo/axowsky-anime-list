import { annotationsFingerprint, sanitizeAnnotationMap } from '../lib/annotations';
import { entriesFingerprint, keepCommunity, mergeEntries, sanitizeEntries, type ManualEntry } from '../lib/entries';
import {
  annotate,
  computeStats,
  drawPool,
  bestEpisodes,
  favoriteCharacters,
  gapStats,
  hotTakes,
  statusCounts,
  topRated,
  type ListItem,
  type CharacterOrder,
  type ViewItem,
} from '../lib/model';
import {
  applyState,
  matching,
  searchList,
  DEFAULT_DIR,
  DEFAULT_STATE,
  isDefaultFilter,
  listHeads,
  PAGE_SIZE,
  parseState,
  stateToQuery,
  type ListState,
  type SortKey,
  type ViewMode,
  VIEW_MODES,
} from '../lib/query';
import {
  largeCover,
  charactersNote,
  episodesNote,
  renderCharacters,
  renderPortraits,
  SPARE,
  renderEpisodes,
  renderDetails,
  renderHotTakes,
  renderHeroCovers,
  renderOptions,
  renderRows,
  spreadHeight,
  tierSpread,
  renderStats,
  renderTierList,
} from '../lib/render';
import type { AirDates } from '../lib/community';
import { groupBySeries, seriesOf, type SeriesMap } from '../lib/series';
import { sharePath } from '../lib/share';
import { ANIME_TYPES, STATUSES, type AnnotationMap } from '../lib/types';
import { sectionMenu } from './menu';
import { countUp, ENDLESS_EFFECTS, flipCovers, flipRows, NEAR_SCREEN, reducedMotion, revealOnce, runOnlyOnScreen, tabGlider } from './motion';
import type { Charts } from './charts';
import { pickColumns } from './columns';
import { genreSection } from './genres';
import type { Wall } from './wall';
import { topSection } from './top';
import { watchingSection } from './watching';
import { initThemeToggle, initTitlesToggle } from './theme';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// The theme toggle must not wait for the data, and neither does the motion of the header and podium.
initThemeToggle();
initTitlesToggle();
runOnlyOnScreen(ENDLESS_EFFECTS);

sectionMenu(document.querySelector<HTMLElement>('.nav')!);
// The status tabs, the filter by tier and the tabs of "Currently watching" fade out at the right edge only while more of them is hidden there.
for (const row of [$('status-tabs'), $('filter-tier'), $('watch-tabs')]) {
  const hasMore = () => row.toggleAttribute('data-more', row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
  row.addEventListener('scroll', hasMore, { passive: true });
  // Also reports once at the start, when the layout is known.
  if ('ResizeObserver' in window) new ResizeObserver(hasMore).observe(row);
}
// The arrows of "Currently watching" work at once; its tabs and order, and the tabs of the Top 10 and the genres, need the list.
let listReady = false;
const watching = watchingSection(() => (listReady ? items : []));
const topCards = topSection(() => (listReady ? items : []), () => series);
const genreCards = genreSection(() => (listReady ? items : []));

// The stats as rendered, before the count-up changes their text: fresh notes redraw them only if they differ.
let statsHtml = $('stats').innerHTML;
countUp($('stats'));
// A quarter of it, so that a phone held sideways can show that much as well.
revealOnce($('top-list'), 0.25);
revealOnce($('genre-best'), 0.15, genreCards.deal);
const takes = document.getElementById('hot-takes'); // null without community scores
revealOnce(takes, 0.2);
if (takes) {
  pickColumns(takes, {
    card: '.tilt',
    chart: '.tilt__chart',
    column: '.tilt__step',
    says: '.tilt__says',
    pick: '.tilt__pick',
    sentence: (says, link) => `${says}. ${link}`,
    link: (at) => `?q=gap:${at}&amp;sort=gap${Number(at) < 0 ? '&amp;dir=asc' : ''}`,
  });
}
pickColumns($('eps'), {
  card: '.places',
  chart: '.places__chart',
  column: '.places__col',
  says: '.places__says',
  pick: '.places__pick',
  sentence: (says, link) => says.replace(/<\/span>$/, ` ${link}</span>`),
  link: (place) => `?q=best:${place}`,
});
// The cards of the best characters lie face down until then; `is-dealt` clears that away afterwards.
revealOnce($('chars'), 0.2, () => setTimeout(() => $('chars').classList.add('is-dealt'), 1400));
revealOnce($('eps'), 0.2);
// First place comes up last. From then on the floor need not cut anything off (see global.css).
$('top-list').addEventListener('transitionend', (e) => {
  if (e.propertyName === 'translate' && (e.target as Element).matches('.top-item--p1')) $('top-list').classList.add('is-up');
});

interface ListData {
  items: ListItem[];
  annotations: AnnotationMap;
  entries?: unknown;
  series?: SeriesMap;
  airs?: AirDates;
}
/** The list data. A hiccup is tried again quietly; after that a note at the bottom says so and offers another try. */
async function loadData(): Promise<ListData> {
  const note = $('load-note');
  // The page names the data it was built with (see scripts/postbuild.ts). A page left open over a
  // deploy may find that name gone, so further tries use the address that always works.
  let url = document.querySelector<HTMLLinkElement>('link[rel="preload"][as="fetch"]')?.href ?? '/data.json';
  for (;;) {
    for (const wait of [0, 700, 2000]) {
      if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
      try {
        const res = await fetch(url);
        url = '/data.json';
        if (res.ok) {
          const loaded = (await res.json()) as ListData;
          note.hidden = true;
          return loaded;
        }
      } catch {
        /* no connection right now */
      }
    }
    note.hidden = false;
    const button = $<HTMLButtonElement>('load-retry');
    button.disabled = false;
    await new Promise<void>((ok) => {
      button.addEventListener('click', () => ok(), { once: true });
      window.addEventListener('online', () => ok(), { once: true });
    });
    button.disabled = true;
  }
}

// My newest notes and hand-added titles are asked for right away, alongside the list data,
// instead of after the page is set up (see refresh()).
const freshRequests = Promise.all([
  getFresh<unknown>('/api/annotations', 'annotations'),
  getFresh<unknown>('/api/entries', 'entries'),
]).catch(() => null);

// The list data is a separate static file, so the HTML stays small and paints early.
const data = await loadData();
let annotations = data.annotations;
// Titles I added by hand in the admin panel join my OglądajAnime list here.
let entries: ManualEntry[] = sanitizeEntries(data.entries);
// The baked copy carries the weekly community scores; fresh entries from the database keep them.
const bakedEntries = entries;
let items: ViewItem[] = annotate(mergeEntries(data.items, entries), annotations);
listReady = true;
watching.ready(data.airs ?? {});

const state: ListState = parseState(new URLSearchParams(location.search));
// "Group seasons" is remembered between visits; an address that says it (…?group=1) wins.
try {
  if (localStorage.getItem('group') === '1') state.group = true;
} catch {
  /* blocked storage: off, as for everyone else */
}
/** Which titles are seasons of one series, by key. */
let series = seriesOf(items, data.series ?? {});
let results: ViewItem[] = [];
/** The results as rows of the list: one title each, or a whole series with "Group seasons" on. */
let rows: ViewItem[][] = [];
/** The headings between them, by the row they stand before. */
let heads: ReturnType<typeof listHeads> = new Map();
/** Rows (not titles) in the page now. */
let shown = 0;

const list = $<HTMLUListElement>('anime-list');
const tierList = $('tier-list');
const listWrap = $('list-wrap');
const more = $('list-more');
const showAllBtn = $('show-all');
const empty = $('empty');
const emptyText = empty.querySelector('p')!;
const emptyBtn = $('empty-clear');
const resultCount = $('result-count');
const clearBtn = $<HTMLButtonElement>('clear-filters');
const search = $<HTMLInputElement>('search');
const selGenre = $<HTMLSelectElement>('filter-genre');
const selType = $<HTMLSelectElement>('filter-type');
const spread = $('filter-tier');
const tierOpts = [...spread.querySelectorAll<HTMLInputElement>('input')];
const mentionsBtn = $<HTMLButtonElement>('only-mentions');
const selSort = $<HTMLSelectElement>('sort');
const sortDir = $<HTMLButtonElement>('sort-dir');
const tabs = [...document.querySelectorAll<HTMLButtonElement>('#status-tabs .tab')];
const groupBtn = $<HTMLButtonElement>('group-series');
const viewBtns = [...document.querySelectorAll<HTMLButtonElement>('.view-toggle [data-view]')];

const sortHeads = [...document.querySelectorAll<HTMLButtonElement>('#list-head [data-sort-by]')];
/** The value of `tier` that stands for the honorable mentions. */
const MENTIONS = 'highlighted';

let glider: { place: () => void } | null = null;

/** On a phone the tabs and the tiers run off the screen: what is picked is brought into sight. */
function showPicked(row: HTMLElement, el: HTMLElement | null | undefined): void {
  if (!el || row.scrollWidth <= row.clientWidth) return;
  const [box, r] = [row.getBoundingClientRect(), el.getBoundingClientRect()];
  const fade = 48; // the end of the row, where it fades out
  if (r.left >= box.left && r.right <= box.right - fade) return;
  const seen = box.bottom > 0 && box.top < window.innerHeight && !reducedMotion.matches;
  row.scrollTo({ left: row.scrollLeft + r.left - box.left - (box.width - r.width) / 2, behavior: seen ? 'smooth' : 'auto' });
}
/** The status and the tier the rows were last brought to. */
const pickedLast = { status: 'all', tier: '' };

function syncControls(): void {
  for (const t of tabs) t.setAttribute('aria-pressed', String(t.dataset.status === state.status));
  for (const b of viewBtns) b.setAttribute('aria-pressed', String(b.dataset.view === state.view));
  if (search.value !== state.q) search.value = state.q;
  selGenre.value = state.genre;
  selType.value = state.type;
  selSort.value = state.sort;
  // A filter value that is not an option (stale shared link) is dropped.
  if (selGenre.value !== state.genre) state.genre = '';
  if (selType.value !== state.type) state.type = '';
  if (state.tier !== MENTIONS && !tierOpts.some((o) => o.value === state.tier)) state.tier = '';
  for (const o of tierOpts) o.checked = o.value === state.tier;
  // Measured before anything about the list changes below: later, the browser would first have to
  // lay out the old rows in the new view.
  glider?.place();
  if (pickedLast.status !== state.status) showPicked(tabs[0]!.parentElement!, tabs.find((t) => t.dataset.status === state.status));
  if (pickedLast.tier !== state.tier) showPicked(spread, tierOpts.find((o) => o.checked)?.parentElement);
  Object.assign(pickedLast, { status: state.status, tier: state.tier });
  mentionsBtn.setAttribute('aria-pressed', String(state.tier === MENTIONS));
  if (selSort.value !== state.sort) {
    state.sort = DEFAULT_STATE.sort;
    state.dir = DEFAULT_DIR[state.sort];
    selSort.value = state.sort;
  }
  sortDir.dataset.dir = state.dir;
  sortDir.setAttribute('aria-label', `Sort direction: ${state.dir === 'asc' ? 'ascending' : 'descending'}`);
  for (const b of sortHeads) {
    if (b.dataset.sortBy === (state.sort === 'gap' ? 'community' : state.sort)) b.dataset.dir = state.dir;
    else delete b.dataset.dir;
  }
  groupBtn.hidden = state.view !== 'list' || series.size === 0;
  groupBtn.setAttribute('aria-pressed', String(state.group));
  list.dataset.view = state.view;
  listWrap.dataset.view = state.view;
  // Only the sorts that show a column more on narrow lists: any change here restyles every row.
  if (state.sort === 'gap' || state.sort === 'community') listWrap.dataset.sort = state.sort;
  else delete listWrap.dataset.sort;
}

/**
 * Each status tab counts the titles it would show with the other filters (search, genre, type,
 * tier) as they are, so "Watching 3" means three matches, not three on the whole list.
 */
function updateStatusCounts(): void {
  const counts = statusCounts(matching(items, { ...state, status: 'all' }).items);
  const all = STATUSES.reduce((sum, s) => sum + counts[s], 0);
  for (const tab of tabs) {
    const count = tab.querySelector('.tab__count');
    const status = STATUSES.find((s) => s.toLowerCase().replace(/ /g, '-') === tab.dataset.status);
    if (count) count.textContent = String(status ? counts[status] : all);
  }
}

/** The same for the tiers: the columns follow the search, the status, the genre and the type. */
function updateSpread(): void {
  const found = matching(items, { ...state, tier: '' }).items;
  const counts = tierSpread(found);
  for (const o of tierOpts) {
    const col = o.parentElement!;
    const n = o.value ? counts[o.value]! : found.length;
    col.querySelector('.spread__count')!.textContent = String(n);
    col.querySelector<HTMLElement>('.spread__bar i')?.style.setProperty('--h', String(spreadHeight(o.value, counts)));
    // The arrow keys step over a tier with nothing in it.
    o.disabled = n === 0 && Boolean(o.value) && !o.checked;
  }
}

/** The order by title follows the names on the page: romaji, or English with "EN" on. */
const english = (): boolean => document.documentElement.dataset.titles === 'en';

/** True while the list shows close matches for a search that matched nothing exactly. */
let closeMatches = false;
/** With an empty list: how many titles the search finds without the other filters. */
let elsewhere = 0;

/** Rows drawn in one go. The ones on the screen come first and the others a few per frame, so a slow phone answers a tap sooner. */
const ROWS_STEP = 12;
/** The rows of the tier list; empty in the other views. Each holds many covers. */
let tierRows: string[] = [];
const TIERS_STEP = 2;
/** As many rows as there will be once `grow` is done, and the frame it waits for. */
let goal = 0;
let growing = 0;
/** The first page of a new list is still being drawn. */
let filling = false;
/** The filters are out of sight above: the reader is in the list or past it (see `list-jump`). */
let pastFilters = !('IntersectionObserver' in window);

function renderList(): void {
  cancelAnimationFrame(growing);
  growing = 0;
  ({ items: results, close: closeMatches } = searchList(items, state, english()));
  rows = state.group && state.view === 'list' ? groupBySeries(results, series) : results.map((i) => [i]);
  heads = listHeads(rows, state.sort, english());
  updateStatusCounts();
  updateSpread();
  elsewhere = results.length > 0 || !state.q.trim() ? 0 : matching(items, { ...DEFAULT_STATE, q: state.q }).items.length;
  const tiers = state.view === 'tiers';
  list.hidden = tiers;
  tierList.hidden = !tiers;
  // The tier list shows every match: small covers, loaded lazily.
  tierRows = tiers ? renderTierList(results) : [];
  goal = tiers ? tierRows.length : Math.min(PAGE_SIZE, rows.length);
  shown = 0;
  list.innerHTML = '';
  tierList.innerHTML = '';
  // From within the list or below it, fewer rows for a moment would move the page.
  if (pastFilters) addRows(goal);
  else {
    do addRows();
    while (shown < goal && (tiers ? tierList : list).getBoundingClientRect().bottom < window.innerHeight + NEAR_SCREEN);
  }
  filling = shown < goal;
  if (filling) growing = requestAnimationFrame(grow);
  updateMeta();
}

function addRows(to = shown + (state.view === 'tiers' ? TIERS_STEP : ROWS_STEP)): void {
  const end = Math.min(to, goal);
  if (state.view === 'tiers') tierList.insertAdjacentHTML('beforeend', tierRows.slice(shown, end).join(''));
  else list.insertAdjacentHTML('beforeend', renderRows(rows, heads, shown, end));
  shown = end;
}

/** Up to `goal`, a few rows per frame. */
function grow(): void {
  addRows();
  growing = shown < goal ? requestAnimationFrame(grow) : 0;
  if (!growing) filling = false;
  updateMore();
}

/** Asked again while the rows are still coming (the page is scrolled fast): then there will be more of them. */
function growTo(to: number): void {
  if (state.view === 'tiers' || filling || shown >= rows.length) return;
  goal = Math.min(Math.max(goal, to), rows.length);
  if (!growing) grow();
}
const showMore = (): void => growTo(shown + PAGE_SIZE);

/** The buttons under the list wait for its first page: only then is it clear whether more rows are needed. */
function updateMore(): void {
  more.hidden = filling || state.view === 'tiers' || goal >= rows.length;
}

function updateMeta(): void {
  const filtered = !isDefaultFilter(state);
  const q = `“${state.q.trim()}”`;
  resultCount.textContent =
    closeMatches && results.length > 0
      ? `No exact match for ${q}: ${results.length} close ${results.length === 1 ? 'match' : 'matches'}`
      : closeMatches && elsewhere === 0
        ? `No match for ${q}`
        : filtered
          ? `${results.length} of ${items.length} titles`
          : `Showing all ${items.length} titles`;
  clearBtn.hidden = !filtered;
  empty.hidden = results.length > 0;
  // A search that only the other filters keep empty: the way on drops them, and not the words.
  const one = elsewhere === 1;
  emptyText.textContent =
    elsewhere === 0
      ? 'Nothing matches these filters.'
      : `Not with these filters, but ${elsewhere} ${one ? 'title' : 'titles'} on the whole list ${closeMatches ? (one ? 'comes close to' : 'come close to') : one ? 'matches' : 'match'} ${q}.`;
  emptyBtn.textContent = elsewhere === 0 ? 'Clear filters' : one ? 'Show it' : `Show all ${elsewhere}`;
  updateMore();
  showAllBtn.textContent = `Show all ${results.length}`;
}

/**
 * Show the list for the current filters, order and view. With `animate`, titles that stay glide to
 * their new places: whole rows within one view, only the covers when the view changes.
 */
function commit({ animate = false } = {}): void {
  const newView = state.view !== list.dataset.view;
  const flip = !animate ? null : newView || state.view === 'tiers' ? flipCovers(listWrap) : flipRows(list);
  syncControls();
  renderList();
  // Here and no earlier: the browser lays the page out for it, which would be the old rows in the new view.
  history.replaceState(null, '', location.pathname + stateToQuery(state) + location.hash);
  flip?.play();
}

function clearFilters(q = ''): void {
  Object.assign(state, { status: 'all', q, genre: '', type: '', tier: '' });
  commit({ animate: true });
}

// ── Controls ─────────────────────────────────────────────────────────────────
for (const t of tabs) {
  t.addEventListener('click', () => {
    state.status = t.dataset.status ?? 'all';
    commit({ animate: true });
  });
}
let tierEnterTimer = 0;
for (const b of viewBtns) {
  b.addEventListener('click', () => {
    const view = b.dataset.view as ViewMode;
    const next = VIEW_MODES.includes(view) ? view : 'list';
    // Switching to the tier list brings its rows in one after another, top tier first.
    if (next === 'tiers' && state.view !== 'tiers' && !reducedMotion.matches) {
      tierList.classList.add('tl--enter');
      clearTimeout(tierEnterTimer);
      tierEnterTimer = window.setTimeout(() => tierList.classList.remove('tl--enter'), 2000);
    }
    state.view = next;
    commit({ animate: true });
  });
}
groupBtn.addEventListener('click', () => {
  state.group = !state.group;
  try {
    if (state.group) localStorage.setItem('group', '1');
    else localStorage.removeItem('group');
  } catch {
    /* private mode or blocked storage: the choice lasts for this page view */
  }
  commit({ animate: true });
});
search.addEventListener('input', () => {
  state.q = search.value;
  commit();
});
search.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && search.value) {
    e.preventDefault();
    search.value = '';
    state.q = '';
    commit();
  }
});
selGenre.addEventListener('change', () => ((state.genre = selGenre.value), commit({ animate: true })));
selType.addEventListener('change', () => ((state.type = selType.value), commit({ animate: true })));
spread.addEventListener('change', (e) => ((state.tier = (e.target as HTMLInputElement).value), commit({ animate: true })));
// A second click on the chosen tier lets go of it. (The arrow keys send clicks as well: those choose.)
let pressedOn = '';
spread.addEventListener('pointerdown', () => (pressedOn = state.tier));
spread.addEventListener('click', (e) => {
  if (!(e.target instanceof HTMLInputElement)) return;
  const again = e.target.value !== '' && e.target.value === pressedOn;
  pressedOn = '';
  if (!again) return;
  state.tier = '';
  commit({ animate: true });
});
mentionsBtn.addEventListener('click', () => {
  state.tier = state.tier === MENTIONS ? '' : MENTIONS;
  commit({ animate: true });
});
for (const b of sortHeads) {
  b.addEventListener('click', () => {
    const key = b.dataset.sortBy as SortKey;
    // The same column again turns the order round.
    if (b.dataset.dir) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
    else Object.assign(state, { sort: key, dir: DEFAULT_DIR[key] });
    commit({ animate: true });
  });
}
$('titles-toggle').addEventListener('click', () => state.sort === 'title' && commit());
selSort.addEventListener('change', () => {
  state.sort = selSort.value as SortKey;
  state.dir = DEFAULT_DIR[state.sort];
  commit({ animate: true });
});
sortDir.addEventListener('click', () => {
  state.dir = state.dir === 'asc' ? 'desc' : 'asc';
  commit({ animate: true });
});
clearBtn.addEventListener('click', () => clearFilters());
emptyBtn.addEventListener('click', () => clearFilters(elsewhere > 0 ? state.q : ''));
$('show-more').addEventListener('click', showMore);
// Every remaining row at once (the list otherwise grows by a page as it is scrolled).
showAllBtn.addEventListener('click', () => growTo(rows.length));

// Load the next rows shortly before the "Show more" button scrolls into view from below.
// Two things keep jumps to a section below the list (such as Charts) exact:
// - the margin only reaches downwards, so being *past* the list never loads more rows;
// - while an in-page link is scrolling the page, loading is paused, because rows added
//   mid-scroll would push the target further down.
let jumping = false;
if ('IntersectionObserver' in window) {
  new IntersectionObserver((entries) => !jumping && entries.some((e) => e.isIntersecting) && showMore(), {
    rootMargin: '0px 0px 600px 0px',
  }).observe(more);
}
/**
 * Hold row loading until the page has really arrived at `target`. Waiting for the first
 * `scrollend` is not enough: the tail of a wheel scroll that was still running when the link
 * was clicked ends right away, and rows loaded after that push the target down. If the page
 * never arrives (the user scrolled elsewhere), loading resumes after a few seconds anyway.
 */
let releaseHold = (): void => {};
function holdLoadingUntilAt(target: HTMLElement): void {
  releaseHold(); // a newer jump replaces an unfinished one
  jumping = true;
  if (growing && list.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) {
    // Rows still to come would push it further down.
    cancelAnimationFrame(growing);
    growing = 0;
    filling = false;
    addRows(goal);
    updateMore();
  }
  const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const arrived = () =>
    Math.abs(target.getBoundingClientRect().top - pad) < 4 ||
    window.scrollY <= 0 ||
    window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  const release = () => {
    jumping = false;
    window.removeEventListener('scrollend', onEnd);
    clearTimeout(timer);
  };
  const onEnd = () => arrived() && release();
  const timer = setTimeout(release, 4000);
  window.addEventListener('scrollend', onEnd);
  releaseHold = release;
}
/** What a `#section` in an address points at, or null. */
function sectionOf(hash: string): HTMLElement | null {
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null; // "#%": a "%" that stands for nothing
  }
}
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
  const target = link && sectionOf(link.hash);
  if (target) holdLoadingUntilAt(target);
});

// Once the filters are out of sight, a way back to them stays at the end of the headings.
if ('IntersectionObserver' in window) {
  // The area it watches has no end downwards: the filters leave it only upwards, however fast the page moves.
  new IntersectionObserver(([e]) => $('list-jump').toggleAttribute('data-on', (pastFilters = !e!.isIntersecting)), {
    rootMargin: '0px 0px 10000000px 0px',
  }).observe(document.querySelector('#list .controls')!);
}

// The round "back to top" button shows once the header is out of sight, and only while the page
// is being scrolled up: the rest of the time it would sit on whatever is at the right edge.
const toTop = $('to-top');
let headerGone = false;
let goingUp = false;
let lastY = window.scrollY;
const updateToTop = () => toTop.classList.toggle('is-shown', headerGone && goingUp);
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([e]) => {
    headerGone = !e!.isIntersecting;
    updateToTop();
  }).observe(document.querySelector('.hero')!);
}
window.addEventListener(
  'scroll',
  () => {
    const y = window.scrollY;
    if (Math.abs(y - lastY) < 12) return; // ignore jitter
    goingUp = y < lastY;
    lastY = y;
    updateToTop();
  },
  { passive: true },
);

// The magnifier of the top bar: to the list, ready to type (at once, or a phone keeps its keyboard shut).
$('top-search').addEventListener('click', (e) => {
  e.preventDefault();
  search.focus({ preventScroll: true });
  search.select();
  holdLoadingUntilAt($('list'));
  $('list').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
});

// The name at the top left leads up, without loading the page again.
document.querySelector('.brand')!.addEventListener('click', (e) => {
  const { ctrlKey, metaKey, shiftKey } = e as MouseEvent;
  if (ctrlKey || metaKey || shiftKey) return;
  e.preventDefault();
  window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
});

// "/" focuses the search box, unless the user is already typing somewhere.
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return;
  e.preventDefault();
  search.focus();
  search.select();
});

// Links such as "143 on the watching list" set the filter in place instead of reloading.
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-status-link]');
  if (!link) return;
  e.preventDefault();
  Object.assign(state, { ...DEFAULT_STATE, view: state.view, group: state.group, status: link.dataset.statusLink ?? 'all' });
  commit();
  $('list').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
});

// Links that show a part of the list: the genre cards, "All 179" of the hot takes, the charts.
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest<HTMLAnchorElement>('a:is([data-genre-link], [data-gap-link], [data-list-link])');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  const to = parseState(new URLSearchParams(link.search));
  // From the small charts, a series folded into one row would hide some of what the link promises.
  Object.assign(state, { ...to, view: state.view, group: to.sort !== 'gap' && !to.q.startsWith('best:') && state.group });
  commit();
  holdLoadingUntilAt($('list'));
  $('list').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
});

// ── Draw an anime ────────────────────────────────────────────────────────────
const drawBtn = $<HTMLButtonElement>('hero-draw');
drawBtn.addEventListener('pointerenter', () => void import('./draw').catch(() => undefined), { once: true });
drawBtn.addEventListener('click', () => {
  const pool = drawPool(items);
  import('./draw').then(
    (m) => m.openDraw(pool, (item) => showDetails(item, null)),
    // The show could not be fetched: at least the title.
    () => showDetails(pool[Math.floor(Math.random() * pool.length)]!, null),
  );
});

// ── The wall of covers in the header (wide screens) ──────────────────────────
let wall: Wall | null = null;
{
  const wide = window.matchMedia('(min-width: 60rem)');
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
  const build = () => {
    if (!wide.matches || saving) return;
    wide.removeEventListener('change', build);
    // After everything the page needs first.
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 200));
    idle(() =>
      import('./wall').then(
        (m) => (wall = m.buildWall(document.querySelector<HTMLElement>('.hero')!, $('hero-covers'), items)),
        () => undefined, // the middle row alone is a header as well
      ),
    );
  };
  wide.addEventListener('change', build);
  if (document.readyState === 'complete') build();
  else window.addEventListener('load', build, { once: true });
}

// ── Holographic S+ covers in the Top 10 and S+ characters (mouse only) ───────
for (const [list, area, tilts, foil] of [
  ['top-list', '.top-item--top', '.top-item__cover', '.top-item__cover'],
  ['chars', '.cc--top', '.cc__card', '.cc__pic'],
] as const) {
  $(list).addEventListener('pointerover', (e) => {
    // The whole card reacts, like the lift does: its title's button lies over the cover.
    const card = (e.target as Element).closest<HTMLElement>(area);
    const box = card?.querySelector<HTMLElement>(tilts);
    if (!card || !box || e.pointerType !== 'mouse' || reducedMotion.matches) return;
    // The characters' cards are still being turned over.
    if (list === 'chars' && !$('chars').classList.contains('is-dealt')) return;
    import('./holo').then((m) => card.matches(':hover') && m.holo(box, card, card.querySelector<HTMLElement>(foil)!), () => undefined);
  });
}

// ── Charts ───────────────────────────────────────────────────────────────────
let charts: Charts | null = null;
/** My notes or titles are newer than the ones the page was built with. */
let chartsOld = false;
{
  for (const [id, part] of [['tier-chart', 0.2], ['year-chart', 0.3]] as const) {
    revealOnce($(id), part, () => setTimeout(() => $(id).classList.add('is-grown'), 1200));
  }
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near.disconnect();
      import('./charts').then(
        (m) => {
          charts = m.chartsSection($('charts'), (item) => showDetails(item, null));
          charts.draw(items, series, chartsOld);
        },
        () => undefined, // the bars stay plain
      );
    },
    { rootMargin: '600px' },
  );
  near.observe($('charts'));
}

// ── Details panel ────────────────────────────────────────────────────────────
// Every title on the page (rows, cards, covers, characters) carries a button with data-open.
const dialog = $<HTMLDialogElement>('details');
const dialogBody = $('details-body');
// The cover of the title that was opened flies into the panel, and back when it closes.
let flyFrom: HTMLElement | null = null;
const canFly = () => !reducedMotion.matches && 'showPopover' in HTMLElement.prototype;
/**
 * The cover (with its frame and bookmark) next to the button that opened the panel. Character
 * portraits are not covers, so a character opens the panel without the flight.
 */
function coverOf(btn: HTMLElement): HTMLElement | null {
  const holder = btn.closest('.item, .top-item, .hm, .watch-card, .gbest-item, .take, .tl-item, .ep, .rk-row');
  const box = holder?.querySelector('img.cover')?.parentElement;
  // Only a cover that is on screen can fly.
  if (!box) return null;
  const r = box.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight ? box : null;
}
const dialogCover = () => dialogBody.querySelector<HTMLElement>('.details__cover:has(img.cover)');

/** This page's address with the open title in it (…?anime=mal:41457), or without one. */
function urlWithAnime(key: string | null): string {
  const params = new URLSearchParams(location.search);
  if (key) params.set('anime', key);
  else params.delete('anime');
  const query = params.toString();
  return location.pathname + (query ? `?${query}` : '') + location.hash;
}
const setAnimeParam = (key: string | null): void => history.replaceState(null, '', urlWithAnime(key));
/**
 * The open panel is its own step in the browser history, so Back (the gesture on a phone) closes
 * it instead of leaving the page. The panel's step is marked with `details` in its state.
 */
const panelInHistory = (): boolean => Boolean((history.state as { details?: string } | null)?.details);
/**
 * Where the page was when the panel opened. Stepping back over the panel's history entry lets the
 * browser restore an older scroll position (or scroll to an old #section in the address), so the
 * page is put back here instead.
 */
let scrollBeforePanel: number | null = null;
window.addEventListener('popstate', () => {
  if (panelInHistory()) {
    // Forward, back onto the panel's step: open it again, with the filters as they are now.
    const item = findItem((history.state as { details: string }).details);
    if (!item || dialog.open) return;
    history.replaceState(history.state, '', location.pathname + stateToQuery(state) + location.hash);
    scrollBeforePanel = window.scrollY;
    showDetails(item, null);
    return;
  }
  if (scrollBeforePanel !== null) {
    const top = scrollBeforePanel;
    scrollBeforePanel = null;
    window.scrollTo({ top, behavior: 'instant' });
    // The browser may restore its own idea of the position right after this event.
    requestAnimationFrame(() => {
      window.scrollTo({ top, behavior: 'instant' });
      history.scrollRestoration = 'auto';
    });
  }
  if (dialog.open) closeDetails();
});
const findItem = (key: string | null | undefined): ViewItem | undefined =>
  key ? items.find((i) => i.key === key || i.altKey === key) : undefined;

document.addEventListener('click', (e) => {
  const btn = (e.target as Element).closest<HTMLElement>('[data-open]');
  if (!btn) return;
  const item = findItem(btn.dataset.open);
  if (item) showDetails(item, btn);
});
/** Open the panel for a title; its cover flies in from `btn`'s row when there is one on screen. */
function showDetails(item: ViewItem, btn: HTMLElement | null): void {
  const open = () => {
    // While the panel is open the cover is "in" it: its place in the page stays empty.
    if (flyFrom) flyFrom.style.visibility = 'hidden';
    dialogBody.innerHTML = renderDetails(item);
    dialog.dataset.flying = flyFrom ? 'true' : 'false';
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-close]')?.focus();
    if (panelInHistory()) history.replaceState({ details: item.key }, '', urlWithAnime(item.key));
    else {
      scrollBeforePanel = window.scrollY;
      // While the panel's entry exists, the page decides where Back lands (see popstate).
      history.scrollRestoration = 'manual';
      history.pushState({ details: item.key }, '', urlWithAnime(item.key));
    }
  };
  const from = btn && canFly() ? coverOf(btn) : null;
  if (!from) {
    flyFrom = null;
    open();
    return;
  }
  // The panel shows the large cover. Waiting a moment for it (usually already there from the
  // hover) means the flight shows one sharp picture, instead of a blurry thumbnail with the
  // large one loading and popping in mid-flight.
  const ticket = ++flightTicket;
  void Promise.race([warmCover(item), new Promise((ok) => setTimeout(ok, 250))]).then(() => {
    if (ticket !== flightTicket || dialog.open) return; // another title was clicked meanwhile
    flyFrom = from;
    const start = from.getBoundingClientRect();
    open();
    const to = dialogCover();
    if (!to) return;
    fly(to, start, 'open');
    fadePanel('in');
  });
}
let flightTicket = 0;

/*
 * The flight. A copy of the panel's large cover (with its frame, glow and bookmark), on top of
 * everything, grows out of the row into the panel or shrinks back into the row, while the panel
 * and the dimmed page behind it fade. Only transform and opacity change, which the graphics card
 * does on its own. (A view transition looked the same, but it took a picture of the whole page
 * first, which froze the page for a moment at every click.)
 */
const FLIGHT = { duration: 380, easing: 'cubic-bezier(0.2, 0, 0, 1)' };
const FADE = { duration: 160, easing: 'cubic-bezier(0.2, 0, 0, 1)' };
let flight: { end: () => void } | null = null;

function fly(to: HTMLElement, row: DOMRect, direction: 'open' | 'close', after?: () => void): void {
  flight?.end();
  const panel = to.getBoundingClientRect();
  // The copy sits in a shallow copy of the panel's wrapper, so the tier's frame and glow still apply.
  const holder = document.createElement('div');
  holder.className = 'cover-flyer';
  holder.popover = 'manual';
  holder.setAttribute('aria-hidden', 'true');
  holder.style.left = `${panel.left}px`;
  holder.style.top = `${panel.top}px`;
  const wrapper = to.parentElement!.cloneNode(false) as HTMLElement;
  wrapper.style.display = 'contents';
  const copy = to.cloneNode(true) as HTMLElement;
  copy.style.inlineSize = `${panel.width}px`;
  copy.style.blockSize = `${panel.height}px`;
  wrapper.append(copy);
  holder.append(wrapper);
  document.body.append(holder);
  holder.showPopover();
  // The copy's endless effects keep the same beat as the panel's own.
  const own = to.getAnimations({ subtree: true });
  copy.getAnimations({ subtree: true }).forEach((a, i) => {
    const start = own[i]?.startTime;
    if (start !== null && start !== undefined) a.startTime = start;
  });
  to.style.visibility = 'hidden';
  // The row's place, as a move and a scale of the panel's cover (the picture keeps its shape).
  const scale = row.height / panel.height;
  const dx = row.left + row.width / 2 - (panel.left + panel.width / 2);
  const dy = row.top + row.height / 2 - (panel.top + panel.height / 2);
  const atRow = { transform: `translate(${dx}px, ${dy}px) scale(${scale})` };
  const atPanel = { transform: 'none' };
  const move = holder.animate(direction === 'open' ? [atRow, atPanel] : [atPanel, atRow], { ...FLIGHT, fill: 'forwards' });
  let done = false;
  const end = (): void => {
    if (done) return;
    done = true;
    flight = null;
    move.cancel();
    holder.remove();
    to.style.visibility = '';
    after?.();
  };
  flight = { end };
  void move.finished.then(end, end);
}

/** The curve of FADE (and of the page's --ease): progress at time t of 0..1. */
function easeAt(t: number): number {
  // cubic-bezier(0.2, 0, 0, 1): find the curve's parameter for this time, then its progress.
  const x = (u: number) => 3 * (1 - u) ** 2 * u * 0.2 + u ** 3;
  const y = (u: number) => 3 * (1 - u) * u ** 2 + u ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (x(mid) < t) lo = mid;
    else hi = mid;
  }
  return y((lo + hi) / 2);
}
/**
 * The panel and the dim behind it fade in or out with the flight. Coming in, the dim also runs
 * its own fade (backdrop-in, 240 ms) inside the panel's (160 ms), so it shows the two together.
 */
let fades: Animation[] = [];
function fadePanel(direction: 'in' | 'out'): Animation {
  for (const a of fades) a.cancel();
  const frames = direction === 'in' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }];
  const dim =
    direction === 'in'
      ? Array.from({ length: 25 }, (_, i) => {
          const ms = (i / 24) * 240;
          return { offset: i / 24, opacity: easeAt(Math.min(ms / 160, 1)) * easeAt(ms / 240) };
        })
      : frames;
  fades = [dialog.animate(frames, { ...FADE, fill: 'forwards' })];
  try {
    fades.push(dialog.animate(dim, { duration: direction === 'in' ? 240 : FADE.duration, easing: direction === 'in' ? 'linear' : FADE.easing, pseudoElement: '::backdrop', fill: 'forwards' }));
  } catch {
    // A browser that cannot animate the dim on its own shows it with its usual fade.
  }
  return fades[0]!;
}

/** Large covers fetched and decoded ahead of a click, by URL. */
const warmed = new Map<string, Promise<void>>();
function warmCover(item: ViewItem): Promise<void> {
  if (!item.image) return Promise.resolve();
  const src = largeCover(item.image);
  let ready = warmed.get(src);
  if (!ready) {
    const img = new Image();
    img.src = src;
    ready = img.decode().catch(() => undefined);
    warmed.set(src, ready);
  }
  return ready;
}
// A pointer over a title (or a finger on it, or keyboard focus) is a good sign of a click to come.
const OPENERS = '.item, .top-item, .watch-card, .gbest-item, .take, .tl-item, .char, .cc, .ep, .rk-row';
for (const type of ['pointerover', 'touchstart', 'focusin'] as const) {
  document.addEventListener(
    type,
    (e) => {
      const target = e.target instanceof Element ? e.target : null;
      const btn = target?.closest<HTMLElement>('[data-open]') ?? target?.closest(OPENERS)?.querySelector<HTMLElement>('[data-open]');
      const item = findItem(btn?.dataset.open);
      if (item && canFly()) void warmCover(item);
    },
    { passive: true },
  );
}
// The list of a character's titles closes at a click elsewhere and at Escape.
function closeTitleLists(except: Element | null = null): void {
  for (const list of document.querySelectorAll<HTMLDetailsElement>('.also[open]')) {
    if (list === except) continue;
    if (list.contains(document.activeElement)) list.querySelector('summary')?.focus({ preventScroll: true });
    list.open = false;
  }
}
document.addEventListener('click', (e) => {
  const target = e.target as Element;
  // Not from the details panel: it gives the focus back to the list it was opened from.
  if (!target.closest('dialog')) closeTitleLists(target.closest('.also'));
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) closeTitleLists();
});
dialogBody.addEventListener('click', (e) => {
  if (!(e.target as Element).closest('[data-copy-link]')) return;
  const done = dialogBody.querySelector('.copy-link__done');
  // The address with a preview (cover and score); a title newer than the last build has no such page yet.
  const key = (history.state as { details?: string } | null)?.details ?? '';
  const path = shareable.has(key) ? sharePath(key) : null;
  navigator.clipboard?.writeText(path ? new URL(path, location.origin).href : location.href).then(
    () => done && (done.textContent = 'Link copied'),
    () => done && (done.textContent = 'Copy the address from the address bar'),
  );
});
/** The titles that were there at the last build, each with a page of its own for link previews. */
const shareable = new Set(mergeEntries(data.items, bakedEntries).map((i) => i.key));
let closing = false;
function closeDetails(): void {
  if (closing) return;
  flight?.end();
  const to = dialogCover();
  const back = flyFrom?.isConnected && canFly() ? flyFrom : null;
  if (!back || !to) {
    dialog.close();
    return;
  }
  // The row's cover stays hidden until the copy has landed on it.
  flyFrom = null;
  closing = true;
  fly(to, back.getBoundingClientRect(), 'close', () => (back.style.visibility = ''));
  void fadePanel('out').finished.finally(() => {
    closing = false;
    dialog.close();
  });
}
dialog.addEventListener('click', (e) => {
  // A click on the backdrop lands on the dialog itself; one on the close button on [data-close].
  if (e.target === dialog || (e.target as Element).closest('[data-close]')) closeDetails();
});
dialog.addEventListener('cancel', (e) => {
  // Escape: close the same way, so the cover flies back.
  e.preventDefault();
  closeDetails();
});
dialog.addEventListener('close', () => {
  for (const a of fades) a.cancel();
  fades = [];
  dialogBody.innerHTML = '';
  // Closed with the button, Escape or a click outside: step back over the panel's own entry.
  if (panelInHistory()) history.back();
  if (flyFrom) flyFrom.style.visibility = '';
  flyFrom = null;
});

// ── Favorite characters and best episodes: the first rows, or all ────────────
interface PicksSection {
  /** Entries in the section now (all of them, not only the ones shown). */
  count: () => number;
  note: () => string;
  html: (all: boolean) => string;
  section: HTMLElement;
  box: HTMLElement;
  toggle: HTMLElement;
  expanded: boolean;
  /** What "Show all" has still to put into the lists. */
  left: { list: Element; entry: Element }[];
}
const picks = (id: string, box: string, of: Pick<PicksSection, 'count' | 'note' | 'html'>): PicksSection => ({
  ...of,
  section: $(id),
  box: $(box),
  toggle: $(`${box}-toggle`),
  expanded: false,
  left: [],
});
let characters = favoriteCharacters(items);
/** The order of the characters without a score. */
let charOrder: CharacterOrder = 'rated';
let charGlider: ReturnType<typeof tabGlider> | null = null;
let episodes = bestEpisodes(items);
const picksSections = [
  picks('characters', 'chars', {
    count: () => characters.length,
    note: () => charactersNote(characters),
    html: (all) => renderCharacters(characters, all, charOrder),
  }),
  picks('episodes', 'eps', {
    count: () => episodes.length,
    note: () => episodesNote(episodes),
    html: (all) => renderEpisodes(episodes, all),
  }),
];
/**
 * Each list shows about as many entries as it asks for (data-target), rounded up to whole rows of
 * the grid as it is laid out now, so the last row is never half empty.
 */
function fitPicks(p: PicksSection): void {
  if (!p.expanded) {
    // Read every grid first, then write, so the browser lays the section out once.
    const lists = [...p.box.querySelectorAll<HTMLElement>('[data-target]')].map((list) => {
      const cols = getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
      return { list, fit: Math.ceil(Number(list.dataset.target) / cols) * cols };
    });
    for (const { list, fit } of lists) [...list.children].forEach((c, i) => c.toggleAttribute('data-cut', i >= fit));
  }
  const shownNow = p.box.querySelectorAll(':is(.char, .cc, .ep, .rk-row):not([data-cut])').length;
  p.toggle.parentElement!.hidden = !p.expanded && shownNow >= p.count();
  p.toggle.textContent = p.expanded ? 'Show fewer' : `Show all ${p.count()}`;
}
/** The highlight of the order tabs, which are drawn with the section. */
function glideCharTabs(): void {
  const tabs = document.querySelector<HTMLElement>('#chars .chars-tabs');
  charGlider = tabs && tabGlider(tabs);
}
/** Entries that "Show all" adds at a time. */
const PICKS_STEP = 12;
/**
 * The rest of the entries joins the ones that are there, which keep their pictures. A few per frame:
 * all of them at once would hold up a slow phone for almost half a second.
 */
function expandPicks(p: PicksSection): void {
  const all = document.createElement('template');
  all.innerHTML = p.html(true);
  const full = all.content.querySelectorAll('[data-target]');
  p.left = [...p.box.querySelectorAll('[data-target]')].flatMap((list, n) => {
    for (const entry of list.children) entry.removeAttribute('data-cut');
    return [...full[n]!.children].slice(list.children.length).map((entry) => ({ list, entry }));
  });
  const add = (): void => {
    for (const { list, entry } of p.left.splice(0, PICKS_STEP)) list.append(entry);
    if (p.left.length > 0) requestAnimationFrame(() => setTimeout(add));
  };
  add();
}
function collapsePicks(p: PicksSection): void {
  p.left = [];
  for (const list of p.box.querySelectorAll<HTMLElement>('[data-target]')) {
    for (const entry of [...list.children].slice(Number(list.dataset.target) + SPARE)) entry.remove();
  }
}
function renderPicks(p: PicksSection): void {
  p.left = [];
  p.box.innerHTML = p.html(p.expanded);
  if (p.box.id === 'chars') glideCharTabs();
  p.section.hidden = $(`nav-${p.section.id}`).hidden = p.count() === 0;
  $(`${p.section.id}-note`).textContent = p.note();
  fitPicks(p);
}
for (const p of picksSections) {
  // Only a new width can change the number of columns; the height changes with every toggle.
  let width = 0;
  if ('ResizeObserver' in window) {
    new ResizeObserver(([entry]) => {
      if (entry!.contentRect.width === width) return;
      width = entry!.contentRect.width;
      fitPicks(p);
    }).observe(p.box);
  }
  fitPicks(p);
  p.toggle.addEventListener('click', () => {
    p.expanded = !p.expanded;
    p.toggle.setAttribute('aria-expanded', String(p.expanded));
    if (p.expanded) expandPicks(p);
    else collapsePicks(p);
    fitPicks(p);
    if (!p.expanded) p.section.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  });
}

glideCharTabs();
$('chars').addEventListener('click', (e) => {
  const tab = (e.target as Element).closest<HTMLElement>('.chars-tabs .tab');
  const next = tab?.dataset.order as CharacterOrder | undefined;
  if (!tab || !next || next === charOrder) return;
  charOrder = next;
  for (const t of tab.parentElement!.querySelectorAll('.tab')) t.setAttribute('aria-pressed', String(t === tab));
  charGlider?.place();
  // Only the portraits change, so the cards above keep their pictures and the tab its focus.
  const p = picksSections[0]!;
  p.box.querySelector('.chars')!.outerHTML = renderPortraits(characters, p.expanded, charOrder);
  fitPicks(p);
  if (!reducedMotion.matches) p.box.querySelector('.chars')!.animate({ opacity: [0, 1], transform: ['translateY(6px)', 'none'] }, { duration: 260, easing: 'ease-out' });
});

// ── Fresh annotations and hand-added titles ──────────────────────────────────
/** Re-render every section that depends on the list or on my notes. */
function renderAll(): void {
  const stats = renderStats(computeStats(items));
  if (stats !== statsHtml) $('stats').innerHTML = statsHtml = stats;
  watching.render();
  topCards.render();
  $('hero-covers').innerHTML = renderHeroCovers(topRated(items));
  wall?.fill(items);
  drawBtn.hidden = drawPool(items).length < 5;
  chartsOld = true;
  charts?.draw(items, series, true);
  genreCards.render();
  if (takes) takes.innerHTML = renderHotTakes(hotTakes(items), gapStats(items));
  characters = favoriteCharacters(items);
  episodes = bestEpisodes(items);
  picksSections.forEach(renderPicks);

  // Counts and filter options were rendered at build time; a hand-added title can change them.
  $('list-total').textContent = `${items.length} titles`;
  $('hero-count').textContent = String(items.length);
  const genres = [...new Set(items.flatMap((i) => i.genres))].sort();
  if (genres.join('|') !== [...selGenre.options].slice(1).map((o) => o.value).join('|')) {
    selGenre.innerHTML = renderOptions('All genres', genres);
  }
  const types = ANIME_TYPES.filter((t) => items.some((i) => i.type === t));
  if (types.join('|') !== [...selType.options].slice(1).map((o) => o.value).join('|')) {
    selType.innerHTML = renderOptions('All types', [...types]);
  }
  syncControls();
  renderList();
}

async function getFresh<T>(path: string, field: string): Promise<T | undefined> {
  // Always ask the server: an edit made in the admin panel should show on the very next page view.
  const res = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return undefined;
  return ((await res.json()) as Record<string, T>)[field];
}

async function refresh(): Promise<void> {
  try {
    const fresh = await freshRequests;
    if (!fresh) return; // API unreachable: the page keeps the data it was built with
    const [freshAnnotations, freshEntries] = fresh;
    let changed = false;
    if (freshAnnotations !== undefined) {
      const next = sanitizeAnnotationMap(freshAnnotations);
      if (annotationsFingerprint(next) !== annotationsFingerprint(annotations)) {
        annotations = next;
        changed = true;
      }
    }
    if (freshEntries !== undefined) {
      const next = keepCommunity(sanitizeEntries(freshEntries), bakedEntries);
      if (entriesFingerprint(next) !== entriesFingerprint(entries)) {
        entries = next;
        changed = true;
      }
    }
    if (!changed) return;
    items = annotate(mergeEntries(data.items, entries), annotations);
    series = seriesOf(items, data.series ?? {});
    const rowsOf = () => [...document.querySelectorAll<HTMLElement>('#anime-list .item[data-key]')];
    const before = new Map(rowsOf().map((el) => [el.dataset.key, el.outerHTML]));
    renderAll();
    // Rows the newer data changed fade into their new values instead of jumping.
    if (!reducedMotion.matches) {
      for (const el of rowsOf()) {
        const was = before.get(el.dataset.key);
        if (was !== el.outerHTML) el.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
      }
    }
  } catch {
    /* API unreachable: the page keeps the data it was built with */
  }
}

// ── Covers that cannot be loaded ─────────────────────────────────────────────
// Instead of the browser's broken-image box with the alt text spilling out, a cover that fails
// becomes a calm block in its own main color with the title's first letter.
const PORTRAITS = '.fav__avatar, .char__img, .cc__img, .rk__portrait, .details__fav-img';
const HERO_COVERS = '.hero__covers img';
function replaceBrokenCover(img: HTMLImageElement): void {
  const span = document.createElement('span');
  span.className = 'cover cover--empty';
  span.setAttribute('role', 'img');
  span.setAttribute('aria-label', img.alt);
  // Its own main color, or a soft violet when AniList gives none.
  span.style.backgroundColor = img.style.backgroundColor || 'color-mix(in oklch, var(--accent) 55%, var(--surface-2))';
  span.textContent = img.alt.replace(/ cover$/, '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase();
  img.replaceWith(span);
}
/** A character picture that fails: a circle in the title's cover color with the first letter. */
function replaceBrokenPortrait(img: HTMLImageElement): void {
  const span = document.createElement('span');
  span.className = `${img.className} portrait--empty`;
  span.setAttribute('aria-hidden', 'true');
  span.textContent = img.dataset.initial ?? '';
  img.replaceWith(span);
}
function handleBrokenImage(img: HTMLImageElement): void {
  if (img.classList.contains('cover')) replaceBrokenCover(img);
  else if (img.matches(PORTRAITS)) replaceBrokenPortrait(img);
  // The faint covers behind the header: a gap is better than a broken-image icon.
  else if (img.matches(HERO_COVERS)) img.style.visibility = 'hidden';
}
document.addEventListener(
  'error',
  (e) => {
    if (e.target instanceof HTMLImageElement) handleBrokenImage(e.target);
  },
  true, // error events do not bubble; capture them on the way down
);
// Pictures that already failed before this script ran.
document.querySelectorAll<HTMLImageElement>(`img.cover, ${PORTRAITS}, ${HERO_COVERS}`).forEach((img) => {
  if (img.complete && img.naturalWidth === 0 && img.currentSrc) handleBrokenImage(img);
});

// ── Start ────────────────────────────────────────────────────────────────────
glider = tabGlider($('status-tabs'));
// Typed before the list was ready: searched for now, instead of being cleared.
if (!state.q) state.q = search.value;
syncControls();
const untouched =
  isDefaultFilter(state) && state.sort === DEFAULT_STATE.sort && state.dir === DEFAULT_STATE.dir && state.view !== 'tiers' && !state.group;
if (untouched) {
  // The server already rendered this exact view; adopt it without touching the DOM.
  results = applyState(items, state);
  rows = results.map((i) => [i]);
  heads = listHeads(rows, state.sort);
  goal = shown = Math.min(PAGE_SIZE, rows.length);
  updateMeta();
} else renderList();

// A link straight to a section (…#list) lands there before everything above it has its final
// height (fonts, the newest notes). Until the reader moves, the page is kept at that section.
const hashTarget = sectionOf(location.hash);
let readerMoved = false;
for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
  window.addEventListener(type, () => (readerMoved = true), { once: true, passive: true });
}
function keepAtHash(): void {
  if (hashTarget && !readerMoved && !dialog.open) hashTarget.scrollIntoView({ behavior: 'instant', block: 'start' });
}
if (hashTarget) {
  holdLoadingUntilAt(hashTarget);
  keepAtHash();
  void document.fonts?.ready.then(keepAtHash);
  window.addEventListener('load', keepAtHash, { once: true });
}

// A link to one title (…?anime=mal:41457) opens its panel. A title added by hand since the last
// build is only known once the newest data is in.
const wanted = new URLSearchParams(location.search).get('anime');
const linked = findItem(wanted);
// The page itself stays one step back, so Back closes the panel and leaves the visitor here.
if (wanted !== null) setAnimeParam(null);
if (linked) showDetails(linked, null);

void refresh().then(() => {
  keepAtHash();
  if (wanted === null || linked) return;
  const late = findItem(wanted);
  if (late) showDetails(late, null);
});
