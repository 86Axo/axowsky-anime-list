/**
 * The small charts of "Hot takes" and "Best episodes". The mouse on a column, a finger or the arrow
 * keys pick it: the others step back, and the sentence next to the chart is about the picked one,
 * with a link to its titles in the list. A click of the mouse goes there right away; a finger hits
 * a neighbour too easily. Each column is a <label> with a radio button.
 */
export interface ColumnChart {
  /** The card with the chart and the sentence. */
  card: string;
  chart: string;
  column: string;
  /** The sentence in each column, which is its name for a screen reader. */
  says: string;
  /** Where the sentence about the picked one is shown, over the one that stands there otherwise. */
  pick: string;
  sentence: (says: string, link: string) => string;
  /** The titles of a column in the list. */
  link: (value: string) => string;
}

export function pickColumns(box: HTMLElement, c: ColumnChart): void {
  let picked: HTMLElement | null = null;
  const columnAt = (target: EventTarget | null): HTMLElement | null => {
    const column = (target as Element | null)?.closest<HTMLElement>(c.column) ?? null;
    return column?.querySelector('input:enabled') ? column : null;
  };
  const radioOf = (column: HTMLElement): HTMLInputElement => column.querySelector('input')!;

  function show(column: HTMLElement | null): void {
    // Fresh notes draw the chart anew, so the one that was picked may be gone.
    if (column === picked && (!column || column.classList.contains('is-picked'))) return;
    picked?.classList.remove('is-picked');
    picked = column;
    const pick = box.querySelector(c.pick);
    if (!pick) return;
    pick.closest(c.card)!.classList.toggle('is-picking', column !== null);
    if (!column) return void pick.replaceChildren();
    column.classList.add('is-picked');
    pick.innerHTML = c.sentence(
      column.querySelector(c.says)!.innerHTML,
      `<a class="pick-link" href="${c.link(radioOf(column).value)}#list" data-list-link>Show in the list<span aria-hidden="true"> →</span></a>`,
    );
  }

  box.addEventListener('pointerover', (e) => {
    const column = e.pointerType === 'mouse' ? columnAt(e.target) : null;
    if (column) show(column);
  });
  // The way from a column to the link leads over the card, so only leaving the card ends it.
  box.addEventListener('pointerout', (e) => {
    const card = (e.target as Element).closest(c.card);
    if (e.pointerType !== 'mouse' || !card || card.contains(e.relatedTarget as Node | null)) return;
    show(columnAt(card.querySelector(':checked')));
  });

  let mouse = false;
  let again: HTMLElement | null = null;
  box.addEventListener('pointerdown', (e) => {
    mouse = e.pointerType === 'mouse';
    const column = columnAt(e.target);
    again = !mouse && column && radioOf(column).checked ? column : null;
  });
  box.addEventListener('click', (e) => {
    const column = columnAt(e.target);
    if (!column) return;
    const tile = (e.target as Element).closest('[data-open]');
    // The arrow keys and the space bar send clicks as well, with no count: those only pick.
    if (mouse && e.detail > 0) {
      e.preventDefault();
      if (tile) return; // opens its title
      show(column);
      box.querySelector<HTMLElement>(`${c.pick} .pick-link`)?.click();
      return;
    }
    // A tile is too small for a finger: there the click is for the column.
    if (tile) e.stopPropagation();
    if (again === column && e.target === radioOf(column)) {
      // A second tap lets go of it.
      radioOf(column).checked = false;
      again = null;
      show(null);
    }
  });
  box.addEventListener('change', (e) => show(columnAt(e.target)));

  // A finger drawn along the chart picks each column it comes to. Up and down still scrolls the page.
  box.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || !(e.target as Element).closest(c.chart)) return;
    const column = columnAt(document.elementFromPoint(e.clientX, e.clientY));
    if (!column || radioOf(column).checked) return;
    again = null;
    radioOf(column).checked = true;
    show(column);
  });
}
