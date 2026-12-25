/**
 * Holographic foil for the best covers: the cover tilts after the mouse like a card held in the
 * hand, and bands of color with a spot of light slide over it. One cover at a time, only while the
 * pointer is on it. Fetched when the mouse first reaches such a cover.
 */
const MAX_TILT = 13;

/**
 * Tilt `box` after the mouse until the mouse leaves `area` (its card on the page). The foil lies on
 * `side`, the element with the picture: the box itself, unless that is a card with two sides.
 */
export function holo(box: HTMLElement, area = box, side = box): void {
  if (box.dataset.holo === 'on') return;
  box.dataset.holo = 'on';
  const foil = document.createElement('span');
  foil.className = 'foil';
  foil.setAttribute('aria-hidden', 'true');
  side.append(foil);
  // `rotate` is a property of its own, so the lift and the podium's rise (transform, translate) stay.
  box.parentElement!.style.perspective = '700px';
  box.style.transition = 'rotate 0.12s ease-out, transform 0.25s, box-shadow 0.25s';

  let frame = 0;
  const follow = (e: PointerEvent): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const r = box.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      // Around the axis at a right angle to the way from the middle to the pointer.
      const [dx, dy] = [x - 0.5, y - 0.5];
      const tilt = Math.min(1, Math.hypot(dx, dy) * 2) * MAX_TILT;
      box.style.rotate = tilt < 0.2 ? 'none' : `${(-dy).toFixed(3)} ${dx.toFixed(3)} 0 ${tilt.toFixed(2)}deg`;
      foil.style.setProperty('--foil-x', `${(x * 100).toFixed(1)}%`);
      foil.style.setProperty('--foil-y', `${(y * 100).toFixed(1)}%`);
      foil.style.opacity = '1';
    });
  };
  const leave = (): void => {
    cancelAnimationFrame(frame);
    area.removeEventListener('pointermove', follow);
    area.removeEventListener('pointerleave', leave);
    box.style.transition = 'rotate 0.4s ease-out, transform 0.25s, box-shadow 0.25s';
    box.style.rotate = '';
    foil.style.opacity = '0';
    delete box.dataset.holo;
    setTimeout(() => {
      foil.remove();
      if (box.dataset.holo) return; // the mouse is back already
      box.style.transition = '';
      box.parentElement?.style.removeProperty('perspective');
    }, 420);
  };
  area.addEventListener('pointermove', follow);
  area.addEventListener('pointerleave', leave);
}
