/**
 * Small pieces of motion for the profile page. Each one is skipped when the system asks for
 * reduced motion, and the page reads the same without any of them.
 */

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const easeOut = (t: number): number => 1 - (1 - t) ** 3;

/**
 * The numbers in the header count up from zero once, when the page opens. Only plain numbers
 * ("6,361", "68.0") count; anything else ("Action", "–") is left alone. The last frame writes
 * back the exact text that was there. While a number counts, screen readers are given the final
 * value instead of the passing ones.
 */
export function countUp(container: HTMLElement, duration = 900): void {
  if (reducedMotion.matches) return;
  const counters = [...container.querySelectorAll('.stat__value')].flatMap((el) => {
    const node = el.firstChild;
    if (!(node instanceof Text)) return [];
    const text = node.data;
    const m = /^(\d{1,3}(?:,\d{3})*|\d+)(\.\d+)?$/.exec(text.trim());
    if (!m) return [];
    const decimals = m[2] ? m[2].length - 1 : 0;
    const target = Number.parseFloat(text.replace(/,/g, ''));
    const format = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const shown = document.createElement('span');
    shown.setAttribute('aria-hidden', 'true');
    const spoken = document.createElement('span');
    spoken.className = 'vh';
    spoken.textContent = text;
    node.replaceWith(shown, spoken);
    shown.append(node);
    // Puts the plain text back once the count is over.
    const settle = () => {
      if (shown.isConnected) shown.replaceWith(node);
      spoken.remove();
    };
    return [{ node, text, target, format, settle }];
  });
  if (counters.length === 0) return;
  const start = performance.now();
  const frame = (now: number) => {
    const t = Math.min((now - start) / duration, 1);
    for (const c of counters) {
      // A re-render may have replaced the numbers meanwhile; then this one is no longer shown.
      if (!c.node.isConnected) continue;
      c.node.data = t < 1 ? c.format(c.target * easeOut(t)) : c.text;
      if (t >= 1) c.settle();
    }
    if (t < 1) requestAnimationFrame(frame);
  };
  for (const c of counters) c.node.data = c.format(0);
  requestAnimationFrame(frame);
}

/**
 * Adds `is-in` to the element the first time enough of it is on screen. The styles that wait for
 * it apply only under `html.motion`, which this sets, so without script nothing is held back.
 */
export function revealOnce(el: Element | null, threshold = 0.35): void {
  if (!el || reducedMotion.matches || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('motion');
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      el.classList.add('is-in');
      io.disconnect();
    },
    { threshold },
  );
  io.observe(el);
}

/**
 * The highlight behind the pressed status tab is one element that slides (and stretches) to the
 * tab that was clicked. `place()` is called whenever the pressed tab changes.
 */
export function tabGlider(container: HTMLElement): { place: () => void } {
  const glider = document.createElement('span');
  glider.className = 'tabs__glider';
  glider.setAttribute('aria-hidden', 'true');
  container.prepend(glider);
  container.classList.add('tabs--glide');
  let first = true;
  const place = () => {
    const tab = container.querySelector<HTMLElement>('.tab[aria-pressed="true"]');
    glider.hidden = !tab;
    if (!tab) return;
    // The first placement (and any after a resize) jumps; only clicks slide.
    glider.style.transition = first || reducedMotion.matches ? 'none' : '';
    glider.style.inlineSize = `${tab.offsetWidth}px`;
    glider.style.blockSize = `${tab.offsetHeight}px`;
    glider.style.transform = `translate(${tab.offsetLeft}px, ${tab.offsetTop}px)`;
    first = false;
  };
  // Counts arrive later and fonts swap in: keep it on the tab when the tabs change size.
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      first = true;
      place();
    });
    for (const t of container.querySelectorAll('.tab')) ro.observe(t);
  }
  place();
  return { place };
}

/**
 * FLIP for the list: remember where each row is (by its key) before a re-render, then let each
 * row that is still there glide from its old place to the new one. Rows new to the screen rise
 * in a little. Only rows near the screen are animated.
 */
export function flipRows(list: HTMLElement): { play: () => void } | null {
  if (reducedMotion.matches || !('animate' in Element.prototype)) return null;
  const rowsNearScreen = () =>
    [...list.querySelectorAll<HTMLElement>(':scope > [data-key]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > -200 && r.top < window.innerHeight + 200;
    });
  const before = new Map(rowsNearScreen().map((el) => [el.dataset.key!, el.getBoundingClientRect()]));
  return {
    play() {
      const limit = window.innerHeight * 0.8;
      const clamp = (v: number) => Math.max(-limit, Math.min(limit, v));
      for (const el of rowsNearScreen()) {
        const old = before.get(el.dataset.key!);
        const now = el.getBoundingClientRect();
        const keyframes: Keyframe[] = old
          ? [{ transform: `translate(${clamp(old.left - now.left)}px, ${clamp(old.top - now.top)}px)` }, { transform: 'none' }]
          : [{ transform: 'translateY(14px)' }, { transform: 'none' }];
        if (old && Math.abs(old.left - now.left) < 1 && Math.abs(old.top - now.top) < 1) continue;
        el.animate(keyframes, { duration: 420, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
      }
    },
  };
}
