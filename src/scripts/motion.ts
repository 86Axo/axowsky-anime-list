/**
 * Small pieces of motion for the profile page. Each one is skipped when the system asks for
 * reduced motion, and the page reads the same without any of them.
 */

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const GLIDE = 'cubic-bezier(0.2, 0, 0, 1)';

/**
 * The numbers in the header count up from zero once, when the page opens. Only plain numbers
 * ("6,361", "68.0") count; anything else ("Action", "–") is left alone. The last frame writes
 * back the exact text that was there. While a number counts, screen readers are given the final
 * value instead of the passing ones.
 */
export function countUp(container: HTMLElement, duration = 900): void {
  if (reducedMotion.matches) return;
  const counters = [...container.querySelectorAll('.stat__value')].flatMap((el) => {
    const node = (el.querySelector('.stat__link') ?? el).firstChild;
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
export function revealOnce(el: Element | null, threshold = 0.35, then?: () => void): void {
  if (!el || reducedMotion.matches || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('motion');
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      el.classList.add('is-in');
      then?.();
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
  // Counts arrive later and fonts swap in: keep it on the tab when the tabs change size. The observer
  // also reports once at the start, before the first paint, when the layout is known anyway;
  // measuring here would make the browser work it out an extra time while the page starts.
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      first = true;
      place();
    });
    for (const t of container.querySelectorAll('.tab')) ro.observe(t);
  } else place();
  return { place };
}

/** Rows this far above and below the screen (px) still glide. */
export const NEAR_SCREEN = 200;

/**
 * FLIP for the list: remember where each row is (by its key) before a re-render, then let each
 * row that is still there glide from its old place to the new one. Rows new to the screen rise
 * in a little. Only rows near the screen are animated.
 */
export function flipRows(list: HTMLElement): { play: () => void } | null {
  if (reducedMotion.matches || !('animate' in Element.prototype)) return null;
  const rowsNearScreen = () =>
    [...list.querySelectorAll<HTMLElement>(':scope > [data-key]')]
      .map((el) => [el, el.getBoundingClientRect()] as const)
      .filter(([, r]) => r.bottom > -NEAR_SCREEN && r.top < window.innerHeight + NEAR_SCREEN);
  const before = new Map(rowsNearScreen().map(([el, r]) => [el.dataset.key!, r]));
  return {
    play() {
      const limit = window.innerHeight * 0.8;
      const clamp = (v: number) => Math.max(-limit, Math.min(limit, v));
      for (const [el, now] of rowsNearScreen()) {
        const old = before.get(el.dataset.key!);
        const keyframes: Keyframe[] = old
          ? [{ transform: `translate(${clamp(old.left - now.left)}px, ${clamp(old.top - now.top)}px)` }, { transform: 'none' }]
          : [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, offset: 0.6 }, { transform: 'none' }];
        if (old && Math.abs(old.left - now.left) < 1 && Math.abs(old.top - now.top) < 1) continue;
        el.animate(keyframes, { duration: 420, easing: GLIDE });
      }
    },
  };
}

/**
 * The same for a change of view (rows, covers, tier list), where a title keeps nothing but its
 * cover: each cover on screen before and after flies from its old place and size to the new one,
 * while the rest of its row fades in. Moving the covers themselves, instead of a view transition
 * with a name for each, costs the browser about half as much on a slow phone.
 */
