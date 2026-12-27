/**
 * "Best by genre": the two orders to pick from, and the covers of each card, which lie in a pile
 * and are spread like a hand of cards when the section comes into view or the order changes.
 */
import { bestByGenre, canRankGenres, type GenreOrder, type ViewItem } from '../lib/model';
import { renderGenreBest } from '../lib/render';
import { reducedMotion, tabGlider } from './motion';

/** `items` gives the list as it is now (empty until the data has loaded). `deal` spreads the covers. */
export function genreSection(items: () => ViewItem[]): { render: () => void; deal: () => void } {
  const box = document.getElementById('genre-best')!;
  const tabs = document.getElementById('genre-tabs')!;
  const glider = tabGlider(tabs);
  let order: GenreOrder = 'watched';

  let timer = 0;
  /** Card after card, so only while they are dealt: later a cover must answer the mouse at once. */
  const deal = (): void => {
    box.classList.add('is-in', 'is-dealing');
    clearTimeout(timer);
    timer = window.setTimeout(() => box.classList.remove('is-dealing'), 1200);
  };

  /** Measures the tabs, so only when the pressed one changes: at the start that would cost a whole layout. */
  const press = (next: GenreOrder): void => {
    if (next === order) return;
    order = next;
    for (const t of tabs.querySelectorAll<HTMLElement>('.tab')) t.setAttribute('aria-pressed', String(t.dataset.order === order));
    glider.place();
  };
  const render = (): void => {
    tabs.hidden = !canRankGenres(items());
    if (tabs.hidden) press('watched');
    box.innerHTML = renderGenreBest(bestByGenre(items(), order));
  };
  tabs.addEventListener('click', (e) => {
    const next = (e.target as Element).closest<HTMLElement>('.tab')?.dataset.order as GenreOrder | undefined;
    if (!next || next === order || items().length === 0) return;
    press(next);
    render();
    box.scrollTo({ left: 0, behavior: 'instant' });
    if (reducedMotion.matches) return;
    box.classList.remove('is-in');
    void box.offsetWidth; // the new covers start in a pile
    deal();
  });
  // Two parts of a card lie outside the hit areas: a cover opens its title, the scores the genre.
  box.addEventListener('click', (e) => {
    const part = (e.target as Element).closest('.gbest-item__cover, .gbest__mean');
    const target = part?.matches('.gbest__mean') ? '.gbest__open' : '[data-open]';
    part?.parentElement?.querySelector<HTMLElement>(target)?.click();
  });
  return { render, deal };
}
