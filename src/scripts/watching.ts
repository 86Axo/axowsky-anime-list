/**
 * "Currently watching": the tabs and the pages of cards. Every show gets the same card: several
 * run side by side, each waiting for its own next episode, so none of them stands out.
 */
import type { AirDates } from '../lib/community';
import { watchGroups, type ViewItem, type WatchOrder, type WatchTab } from '../lib/model';
import { airsText, renderWatching, watchNext, watchNote } from '../lib/render';
import { reducedMotion, tabGlider } from './motion';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/**
 * `items` gives the list as it is now (empty until the data has loaded). `ready` is called once it
 * has, with the dates of the episodes still to come out.
 */
export function watchingSection(items: () => ViewItem[]): { render: () => void; ready: (dates: AirDates) => void } {
  const row = $('watch-row');
  const tabs = $('watch-tabs');
  const nav = $('watch-nav');
  const page = $('watch-page');
  const orderBox = $<HTMLSelectElement>('watch-order');
  let tab = (tabs.querySelector<HTMLElement>('[aria-pressed="true"]')?.dataset.watch ?? 'going') as WatchTab;
  let order: WatchOrder = 'left'; // as in the page that was built
  let airs: AirDates = {};
  const glider = tabGlider(tabs);

  // The arrows turn a whole page; a finger or trackpad scrolls. What a page is only changes with
  // the cards or the window, so a scroll just reads how far it got, and writes when that is news.
  let [room, pages, pageWidth] = [0, 1, 1];
  const measure = (): void => {
    const cards = [...row.children] as HTMLElement[];
    const first = cards[0]?.offsetLeft ?? 0;
    const column = (cards.find((c) => c.offsetLeft > first)?.offsetLeft ?? first + row.clientWidth) - first;
    const onPage = Math.max(1, Math.round(row.clientWidth / column));
    const columns = Math.round(((cards.at(-1)?.offsetLeft ?? first) - first) / column) + 1;
    room = row.scrollWidth - row.clientWidth;
    pages = Math.ceil(columns / onPage);
    pageWidth = column * onPage;
    nav.hidden = room < 4;
    turned();
  };
  const turned = (): void => {
    const at = row.scrollLeft;
    const text = `${at >= room - 4 ? pages : Math.min(pages, Math.round(at / pageWidth) + 1)} / ${pages}`;
    if (page.textContent !== text) page.textContent = text;
    for (const b of nav.querySelectorAll('button')) {
      const end = String(b.dataset.step === '1' ? at >= room - 4 : at <= 4);
      if (b.getAttribute('aria-disabled') !== end) b.setAttribute('aria-disabled', end);
    }
  };
  row.addEventListener('scroll', turned, { passive: true });
  // Also reports once at the start, when the layout is known anyway.
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(row);
  else measure();
  nav.addEventListener('click', (e) => {
    const step = Number((e.target as Element).closest('button')?.dataset.step ?? 0);
    if (step) row.scrollBy({ left: step * row.clientWidth, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  });

  const render = (): void => {
    order = orderBox.value as WatchOrder;
    const groups = watchGroups(items(), order);
    if (groups[tab].length === 0) tab = (['going', 'fresh', 'none'] as const).find((t) => groups[t].length > 0) ?? 'going';
    for (const t of tabs.querySelectorAll<HTMLElement>('.tab')) {
      const own = t.dataset.watch as WatchTab;
      t.querySelector('.tab__count')!.textContent = String(groups[own].length);
      t.hidden = groups[own].length === 0;
      t.setAttribute('aria-pressed', String(own === tab));
    }
    glider.place();
    $('watch-note').textContent = watchNote(groups[tab]);
    row.innerHTML = renderWatching(groups[tab], groups.total, order, airs);
    measure();
  };
  /** Other cards than before: back to the first page, and they fade in. */
  const deal = (): void => {
    render();
    row.scrollTo({ left: 0, behavior: 'instant' });
    turned();
    if (reducedMotion.matches) return;
    [...row.children].slice(0, 12).forEach((card, i) =>
      card.animate({ opacity: [0, 1], transform: ['translateY(10px)', 'none'] }, { duration: 260, delay: i * 18, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' }),
    );
  };
  tabs.addEventListener('click', (e) => {
    const next = (e.target as Element).closest<HTMLElement>('.tab')?.dataset.watch as WatchTab | undefined;
    if (!next || next === tab || items().length === 0) return;
    tab = next;
    deal();
  });
  orderBox.addEventListener('change', () => items().length > 0 && deal());

  const ready = (dates: AirDates): void => {
    airs = dates;
    // Picked before the list was there, or put back by the browser after a reload.
    if (orderBox.value !== order) return render();
    // The cards are there already: only the dates are new, so only they are written.
    const now = Date.now();
    for (const item of watchGroups(items())[tab]) {
      if (!airsText(item, airs, now)) continue;
      const line = row.querySelector(`[data-open="${CSS.escape(item.key)}"]`)?.closest('.watch-card')?.querySelector('.watch-card__next > span');
      if (line) line.textContent = watchNext(item, order, airs, now);
    }
  };
  return { render, ready };
}