export function flipCovers(root: HTMLElement): { play: () => void } | null {
  if (reducedMotion.matches || !('animate' in Element.prototype)) return null;
  const coversOnScreen = () =>
    [...root.querySelectorAll<HTMLElement>('.item__cover, .tl-item__open')].flatMap((box) => {
      const r = box.getBoundingClientRect();
      if (r.width === 0 || r.bottom <= 0 || r.top >= window.innerHeight) return [];
      const key = box.dataset.open ?? box.closest<HTMLElement>('[data-key]')?.dataset.key;
      return key ? [{ key, box, r, img: box.querySelector('img') }] : [];
    });
  const before = new Map(coversOnScreen().map((c) => [c.key, { r: c.r, src: c.img?.currentSrc }]));
  return {
    play() {
      const now = coversOnScreen();
      // The rows of the tier list slide in one after another; one that a cover lands in is there at once.
      const landing = new Set(now.filter((c) => before.has(c.key)).map((c) => c.box.closest<HTMLElement>('.tl__row')));
      landing.forEach((row) => row && (row.style.animation = 'none'));
      const places = landing.has(null) ? now : coversOnScreen();
      for (const { key, box, r, img } of places) {
        const row = box.closest<HTMLElement>('li')!;
        const old = before.get(key);
        if (!old) {
          if (!row.closest('.tl__row') || landing.has(row.closest<HTMLElement>('.tl__row'))) row.animate({ opacity: [0, 1] }, { duration: 260, easing: 'ease-out' });
          continue;
        }
        // The new view may want another size of the picture: until it is there, show the one that was.
        if (img && old.src && !img.complete) {
          img.style.backgroundImage = `url("${old.src}")`;
          img.style.backgroundSize = 'cover';
          img.addEventListener('load', () => img.style.removeProperty('background-image'), { once: true });
        }
        row.style.zIndex = '1';
        const flight = box.animate(
          [
            { transformOrigin: '0 0', transform: `translate(${old.r.left - r.left}px, ${old.r.top - r.top}px) scale(${old.r.width / r.width})` },
            { transformOrigin: '0 0', transform: 'none' },
          ],
          { duration: 420, easing: GLIDE },
        );
        flight.finished.catch(() => undefined).then(() => (row.style.zIndex = ''));
        for (const part of row.children) if (part !== box) part.animate({ opacity: [0, 1] }, { duration: 260, easing: 'ease-out' });
      }
    },
  };
}

/**
 * The endless effects (the S+ glint, the perfect glow and ring, the drifting header covers) run
 * only while their element is on screen or close to it. Off screen nobody sees them, yet each
 * frame of them still costs the browser work, and dozens at once made scrolling stutter.
 *
 * Nothing looks different: an effect that comes back into view continues from where it would be
 * had it never stopped, so the glints still cross the badges together.
 */
export function runOnlyOnScreen(selector: string): void {
  if (!('IntersectionObserver' in window) || !('getAnimations' in Element.prototype)) return;
  const endless = (el: Element): Animation[] =>
    el.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations === Infinity);
  /** When each endless animation started, so it can be put back on its own clock. */
  const started = new WeakMap<Animation, CSSNumberish>();
  const onScreen = new WeakMap<Element, boolean>();
  const sync = (el: Element): void => {
    const visible = onScreen.get(el) ?? true;
    for (const a of endless(el)) {
      if (!started.has(a)) {
        // Not started yet (it starts on the next frame): decide once it has a start time.
        if (a.startTime === null) {
          if (a.playState !== 'paused') a.ready.then(() => sync(el), () => {}); // rejected when the element goes away
          continue;
        }
        started.set(a, a.startTime);
      }
      if (!visible) {
        if (a.playState === 'running') a.pause();
      } else if (a.playState === 'paused') {
        a.play();
        a.startTime = started.get(a)!;
      }
    }
  };
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        onScreen.set(e.target, e.isIntersecting);
        sync(e.target);
      }
    },
    { rootMargin: '96px' },
  );
  const watch = (root: Element | Document): void => {
    if (root instanceof Element && root.matches(selector)) io.observe(root);
    root.querySelectorAll(selector).forEach((el) => io.observe(el));
  };
  const unwatch = (root: Element): void => {
    if (root.matches(selector)) io.unobserve(root);
    root.querySelectorAll(selector).forEach((el) => io.unobserve(el));
  };
  watch(document);
  // Rows and cards are redrawn as the list is filtered or grows: follow them.
  new MutationObserver((records) => {
    for (const r of records) {
      r.removedNodes.forEach((n) => n instanceof Element && unwatch(n));
      r.addedNodes.forEach((n) => n instanceof Element && watch(n));
    }
  }).observe(document.body, { childList: true, subtree: true });
}

/** Everything that animates without end (see global.css, "The motion"). */
export const ENDLESS_EFFECTS =
  '.tier--top, .item--perfect .item__cover, .top-item--perfect .top-item__cover, .watch-card--perfect .watch-card__cover, .details--perfect .details__cover, .hero__track';
