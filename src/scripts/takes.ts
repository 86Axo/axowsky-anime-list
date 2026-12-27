/**
 * The chart of "Hot takes". The mouse on a bar, a finger or the arrow keys pick it: the others step
 * back, and the sentence next to the chart tells how many titles the bar stands for, with a link to
 * them. A click of the mouse goes there right away; a finger hits a bar's neighbour too easily.
 */
export function gapChart(box: HTMLElement): void {
  let picked: HTMLElement | null = null;
  const barAt = (target: EventTarget | null): HTMLElement | null => {
    const bar = (target as Element | null)?.closest<HTMLElement>('.tilt__step') ?? null;
    return bar?.querySelector('input:enabled') ? bar : null;
  };
  const radioOf = (bar: HTMLElement): HTMLInputElement => bar.querySelector('input')!;

  function show(bar: HTMLElement | null): void {
    // Fresh notes draw the chart anew, so the one that was picked may be gone.
    if (bar === picked && (!bar || bar.classList.contains('is-picked'))) return;
    picked?.classList.remove('is-picked');
    picked = bar;
    const tilt = box.querySelector('.tilt');
    const pick = box.querySelector('.tilt__pick');
    if (!tilt || !pick) return;
    tilt.classList.toggle('is-picking', bar !== null);
    if (!bar) return void pick.replaceChildren();
    bar.classList.add('is-picked');
    const at = Number(radioOf(bar).value);
    pick.innerHTML =
      `${bar.querySelector('.tilt__says')!.innerHTML}. ` +
      `<a class="tilt__link" href="?q=gap:${at}&amp;sort=gap${at < 0 ? '&amp;dir=asc' : ''}#list" data-gap-link>Show in the list<span aria-hidden="true"> →</span></a>`;
  }

  box.addEventListener('pointerover', (e) => {
    const bar = e.pointerType === 'mouse' ? barAt(e.target) : null;
    if (bar) show(bar);
  });
  // The way from a bar to the link leads over the card, so only leaving the card ends it.
  box.addEventListener('pointerout', (e) => {
    const tilt = (e.target as Element).closest('.tilt');
    if (e.pointerType !== 'mouse' || !tilt || tilt.contains(e.relatedTarget as Node | null)) return;
    show(barAt(tilt.querySelector(':checked')));
  });

  let mouse = false;
  let again: HTMLElement | null = null;
  box.addEventListener('pointerdown', (e) => {
    mouse = e.pointerType === 'mouse';
    const bar = barAt(e.target);
    again = !mouse && bar && radioOf(bar).checked ? bar : null;
  });
  box.addEventListener('click', (e) => {
    const bar = barAt(e.target);
    if (!bar) return;
    // The arrow keys and the space bar send clicks as well, with no count: those only pick.
    if (mouse && e.detail > 0) {
      e.preventDefault();
      show(bar);
      box.querySelector<HTMLElement>('.tilt__link')?.click();
    } else if (again === bar && e.target === radioOf(bar)) {
      // A second tap lets go of it.
      radioOf(bar).checked = false;
      again = null;
      show(null);
    }
  });
  box.addEventListener('change', (e) => show(barAt(e.target)));

  // A finger drawn along the chart picks each bar it comes to. Up and down still scrolls the page.
  box.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || !(e.target as Element).closest('.tilt__chart')) return;
    const bar = barAt(document.elementFromPoint(e.clientX, e.clientY));
    if (!bar || radioOf(bar).checked) return;
    again = null;
    radioOf(bar).checked = true;
    show(bar);
  });
}
