/**
 * The links of the top bar: they mark the section that is on the screen. On a phone they are a row
 * to swipe; there the marked link is kept in sight, and an edge fades while more is hidden behind it.
 */
import { reducedMotion } from './motion';

export function sectionMenu(nav: HTMLElement): void {
  const edges = () => {
    nav.toggleAttribute('data-start', nav.scrollLeft < 4);
    nav.toggleAttribute('data-end', nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 4);
  };
  nav.addEventListener('scroll', edges, { passive: true });
  window.addEventListener('resize', edges);
  edges();
  if (!('IntersectionObserver' in window)) return;

  const links = new Map([...nav.querySelectorAll('a')].map((a) => [a.hash.slice(1), a]));
  let here: HTMLAnchorElement | null = null;
  let timer = 0;
  const mark = (link: HTMLAnchorElement | null) => {
    if (link === here) return;
    here?.removeAttribute('aria-current');
    here = link;
    link?.setAttribute('aria-current', 'location');
    // Only once it stays there: a jump from the menu passes every section on its way.
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (nav.scrollWidth <= nav.clientWidth) return;
      const [row, a] = [nav.getBoundingClientRect(), link?.getBoundingClientRect()];
      const left = a ? nav.scrollLeft + a.left - row.left - (row.width - a.width) / 2 : 0;
      nav.scrollTo({ left, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    }, 160);
  };

  // A narrow band a third of the way down the screen: the section in it is the one being read.
  const inBand = new Set<Element>();
  const band = new IntersectionObserver(
    (entries) => {
      for (const e of entries) inBand[e.isIntersecting ? 'add' : 'delete'](e.target);
      const at = [...inBand].at(-1);
      // Nothing there (between two sections, or the footer): the last one stays marked.
      if (at) mark(links.get(at.id) ?? null);
    },
    { rootMargin: '-35% 0px -64% 0px' },
  );
  for (const section of document.querySelectorAll('main > section')) band.observe(section);
}
