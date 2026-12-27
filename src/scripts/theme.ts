/** JP | EN: titles in romaji or in English where they have one, remembered like the theme. */
export function initTitlesToggle(): void {
  const group = document.getElementById('titles-toggle');
  if (!group) return;
  const opts = [...group.querySelectorAll<HTMLButtonElement>('button[data-titles]')];
  const root = document.documentElement;
  const sync = () => {
    const current = root.dataset.titles === 'en' ? 'en' : 'romaji';
    for (const o of opts) o.setAttribute('aria-pressed', String(o.dataset.titles === current));
  };
  group.addEventListener('click', (e) => {
    const opt = (e.target as Element).closest<HTMLButtonElement>('button[data-titles]');
    if (!opt) return;
    const en = opt.dataset.titles === 'en';
    if (en) root.dataset.titles = 'en';
    else delete root.dataset.titles;
    try {
      localStorage.setItem('titles', en ? 'en' : 'romaji');
    } catch {
      /* the choice lasts for this page view */
    }
    sync();
  });
  sync();
}

/** Theme toggle: follows the OS until a choice is made, then remembers it. */
export function initThemeToggle(): void {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const current = (): 'light' | 'dark' => {
    const set = root.dataset.theme;
    return set === 'light' || set === 'dark' ? set : media.matches ? 'dark' : 'light';
  };
  const label = () => btn.setAttribute('aria-label', `Switch to ${current() === 'dark' ? 'light' : 'dark'} theme`);

  btn.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    const apply = () => {
      root.dataset.theme = next;
      label();
    };
    try {
      localStorage.setItem('theme', next);
    } catch {
      /* private mode or blocked storage: the choice lasts for this page view */
    }
    if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const { ready, finished } = document.startViewTransition(apply);
      // On a very busy computer the browser gives the fade up; the theme is changed all the same.
      ready.catch(() => {});
      finished.catch(() => {});
    } else apply();
  });
  media.addEventListener('change', label);
  label();
}
