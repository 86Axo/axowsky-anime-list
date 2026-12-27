/**
 * The Top 10: which titles it is picked from (all of them, one per series, or the movies), the
 * honorable mentions under it, and "Save as picture" for the one on the screen.
 */
import { honorableMentions, TOP_VIEWS, topOf, type TopView, type ViewItem } from '../lib/model';
import { renderMentions, renderTop } from '../lib/render';
import { reducedMotion, tabGlider } from './motion';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** `items` gives the list as it is now (empty until the data has loaded), `series` which titles belong together. */
export function topSection(items: () => ViewItem[], series: () => Map<string, string>): { render: () => void } {
  const box = $('top-list');
  const tabs = $('top-tabs');
  const picture = $<HTMLButtonElement>('top-picture');
  const glider = tabGlider(tabs);
  let view: TopView = 'all'; // as in the page that was built

  const render = (): void => {
    const { top, among } = topOf(items(), view, series());
    box.innerHTML = renderTop(top, among);
    picture.hidden = top.length === 0;
    $('top-mentions').innerHTML = renderMentions(honorableMentions(items()));
  };
  tabs.addEventListener('click', (e) => {
    const next = (e.target as Element).closest<HTMLElement>('.tab')?.dataset.top as TopView | undefined;
    if (!next || next === view || items().length === 0) return;
    view = next;
    for (const t of tabs.querySelectorAll<HTMLElement>('.tab')) t.setAttribute('aria-pressed', String(t.dataset.top === view));
    glider.place();
    render();
    if (reducedMotion.matches) return;
    box.querySelectorAll('.top-item').forEach((el, i) =>
      el.animate({ opacity: [0, 1], transform: ['translateY(12px)', 'none'] }, { duration: 320, delay: i * 30, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' }),
    );
  });

  const text = picture.querySelector('span')!;
  let drawing = false;
  picture.addEventListener('click', async () => {
    if (drawing) return;
    drawing = true;
    const say = (words: string) => ($('top-picture-status').textContent = text.textContent = words);
    say('Drawing…');
    try {
      const { topPicture } = await import('./top-picture');
      const { heading, file } = TOP_VIEWS[view];
      const blob = await topPicture(topOf(items(), view, series()).top, heading, document.documentElement.dataset.titles === 'en');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      say('Picture saved');
    } catch {
      say('Did not work, reload the page to try again');
    }
    drawing = false;
    setTimeout(() => drawing || (text.textContent = 'Save as picture'), 4000);
  });
  return { render };
}
