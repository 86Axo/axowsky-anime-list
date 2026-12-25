/**
 * The chart "Scores by tier" with a tile for every title, in the color of its cover. The page
 * arrives with one bar per tier, cut into the same tiles but all in the tier's color; this module
 * is fetched when the chart comes near the screen and gives each tile its own color, best score
 * first. With a mouse, a tile names its title and opens the details; on a phone the tiles are too
 * thin for a finger, so there the whole row opens the list with that tier (see global.css).
 */
import { rankRated, type ViewItem } from '../lib/model';

const HEX = /^#[0-9a-f]{6}$/;
const mouse = window.matchMedia('(hover: hover) and (pointer: fine)');

export interface TierTiles {
  /** Draw the tiles again, after the chart was rendered anew. */
  draw: (items: ViewItem[]) => void;
}

export function tierTiles(chart: HTMLElement, open: (item: ViewItem) => void): TierTiles {
  let byTier = new Map<string, ViewItem[]>();
  let lit: HTMLElement | null = null;

  const tip = document.createElement('div');
  tip.className = 'tile-tip';
  tip.hidden = true;
  // A help for the mouse only: the same titles are in the list, which the name of the tier opens.
  tip.setAttribute('aria-hidden', 'true');
  const score = document.createElement('strong');
  const name = document.createElement('span');
  tip.append(score, name);
  chart.after(tip);

  /** The tile under the pointer. The full height of the row counts, and so does the gap after a tile. */
  function tileAt(e: MouseEvent): { tile: HTMLElement; item: ViewItem } | null {
    const row = (e.target as Element).closest<HTMLElement>('[data-tier]');
    const bar = row?.querySelector<HTMLElement>('.bars__bar');
    const inTier = byTier.get(row?.dataset.tier ?? '');
    if (!bar || !inTier?.length) return null;
    const box = bar.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * inTier.length);
    const tile = bar.children[i] as HTMLElement | undefined;
    const item = inTier[i];
    return tile && item ? { tile, item } : null;
  }

  function light(tile: HTMLElement | null): void {
    if (tile === lit) return;
    lit?.classList.remove('is-lit');
    tile?.classList.add('is-lit');
    lit = tile;
  }
  function hide(): void {
    light(null);
    tip.hidden = true;
    chart.style.cursor = '';
  }

  chart.addEventListener('pointermove', (e) => {
    const at = mouse.matches ? tileAt(e) : null;
    if (!at) return hide();
    if (at.tile === lit) return;
    light(at.tile);
    chart.style.cursor = 'pointer';
    score.textContent = String(at.item.final);
    name.textContent = document.documentElement.dataset.titles === 'en' && at.item.titleEn ? at.item.titleEn : at.item.title;
    tip.hidden = false;
    // Over the tile, and never past the edge of the chart's column.
    const home = (tip.offsetParent ?? document.body).getBoundingClientRect();
    const box = at.tile.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    const x = Math.max(half, Math.min(home.width - half, box.left + box.width / 2 - home.left));
    tip.style.translate = `${x - half}px ${box.top - home.top - tip.offsetHeight - 6}px`;
  });
  chart.addEventListener('pointerleave', hide);
  chart.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a')) return;
    const at = mouse.matches ? tileAt(e) : null;
    if (!at) return;
    hide();
    open(at.item);
  });

  return {
    draw(items) {
      hide();
      byTier = new Map();
      for (const item of rankRated(items)) {
        const tier = item.tierId!;
        byTier.set(tier, [...(byTier.get(tier) ?? []), item]);
      }
      for (const row of chart.querySelectorAll<HTMLElement>('[data-tier]')) {
        const bar = row.querySelector('.bars__bar');
        const tiles = (byTier.get(row.dataset.tier!) ?? []).map((item) => {
          const tile = document.createElement('i');
          if (item.coverColor && HEX.test(item.coverColor)) tile.style.setProperty('--c', item.coverColor);
          return tile;
        });
        bar?.replaceChildren(...tiles);
      }
      chart.classList.add('bars--tiles');
    },
  };
}
