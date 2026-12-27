/**
 * The header on a computer: a tilted wall of covers. The page arrives with its middle row (my
 * Top 10, see renderHeroCovers); this module, fetched once the page has loaded, adds a row above
 * and below with the next best titles, which fly in from the depth, and lets the wall lean a
 * little after the mouse. Narrow screens keep the single strip and never fetch any of it.
 */
import { rankRated, type ViewItem } from '../lib/model';
import { reducedMotion } from './motion';

const PER_ROW = 12;

export interface Wall {
  /** Put the outer rows back after the middle row was rendered anew. */
  fill: (items: ViewItem[]) => void;
}

export function buildWall(hero: HTMLElement, wall: HTMLElement, items: ViewItem[]): Wall {
  const row = (covers: ViewItem[], place: 'above' | 'below'): HTMLElement => {
    const track = document.createElement('div');
    track.className = `hero__track hero__track--${place}`;
    // Twice, like the middle row, so the loop has no seam.
    for (const item of [...covers, ...covers]) {
      const img = new Image(225, 318);
      img.alt = '';
      img.decoding = 'async';
      img.fetchPriority = 'low';
      img.src = item.image!;
      track.append(img);
    }
    return track;
  };
  const rows = (list: ViewItem[]): [HTMLElement, HTMLElement] | null => {
    const next = rankRated(list).filter((i) => i.image).slice(10, 10 + 2 * PER_ROW);
    if (next.length < 2 * PER_ROW) return null;
    return [row(next.slice(0, PER_ROW), 'above'), row(next.slice(PER_ROW), 'below')];
  };
  const fill = (list: ViewItem[]): HTMLElement[] => {
    wall.querySelectorAll('.hero__track--above, .hero__track--below').forEach((el) => el.remove());
    const outer = rows(list);
    if (!outer) return [];
    wall.prepend(outer[0]);
    wall.append(outer[1]);
    return outer;
  };

  const outer = fill(items);
  if (!reducedMotion.matches) lean(hero, wall);
  if (outer.length > 0 && !reducedMotion.matches && window.scrollY < window.innerHeight / 2) flyIn(outer, hero);
  return { fill };
}

/** The covers on screen come out of the depth, one shortly after another, and settle into the wall. */
function flyIn(rows: HTMLElement[], hero: HTMLElement): void {
  const box = hero.getBoundingClientRect();
  const covers = rows.flatMap((r) => [...r.querySelectorAll('img')]);
  const seen = covers.filter((img) => {
    const r = img.getBoundingClientRect();
    return r.right > -50 && r.left < box.right + 50;
  });
  const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
  const from = seen.map((img) => {
    const r = img.getBoundingClientRect();
    return `translate(${(cx - (r.left + r.width / 2)) * 0.55}px, ${(cy - (r.top + r.height / 2)) * 0.55}px) scale(0.25)`;
  });
  for (const img of seen) img.style.opacity = '0';
  const flights = new Set<Animation>();
  let over = false;
  // Whoever scrolls on finds them in place: covers in flight would make every frame of it dearer.
  const land = () => {
    if (window.scrollY < window.innerHeight * 0.15) return;
    over = true;
    window.removeEventListener('scroll', land);
    for (const flight of flights) flight.finish();
    for (const img of seen) img.style.opacity = '';
  };
  window.addEventListener('scroll', land, { passive: true });
  const landed = seen.map(async (img, n) => {
    // Each sets off when its own picture is there; one that is slow keeps none of the others waiting.
    await img.decode().catch(() => undefined);
    if (over) return;
    const flight = img.animate([{ opacity: 0, transform: from[n] }, { opacity: 1, offset: 0.45 }, { opacity: 1, transform: 'none' }], {
      duration: 850,
      delay: Math.random() * 200,
      easing: 'cubic-bezier(0.16, 0.9, 0.3, 1)',
      fill: 'backwards',
    });
    img.style.opacity = '';
    flights.add(flight);
    await flight.finished.catch(() => undefined);
  });
  void Promise.all(landed).then(() => window.removeEventListener('scroll', land));
}

/** The wall leans after the mouse, a few degrees at most. */
function lean(hero: HTMLElement, wall: HTMLElement): void {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let frame = 0;
  hero.addEventListener(
    'pointermove',
    (e) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const x = e.clientX / window.innerWidth - 0.5;
        const y = e.clientY / window.innerHeight - 0.5;
        // On top of the wall's own tilt, which stays in the stylesheet.
        wall.style.translate = `${(x * -26).toFixed(1)}px ${(y * -18).toFixed(1)}px`;
        wall.style.rotate = `${(-y).toFixed(3)} ${x.toFixed(3)} 0 ${(Math.hypot(x, y) * 6).toFixed(2)}deg`;
      });
    },
    { passive: true },
  );
  hero.addEventListener('pointerleave', () => {
    cancelAnimationFrame(frame);
    wall.style.translate = '';
    wall.style.rotate = '';
  });
}
