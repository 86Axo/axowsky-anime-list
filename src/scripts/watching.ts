/**
 * "Currently watching": the tabs and the pages of cards. Every show gets the same card: several
 * run side by side, each waiting for its own next episode, so none of them stands out.
 */
import { watchGroups, type ViewItem, type WatchTab } from '../lib/model';
import { renderWatching, watchNote } from '../lib/render';
import { reducedMotion, tabGlider } from './motion';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** `items` gives the list as it is now (empty until the data has loaded). */
export function watchingSection(items: () => ViewItem[]): { render: () => void } {
  const row = $('watch-row');
  const tabs = $('watch-tabs');
  const nav = $('watch-nav');
  const page = $('watch-page');
  let tab = (tabs.querySelector<HTMLElement>('[aria-pressed="true"]')?.dataset.watch ?? 'going') as WatchTab;
  const glider = tabGlider(tabs);

  // The arrows turn a whole page; a finger or trackpad scrolls.
  const ends = (): void => {
    const room = row.scrollWidth - row.clientWidth;
    const at = row.scrollLeft;
    nav.hidden = room < 4;
    for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-disabled', String(b.dataset.step === '1' ? at >= room - 4 : at <= 4));
    const pages = Math.max(1, Math.ceil((row.scrollWidth - 16) / row.clientWidth));
    page.textContent = `${at >= room - 4 ? pages : Math.min(pages, Math.round(at / row.clientWidth) + 1)} / ${pages}`;
  };
  row.addEventListener('scroll', ends, { passive: true });
  window.addEventListener('resize', ends);
  ends();
  nav.addEventListener('click', (e) => {
    const step = Number((e.target as Element).closest('button')?.dataset.step ?? 0);
    if (step) row.scrollBy({ left: step * row.clientWidth, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  });

  const render = (): void => {
    const groups = watchGroups(items());
    if (groups[tab].length === 0) tab = groups.going.length > 0 ? 'going' : 'fresh';
    for (const t of tabs.querySelectorAll<HTMLElement>('.tab')) {
      const own = t.dataset.watch as WatchTab;
      t.querySelector('.tab__count')!.textContent = String(groups[own].length);
      t.hidden = groups[own].length === 0;
      t.setAttribute('aria-pressed', String(own === tab));
    }
    glider.place();
    $('watch-note').textContent = watchNote(groups);
    row.innerHTML = renderWatching(groups[tab], groups.total);
    ends();
  };
  tabs.addEventListener('click', (e) => {
    const next = (e.target as Element).closest<HTMLElement>('.tab')?.dataset.watch as WatchTab | undefined;
    if (!next || next === tab || items().length === 0) return;
    tab = next;
    render();
    row.scrollTo({ left: 0, behavior: 'instant' });
    ends();
    if (reducedMotion.matches) return;
    [...row.children].slice(0, 12).forEach((card, i) =>
      card.animate({ opacity: [0, 1], transform: ['translateY(10px)', 'none'] }, { duration: 260, delay: i * 18, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' }),
    );
  });
  return { render };
}
