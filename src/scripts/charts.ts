/**
 * The section "Charts" at work; fetched when it comes near the screen. The page arrives with plain
 * bars. This module puts a tile on each step of the tier rows and the year columns, in the color of
 * the title's cover, and links the charts: a row, a column or a tier that is picked is the lens
 * through which all of them are seen, and every number then counts only its titles.
 *
 * With a mouse, a tile names its title and opens the details. A finger cannot hit a tile, so there
 * the whole row or column picks the lens, and a finger drawn along the years runs through them.
 */
import {
  inLens,
  lensLink,
  meanChip,
  renderBars,
  renderCharts,
  renderLens,
  renderTime,
  startedOnly,
  sumUp,
  timeNote,
  type BarKey,
  type BarOrder,
  type Lens,
  type LensKey,
} from '../lib/charts';
import { rankRated, type ViewItem } from '../lib/model';

const HEX = /^#[0-9a-f]{6}$/;
const mouse = window.matchMedia('(hover: hover) and (pointer: fine)');
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

interface Tile {
  el: HTMLElement;
  item: ViewItem;
}
export interface Charts {
  /** Take these titles; `fresh` when they are not the ones the page was built with. */
  draw: (items: ViewItem[], series: Map<string, string>, fresh: boolean) => void;
}

export function chartsSection(root: HTMLElement, open: (item: ViewItem) => void): Charts {
  let items: ViewItem[] = [];
  let series = new Map<string, string>();
  let lens: Lens | null = null;
  const orders: Partial<Record<BarKey, BarOrder>> = {};
  /** The tiles of each bar in the order they are seen: with a lens, its titles come first. */
  let tiles = new Map<HTMLElement, Tile[]>();
  let lit: HTMLElement | null = null;

  const radios = () => [...root.querySelectorAll<HTMLInputElement>('input[name^="lens-"]')];
  const lensOf = (input: HTMLInputElement): Lens => ({ by: input.name.slice(5) as LensKey, value: input.value });

  // ── The name of the tile under the pointer ──
  const tip = document.createElement('div');
  tip.className = 'tile-tip';
  tip.hidden = true;
  // A help for the mouse only: the same titles are in the list.
  tip.setAttribute('aria-hidden', 'true');
  const score = document.createElement('strong');
  const name = document.createElement('span');
  tip.append(score, name);
  $('chart-grid').append(tip);

  /** The tile under the pointer; the gap after a tile counts as well. */
  function tileAt(e: MouseEvent): Tile | null {
    const target = e.target as Element;
    const column = target.closest('.years__col');
    const bar = (column ?? target.closest('.bars--tiers .bars__row'))?.querySelector<HTMLElement>('.years__bar, .bars__bar');
    const list = bar ? tiles.get(bar) : undefined;
    if (!bar || !list?.length) return null;
    const box = bar.getBoundingClientRect();
    const part = column ? (box.bottom - e.clientY) / box.height : (e.clientX - box.left) / box.width;
    return list[Math.floor(part * list.length)] ?? null;
  }
  function light(el: HTMLElement | null): void {
    lit?.classList.remove('is-lit');
    el?.classList.add('is-lit');
    lit = el;
  }
  function hideTip(): void {
    if (!lit) return;
    light(null);
    tip.hidden = true;
  }
  root.addEventListener('pointermove', (e) => {
    const at = mouse.matches && e.pointerType === 'mouse' ? tileAt(e) : null;
    if (!at) return hideTip();
    if (at.el === lit) return;
    light(at.el);
    score.textContent = String(at.item.final ?? '–');
    name.textContent = document.documentElement.dataset.titles === 'en' && at.item.titleEn ? at.item.titleEn : at.item.title;
    tip.hidden = false;
    // Over the tile, and never past the edge of the charts.
    const home = $('chart-grid').getBoundingClientRect();
    const box = at.el.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    const x = Math.max(half, Math.min(home.width - half, box.left + box.width / 2 - home.left));
    tip.style.translate = `${x - half}px ${box.top - home.top - tip.offsetHeight - 6}px`;
  });
  root.addEventListener('pointerleave', hideTip);

  /** Rows that stay keep their picture, which would flash if it were put in anew. */
  function showTime(shown: ViewItem[]): void {
    const box = $('time-chart');
    const covers = new Map([...box.querySelectorAll('img')].map((img) => [img.getAttribute('src'), img]));
    box.innerHTML = renderTime(shown, series);
    for (const img of box.querySelectorAll('img')) {
      const had = covers.get(img.getAttribute('src'));
      if (had) img.replaceWith(had);
    }
  }

  // ── The lens ──
  /** Every number counts the titles of the lens; a faint rest of the bar shows what there is in all. */
  function look(): void {
    hideTip();
    const seen = lens ? new Set(items.filter((i) => inLens(i, lens!))) : null;
    root.toggleAttribute('data-lens', seen !== null);
    for (const list of tiles.values()) {
      for (const t of list) t.el.classList.toggle('is-out', seen !== null && !seen.has(t.item));
      const place = (t: Tile) => Number(seen !== null && !seen.has(t.item)) * 1e4 + Number(t.el.dataset.at);
      list.sort((a, b) => place(a) - place(b));
    }
    for (const input of radios()) {
      const of = lensOf(input);
      input.checked = lens !== null && of.by === lens.by && of.value === lens.value;
      const all = items.filter((i) => inLens(i, of));
      const { count, mean } = sumUp(seen ? all.filter((i) => seen.has(i)) : all);
      const row = input.parentElement!;
      row.classList.toggle('is-none', seen !== null && count === 0);
      row.querySelector('.bars__value, .years__value')!.textContent = of.by === 'year' && count === 0 ? '' : String(count);
      const chip = row.querySelector('.bars__mean');
      if (chip) {
        chip.innerHTML = meanChip(mean);
        // On the bar itself: set on the row, the browser would work through everything in it.
        row.querySelector<HTMLElement>('.bars__bar')!.style.setProperty('--part', all.length ? (count / all.length).toFixed(3) : '0');
      }
    }
    const shown = seen ? [...seen] : items;
    $('time-note').textContent = timeNote(shown, series);
    showTime(shown);
    $('lens-hint').hidden = lens !== null;
    $('lens-text').innerHTML = lens ? renderLens(lens, shown) : '';
    $('lens-tools').hidden = lens === null;
    if (lens) $<HTMLAnchorElement>('lens-list').href = lensLink(lens);
  }
  function pick(next: Lens | null): void {
    lens = next;
    look();
  }
  root.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    if (input.name?.startsWith('lens-')) pick(lensOf(input));
  });
  $('lens-clear').addEventListener('click', () => {
    const back = root.querySelector<HTMLInputElement>('input:checked');
    pick(null);
    // The button is gone now: the keyboard goes on from the row that was picked.
    back?.focus({ preventScroll: true });
  });

  // A second click on what is picked lets go of it. (The arrow keys send clicks as well: those pick.)
  let pressed: HTMLInputElement | null = null;
  root.addEventListener('pointerdown', (e) => {
    const input = (e.target as Element).closest('label')?.querySelector<HTMLInputElement>('input');
    pressed = input?.checked ? input : null;
  });
  root.addEventListener('click', (e) => {
    const order = (e.target as Element).closest<HTMLElement>('[data-order]');
    if (order) {
      const by = order.closest<HTMLElement>('[data-by]')!.dataset.by as BarKey;
      orders[by] = order.dataset.order as BarOrder;
      $(`${by}-chart`).innerHTML = renderBars(items, by, orders[by]);
      $(`${by}-chart`).querySelector<HTMLElement>(`[data-order="${orders[by]}"]`)!.focus({ preventScroll: true });
      return look();
    }
    const at = mouse.matches && !(e.target instanceof HTMLInputElement) ? tileAt(e) : null;
    if (at) {
      // The tile, not the row it lies on.
      e.preventDefault();
      hideTip();
      return open(at.item);
    }
    if (pressed && e.target === pressed) pick(null);
    if (e.target instanceof HTMLInputElement) pressed = null;
  });

  // A finger drawn along the years picks each one it comes to. Up and down still scrolls the page.
  root.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || !(e.target as Element).closest('.years')) return;
    const col = document.elementFromPoint(e.clientX, e.clientY)?.closest('.years__col');
    const input = col?.querySelector<HTMLInputElement>('input:not(:disabled)');
    if (input && !input.checked) {
      pressed = null;
      pick(lensOf(input));
    }
  });

  /** A tile per title: the best score first, those without a score last. */
  function lay(): void {
    tiles = new Map();
    const ranked = [...new Set([...rankRated(items), ...items])];
    for (const input of radios()) {
      const of = lensOf(input);
      if (of.by !== 'tier' && of.by !== 'year') continue;
      const bar = input.parentElement!.querySelector<HTMLElement>('.bars__bar, .years__bar')!;
      const list = ranked
        .filter((i) => inLens(i, of))
        .map((item, n) => {
          const el = document.createElement('i');
          el.dataset.at = String(n);
          if (item.coverColor && HEX.test(item.coverColor)) el.style.setProperty('--c', item.coverColor);
          return { el, item };
        });
      bar.replaceChildren(...list.map((t) => t.el));
      tiles.set(bar, list);
    }
    root.classList.add('has-tiles');
  }

  return {
    draw(all, byKey, fresh) {
      items = startedOnly(all);
      series = byKey;
      if (fresh) {
        for (const [id, html] of Object.entries(renderCharts(all, series))) $(id).innerHTML = html;
        for (const by of Object.keys(orders) as BarKey[]) $(`${by}-chart`).innerHTML = renderBars(items, by, orders[by]);
      }
      lay();
      // Something may have been picked before this was here.
      const early = root.querySelector<HTMLInputElement>('input[name^="lens-"]:checked');
      if (!lens && early) lens = lensOf(early);
      if (lens && !items.some((i) => inLens(i, lens!))) lens = null;
      if (lens || fresh) look();
    },
  };
}
