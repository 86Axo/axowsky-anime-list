import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const titles = (page: Page) => page.locator('#anime-list .item__title');

/** Wait until the client script has loaded the data and taken over the list. */
async function ready(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#result-count')).toContainText(/titles/);
  await page.waitForFunction(() => document.querySelector('#theme-toggle')?.getAttribute('aria-label')?.startsWith('Switch to'));
  await page.waitForLoadState('networkidle');
}
/** Go to the charts and wait for their script, which is fetched on the way there. */
async function openCharts(page: Page): Promise<void> {
  await page.locator('#charts').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await expect(page.locator('#charts')).toHaveClass(/has-tiles/);
}

test('loads the profile page with every section', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // Cover images come from MAL's CDN; a blocked or offline CDN must not fail the smoke test.
    if (m.type() === 'error' && !m.location().url.includes('myanimelist.net')) errors.push(m.text());
  });
  await ready(page);

  await expect(page).toHaveTitle("Axo86's Anime List");
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Axo86's Anime List");
  for (const name of ['Currently watching', 'Top 10', 'Full list', 'Charts']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }
  await expect(page.locator('#stats .stat')).toHaveCount(6);
  await expect(page.locator('#top-list .top-item')).toHaveCount(10);
  expect(await titles(page).count()).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test('page does not scroll sideways', async ({ page }) => {
  await ready(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('theme toggle switches themes and remembers the choice', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await ready(page);
  const html = page.locator('html');
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();

  await page.locator('#theme-toggle').click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await background()).not.toBe(light);

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');

  await page.locator('#theme-toggle').click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  expect(await background()).toBe(light);
});

test('follows the system theme when no choice was made', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await ready(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  expect(scheme).toContain('dark');
  // Paint the background onto a canvas to read it as plain RGB, whatever color syntax the browser reports.
  const lightness = await page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 255, g = 255, b = 255] = ctx.getImageData(0, 0, 1, 1).data;
    return r + g + b;
  });
  expect(lightness).toBeLessThan(200);
});

test('the header backdrop drifts in a seamless loop, and stands still when motion is reduced', async ({ page }) => {
  await ready(page);
  // The row that comes with the page; a wide window adds one above and one below.
  const track = page.locator('#hero-covers .hero__track:not(.hero__track--above, .hero__track--below)');
  await expect(page.locator('#hero-covers')).toBeVisible();
  expect(await track.evaluate((el) => getComputedStyle(el).animationName)).toBe('hero-drift');
  // It really moves, and to the right.
  const x = () => track.evaluate((el) => el.getBoundingClientRect().left);
  const before = await x();
  await page.waitForTimeout(700);
  expect(await x()).toBeGreaterThan(before);
  // Two identical halves: sliding by half the width shows the same covers again.
  const sources = await track.locator('img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).src));
  expect(sources.length % 2).toBe(0);
  expect(sources.slice(0, sources.length / 2)).toEqual(sources.slice(sources.length / 2));
  // The track is wider than twice the window, so no gap ever shows.
  const width = await track.evaluate((el) => el.getBoundingClientRect().width);
  expect(width / 2).toBeGreaterThan(page.viewportSize()!.width);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await track.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
});

test('status tabs, search and view toggle filter the list and update the URL', async ({ page }) => {
  await ready(page);

  // Status tab
  const completed = page.locator('#status-tabs .tab[data-status="completed"]');
  const expected = Number(await completed.locator('.tab__count').innerText());
  await completed.click();
  await expect(completed).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/[?&]status=completed/);
  await expect(page.locator('#result-count')).toHaveText(new RegExp(`^${expected} of \\d+ titles$`));
  for (const status of await page.locator('#anime-list .item__status').allInnerTexts()) expect(status.trim()).toBe('Completed');

  // Search, focused with "/"
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('/');
  await expect(page.locator('#search')).toBeFocused();
  await page.keyboard.type('code geass');
  await expect(page).toHaveURL(/[?&]q=code\+geass/);
  const found = await titles(page).allInnerTexts();
  expect(found.length).toBeGreaterThan(0);
  for (const t of found) expect(t.toLowerCase()).toContain('code geass');

  // Nothing found → empty state, then clear
  await page.locator('#search').fill('zzzz-no-such-anime');
  await expect(page.locator('#empty')).toBeVisible();
  await page.locator('#empty-clear').click();
  await expect(page.locator('#empty')).toBeHidden();
  await expect(page).toHaveURL(/\/$/);

  // View toggle
  await page.locator('.view-toggle [data-view="grid"]').click();
  await expect(page.locator('#anime-list')).toHaveAttribute('data-view', 'grid');
  await expect(page).toHaveURL(/[?&]view=grid/);
});

test('the columns of the score chart filter by tier, and follow the other filters', async ({ page }) => {
  await ready(page);
  const column = (value: string) => page.locator('#filter-tier .spread__opt', { has: page.locator(`input[value="${value}"]`) });
  const count = async (value: string) => Number(await column(value).locator('.spread__count').innerText());
  const s = await count('s');
  await column('s').click();
  await expect(page).toHaveURL(/[?&]tier=s(&|$)/);
  await expect(page.locator('#result-count')).toHaveText(new RegExp(`^${s} of \\d+ titles$`));
  for (const t of await page.locator('#anime-list .item .tier__name').allTextContents()) expect(t).toBe('S');
  // The other columns still say what they would show; a second click lets go.
  expect(await count('sp')).toBeGreaterThan(0);
  await column('s').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#filter-tier input[value=""]')).toBeChecked();

  // With the keyboard it is one stop, and the arrows choose; empty tiers are stepped over.
  await page.locator('#status-tabs .tab[data-status="dropped"]').click();
  await page.locator('#filter-tier input[value=""]').focus();
  await page.keyboard.press('ArrowRight');
  const chosen = page.locator('#filter-tier input:checked');
  expect(await chosen.inputValue()).not.toBe('');
  expect(await count(await chosen.inputValue())).toBe(await titles(page).count());
  await page.locator('#clear-filters').click();

  // The honorable mentions have a switch of their own.
  await page.locator('#only-mentions').click();
  await expect(page).toHaveURL(/[?&]tier=highlighted/);
  await expect(page.locator('#only-mentions')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#only-mentions').click();
  await expect(page).toHaveURL(/\/$/);
});

test('headings divide the list, stay under the bar, and lead back to the filters', async ({ page }) => {
  await ready(page);
  const heads = page.locator('#anime-list > .lhead');
  await expect(heads.first()).toContainText('Masterpiece');
  const jump = page.locator('#list-jump a');
  await expect(jump).toBeHidden();
  // Deep in the second part, its heading is the one in sight, right under the top bar.
  await page.locator('#anime-list > .lhead:nth-of-type(n+2) + .item + .item + .item').first().evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const bar = await page.locator('.topbar').evaluate((el) => el.getBoundingClientRect().bottom);
  const top = await heads.nth(1).evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(top - bar)).toBeLessThan(3);
  await expect(jump).toBeVisible();
  await jump.click();
  await expect(page.locator('#search')).toBeInViewport();
  await expect(jump).toBeHidden();
  // No heading twice when more rows come in.
  await page.locator('#show-all').evaluate((el: HTMLElement) => el.click());
  await expect(titles(page)).toHaveCount(Number((await page.locator('#list-total').innerText()).replace(/\D/g, '')));
  const names = await heads.allInnerTexts();
  expect(new Set(names).size).toBe(names.length);
  const shown = (await page.locator('#anime-list > .lhead .lhead__count').allInnerTexts()).reduce((sum, n) => sum + Number(n), 0);
  expect(shown).toBe(await titles(page).count());
});

test('a click on a column sorts by it, a second one turns the order; titles go by the name shown', async ({ page, isMobile }) => {
  await ready(page);
  if (!isMobile) {
    const column = page.locator('#list-head [data-sort-by="title"]');
    await column.click();
    await expect(page).toHaveURL(/[?&]sort=title(&|$)/);
    await expect(page.locator('#sort')).toHaveValue('title');
    await column.click();
    await expect(page).toHaveURL(/[?&]dir=desc/);
    await column.click();
  } else await page.locator('#sort').selectOption('title');
  const names = async () => (await titles(page).allInnerTexts()).map((t) => t.trim());
  const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  // The buttons under the list come back once its first page is drawn.
  await expect(page.locator('#list-more')).toBeVisible();
  expect(await names()).toEqual(sorted(await names()));
  await page.locator('#titles-toggle [data-titles="en"]').click();
  await expect(page.locator('#list-more')).toBeVisible();
  expect(await names()).toEqual(sorted(await names()));
});

test('a link with a broken end still opens the page and its title', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const key = await page.locator('#anime-list .item').first().getAttribute('data-key');
  await page.goto(`/?anime=${encodeURIComponent(key!)}#%`);
  await expect(page.locator('dialog[open] .details__title')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a shared URL restores filters and sorting', async ({ page }) => {
  await page.goto('/?status=dropped&sort=title&dir=desc');
  await expect(page.locator('#status-tabs .tab[data-status="dropped"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sort')).toHaveValue('title');
  await expect(page.locator('#result-count')).toContainText(' of ');
  const shown = await titles(page).allInnerTexts();
  expect(shown.length).toBeGreaterThan(0);
  const sorted = [...shown].sort((a, b) => b.localeCompare(a, 'en', { sensitivity: 'base' }));
  expect(shown).toEqual(sorted);
});

test('the MAL link is in the details of a title, and only there', async ({ page }) => {
  await ready(page);
  await expect(page.locator('a.mal-link:not(dialog *)')).toHaveCount(0);
  await titles(page).first().click();
  const link = page.locator('#details a.mal-link');
  await expect(link).toHaveCount(1);
  expect(await link.getAttribute('href')).toMatch(/^https:\/\/myanimelist\.net\/anime(\/\d+|\.php\?q=)/);
  expect(await link.getAttribute('target')).toBe('_blank');
  expect(await link.getAttribute('rel')).toContain('noopener');
});

test('the shows I am watching: the same card for every one, tabs, and pages to turn', async ({ page }, info) => {
  await ready(page);
  const row = page.locator('#watch-row');
  const cards = row.locator('.watch-card:not(.watch-card--more)');
  // None stands out: one size for all, and a tick for each episode.
  const sizes = await cards.evaluateAll((els) => els.map((el) => `${Math.round(el.clientWidth)}x${Math.round(el.clientHeight)}`));
  expect(new Set(sizes).size).toBe(1);
  const wrong = await cards.evaluateAll((els) =>
    els
      .filter((el) => {
        const [seen, total] = el.querySelector('.watch-card__left strong')!.textContent!.split(' / ').map(Number);
        const ticks = el.querySelector<HTMLElement>('.ticks--each')?.style;
        return (
          // (After it, the day it airs, as long as it is not out.)
          el.querySelector('.watch-card__next span')!.textContent!.split(' · ')[0] !== `Next: episode ${seen! + 1}` ||
          (ticks && (Number(ticks.getPropertyValue('--n')) !== total || Number(ticks.getPropertyValue('--at')) !== seen))
        );
      })
      .map((el) => el.textContent),
  );
  expect(wrong).toEqual([]);

  const at = page.locator('#watch-page');
  await expect(at).toHaveText(/^1 \/ \d+$/);
  const [back, next] = [page.locator('#watch-nav [data-step="-1"]'), page.locator('#watch-nav [data-step="1"]')];
  if (info.project.name === 'mobile') {
    // A finger swipes the pages, and the next one peeks in from the edge without widening the page.
    await expect(next).toBeHidden();
    expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // The number says which page it is, up to the last one.
    await row.evaluate((el) => el.scrollTo({ left: el.clientWidth * 0.9, behavior: 'instant' }));
    await expect(at).toHaveText(/^2 \/ \d+$/);
    await row.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
    await expect(at).toHaveText(/^(\d+) \/ \1$/);
  } else {
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await next.click();
    await expect(at).toHaveText(/^2 \/ \d+$/);
    await expect(back).toHaveAttribute('aria-disabled', 'false');
    // A page is turned whole: the first card in sight starts where the row does.
    await expect
      .poll(() => row.evaluate((el) => Math.min(...[...el.children].map((c) => Math.abs(c.getBoundingClientRect().left - el.getBoundingClientRect().left)))))
      .toBeLessThan(10);
    await expect(async () => {
      await next.click();
      await expect(next).toHaveAttribute('aria-disabled', 'true', { timeout: 700 });
    }).toPass();
    const [on, of] = (await at.innerText()).split(' / ');
    expect(on).toBe(of);
  }

  const fresh = page.locator('#watch-tabs [data-watch="fresh"]');
  await fresh.click();
  await expect(fresh).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveCount(Number(await fresh.locator('.tab__count').innerText()));
  expect(await cards.locator('.watch-card__next > span:first-child').evaluateAll((els) => [...new Set(els.map((el) => el.textContent!.split(' · ')[0]))])).toEqual(['Next: episode 2']);
  expect(await row.evaluate((el) => el.scrollLeft)).toBe(0);

  // The soonest finished come first; another order starts from the first page again.
  const toGo = () => cards.locator('.watch-card__left').evaluateAll((els) => els.map((el) => Number(/(\d+) to go/.exec(el.textContent!)?.[1] ?? Infinity)));
  expect((await toGo())[0]).toBeLessThanOrEqual(12);
  await page.locator('#watch-order').selectOption('title');
  const names = await cards.locator('.watch-card__title').evaluateAll((els) => els.map((el) => (el.querySelector('.t-ro') ?? el).textContent!));
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  // The tabs hold every title marked Watching between them.
  const counts = await page.locator('#watch-tabs .tab:not([data-watch="nearly"]) .tab__count').allInnerTexts();
  expect(counts.reduce((n, c) => n + Number(c), 0)).toBe(Number(await page.locator('.watch-card__more-num').innerText()));

  const title = await cards.first().locator('.watch-card__title').innerText();
  await cards.first().locator('.watch-card__title').click();
  await expect(page.locator('#details-title')).toContainText(title.split('\n')[0]!);
});

test('scores by tier: a tile for every rated title, which leads to the title or to its tier', async ({ page }, info) => {
  await ready(page);
  const chart = page.locator('#tier-chart');
  await openCharts(page);
  const row = chart.locator('[data-tier="s"]');
  const count = Number(await row.locator('.bars__value').innerText());
  await expect(row.locator('.bars__bar i')).toHaveCount(count);
  if (info.project.name !== 'mobile') {
    // The first tile of a tier is its best title.
    await row.locator('.bars__bar i').first().hover();
    const tip = page.locator('.tile-tip');
    await expect(tip).toBeVisible();
    await expect(tip.locator('strong')).toHaveText(/^9[0-4]$/);
    const title = await tip.locator('span').innerText();
    await row.locator('.bars__bar i').first().click();
    await expect(page.locator('#details-title')).toHaveText(title, { useInnerText: true });
    await expect(tip).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#details')).toBeHidden();
    await row.locator('.bars__name').click();
  } else {
    // Anywhere on the row: a tile is too thin for a finger.
    await row.locator('.bars__bar').tap();
  }
  await expect(page.locator('#lens-text')).toContainText(`${count} titles`);
  await page.locator('#lens-list').click();
  await expect(page.locator('#result-count')).toContainText(String(count));
  expect(new URL(page.url()).searchParams.get('tier')).toBe('s');
});

test('what is picked in one chart is lit up in all of them, and leads to its titles in the list', async ({ page }) => {
  await ready(page);
  await openCharts(page);
  const row = (id: string, value: string) => page.locator(`#${id} label`, { has: page.locator(`input[value="${value}"]`) });
  const number = async (id: string, value: string) => Number(await row(id, value).locator('.bars__value, .years__value').innerText());
  const lit = (id: string) => page.locator(`#${id} i:not(.is-out)`).count();
  const all = await lit('year-chart');
  const drama = await number('genre-chart', 'Drama');
  const action = await number('genre-chart', 'Action');

  await row('genre-chart', 'Action').click();
  await expect(page.locator('#lens-text')).toContainText(`${action} titles`);
  // Every number counts the titles of the lens only, and as many tiles are lit.
  expect(await number('genre-chart', 'Action')).toBe(action);
  expect(await number('genre-chart', 'Drama')).toBeLessThan(drama);
  const years = await page.locator('#year-chart .years__value').allTextContents();
  expect(years.reduce((sum, n) => sum + Number(n), 0)).toBe(await lit('year-chart'));
  expect(await lit('year-chart')).toBeLessThan(all);

  // Another chart takes over; what is picked stays in sight while its line is under the top bar.
  await row('studio-chart', 'MAPPA').scrollIntoViewIfNeeded();
  const mappa = Number((await row('studio-chart', 'MAPPA').getAttribute('title'))!.match(/: (\d+) titles/)![1]);
  await row('studio-chart', 'MAPPA').click();
  await expect(page.locator('#charts input:checked')).toHaveCount(1);
  await expect(page.locator('#lens-text')).toContainText('MAPPA');
  await expect(page.locator('#lens')).toBeInViewport();
  // The same row again lets go of it.
  await row('studio-chart', 'MAPPA').click();
  await expect(page.locator('#lens-hint')).toBeVisible();
  await expect(page.locator('#charts i.is-out')).toHaveCount(0);
  expect(await number('genre-chart', 'Drama')).toBe(drama);

  await row('studio-chart', 'MAPPA').click();
  await page.locator('#lens-list').click();
  await expect(page.locator('#search')).toHaveValue('studio:"MAPPA"');
  expect(Number((await page.locator('#result-count').innerText()).split(' ')[0])).toBeGreaterThanOrEqual(mappa);
  await expect(page.locator('#search')).toBeInViewport();
});

test('the charts by keyboard: one stop each, arrows pick, and the line above lets go', async ({ page }) => {
  await ready(page);
  await openCharts(page);
  await page.locator('#year-chart input:not(:disabled)').first().focus();
  await page.keyboard.press('ArrowRight');
  const picked = page.locator('#year-chart input:checked');
  await expect(picked).toHaveCount(1);
  const year = await picked.inputValue();
  await expect(page.locator('#lens-text')).toContainText(year);
  await page.locator('#lens-clear').press('Enter');
  await expect(page.locator('#charts input:checked')).toHaveCount(0);
  // The keyboard goes on from where it was.
  await expect(page.locator(`#year-chart input[value="${year}"]`)).toBeFocused();

  // The studios I rate highest first: the order of the means.
  await page.locator('#studio-chart [data-order="mean"]').click();
  await expect(page.locator('#studio-chart [data-order="mean"]')).toHaveAttribute('aria-pressed', 'true');
  const means = (await page.locator('#studio-chart .score-chip').allTextContents()).map((t) => Number(t.replace(/\D/g, '')));
  expect(means.length).toBeGreaterThan(3);
  expect(means).toEqual([...means].sort((a, b) => b - a));
});

test('a finger drawn along the years runs through them', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a finger');
  await ready(page);
  await openCharts(page);
  await page.locator('#year-chart').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = (await page.locator('.years').boundingBox())!;
  const touch = await page.context().newCDPSession(page);
  const at = (part: number) => [{ x: box.x + box.width * part, y: box.y + box.height / 2 }];
  const seen = new Set<string>();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.6) });
  for (const part of [0.65, 0.7, 0.75, 0.8, 0.85, 0.9]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(part) });
    seen.add(await page.locator('#lens-text').innerText());
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  expect(seen.size).toBeGreaterThan(3);
  await expect(page.locator('#year-chart input:checked')).toHaveCount(1);
});

test('changing the view flies the covers that stay to their new places', async ({ page }) => {
  await ready(page);
  await page.locator('#anime-list .item').first().evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const flights = () =>
    page.evaluate(() => document.getAnimations().filter((a) => a.effect instanceof KeyframeEffect && a.effect.getKeyframes().some((k) => String(k.transform).includes('scale('))).length);
  for (const view of ['grid', 'tiers', 'list']) {
    const flown = await page.evaluate((v) => {
      document.querySelector<HTMLButtonElement>(`.view-toggle [data-view="${v}"]`)!.click();
      return document.getAnimations().filter((a) => a.effect instanceof KeyframeEffect && a.effect.getKeyframes().some((k) => String(k.transform).includes('scale('))).length;
    }, view);
    if (view === 'grid') expect(flown).toBeGreaterThan(0);
    await expect.poll(flights).toBe(0);
    // Nothing is left behind by the flight.
    expect(await page.locator('#list-wrap li[style*="z-index"]').count()).toBe(0);
  }
});

test('the Charts link jumps straight to the charts without loading more of the list', async ({ page }) => {
  await ready(page);
  const before = await titles(page).count();
  await page.locator('.nav a[href="#charts"]').click();
  await expect(page.locator('#charts-title')).toBeInViewport();
  // Give a wrongly triggered load time to happen, then make sure it did not.
  await page.waitForTimeout(800);
  await expect(page.locator('#charts-title')).toBeInViewport();
  expect(await titles(page).count()).toBe(before);
});

test('the picked status and tier are in sight, however far along their rows', async ({ page, isMobile }) => {
  await page.goto('/?status=dropped');
  await expect(page.locator('#anime-list .item').first()).toBeVisible();
  // The hint for the "/" key is for those who have one.
  await expect(page.locator('.kbd')).toBeVisible({ visible: !isMobile });
  const seen = (row: string, picked: string) =>
    page.locator(row).evaluate((el, sel) => {
      const [box, r] = [el.getBoundingClientRect(), el.querySelector(sel)!.getBoundingClientRect()];
      return r.left >= box.left - 1 && r.right <= box.right + 1;
    }, picked);
  await expect.poll(() => seen('#status-tabs', '[aria-pressed="true"]')).toBe(true);
  await page.locator('#clear-filters').click();
  await expect.poll(() => page.locator('#status-tabs').evaluate((el) => el.scrollLeft)).toBe(0);
  // The last tier with a title in it.
  const last = page.locator('#filter-tier label:has(input:enabled)').last();
  await last.evaluate((el: HTMLElement) => el.click());
  await expect.poll(() => seen('#filter-tier', 'label:has(input:checked)')).toBe(true);
});

test('a search that the other filters keep empty leads to what it finds on the whole list', async ({ page }) => {
  const { items } = (await (await page.request.get('/data.json')).json()) as { items: { title: string; status: string }[] };
  const one = items.find((i) => i.status === 'Completed' && /^[\w ]{12,}$/.test(i.title))!;
  await page.goto(`/?status=plan-to-watch&type=Movie&q=${encodeURIComponent(one.title)}`);
  await expect(page.locator('#empty')).toContainText(/^\s*Not with these filters, but \d+ titles? on the whole list match(es)? “/);
  const button = page.locator('#empty-clear');
  await expect(button).toHaveText(/^Show (it|all \d+)$/);
  await button.click();
  // The words stay, the filters go.
  await expect(page.locator('#search')).toHaveValue(one.title);
  await expect(page.locator('#empty')).toBeHidden();
  expect(new URL(page.url()).search).toBe(`?q=${one.title.replace(/ /g, '+')}`);
  await expect(titles(page).filter({ hasText: one.title }).first()).toBeVisible();
  // Words that are nowhere: nothing to lead to.
  await page.locator('#search').fill('zzzz-nothing');
  await expect(page.locator('#result-count')).toHaveText('No match for “zzzz-nothing”');
  await expect(button).toHaveText('Clear filters');
});

test('rows drawn a few at a time all arrive, once each, also after quick changes', async ({ page }) => {
  await ready(page);
  const keys = () => page.locator('#anime-list > .item').evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.key));
  const first = await keys();
  await page.evaluate(() => {
    for (const view of ['grid', 'tiers', 'list', 'tiers', 'grid', 'list']) document.querySelector<HTMLElement>(`.view-toggle [data-view=${view}]`)!.click();
  });
  await expect.poll(keys).toEqual(first);
  await expect(page.locator('#tier-list > *')).toHaveCount(0);
  await expect(page.locator('#list-more')).toBeVisible();
  // The tier list as well: every title, the rows in their order.
  await page.locator('.view-toggle [data-view=tiers]').click();
  const total = Number((await page.locator('#list-total').innerText()).replace(/\D/g, ''));
  await expect(page.locator('#tier-list .tl-item')).toHaveCount(total);
  expect(await page.locator('#tier-list .tl__row').evaluateAll((all) => all.map((el) => (el as HTMLElement).style.getPropertyValue('--i')))).toEqual(
    Array.from({ length: await page.locator('#tier-list .tl__row').count() }, (_, i) => String(i)),
  );
  await expect(page.locator('#list-more')).toBeHidden();
  // A jump to a section below the list, while its rows are still coming.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.view-toggle [data-view=list]')!.click();
    document.querySelector<HTMLElement>('.nav a[href="#charts"]')!.click();
  });
  await expect.poll(() => page.locator('#charts-title').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(260);
  await expect(page.locator('#charts-title')).toBeInViewport();
});

test('more rows are rendered on demand', async ({ page }) => {
  await ready(page);
  const before = await titles(page).count();
  await page.locator('#show-more').scrollIntoViewIfNeeded();
  await expect.poll(() => titles(page).count()).toBeGreaterThan(before);
});

test('the keyboard stays on "Show more" while more rows come', async ({ page }) => {
  await ready(page);
  const button = page.locator('#show-more');
  const before = await titles(page).count();
  await button.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
  await page.keyboard.press('Enter');
  await expect.poll(() => titles(page).count()).toBeGreaterThanOrEqual(before + 60);
  await expect(button).toBeFocused();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`has no accessibility violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await ready(page);
    const results = await new AxeBuilder({ page })
      .options({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], rules: { 'target-size': { enabled: true } } })
      .analyze();
    const summary = results.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.html.slice(0, 160)}`);
    expect(summary).toEqual([]);
  });
}

test('a perfect 100 has its own finish and label, with no glyphs', async ({ page }) => {
  await ready(page);
  const perfect = page.locator('#anime-list .item--perfect').first();
  await expect(perfect).toBeVisible();
  await expect(perfect.locator('.tier')).toHaveClass(/tier--perfect/);
  await expect(perfect.locator('.tier__name')).toHaveText('S+');
  await expect(perfect.locator('.tier svg')).toHaveCount(0);
  await expect(perfect.locator('.tier__label')).toHaveText('Perfect');
  await expect(perfect.locator('.tier__num')).toHaveText('100');
});

test('the tier view groups every shown title under its tier, and back to the list', async ({ page }) => {
  await ready(page);
  await page.locator('.view-toggle [data-view="tiers"]').click();
  await expect(page).toHaveURL(/[?&]view=tiers/);
  await expect(page.locator('#tier-list')).toBeVisible();
  await expect(page.locator('#anime-list')).toBeHidden();
  const rows = page.locator('#tier-list .tl__row');
  expect(await rows.count()).toBeGreaterThan(0);
  // Every title that passes the filters is in exactly one row, with nothing paged away.
  const total = Number((await page.locator('#result-count').innerText()).match(/\d+/)?.[0]);
  await expect(page.locator('#tier-list .tl-item')).toHaveCount(total);
  await expect(page.locator('#show-more')).toBeHidden();

  await page.locator('.view-toggle [data-view="list"]').click();
  await expect(page.locator('#tier-list')).toBeHidden();
  await expect(page.locator('#anime-list')).toBeVisible();
});

test('clicking anywhere on a row opens its details, and Escape or the close button shuts them', async ({ page }) => {
  await ready(page);
  const row = page.locator('#anime-list .item').first();
  const title = (await row.locator('.item__title').innerText()).trim();
  // Click an empty part of the row, well away from the title.
  const box = await row.boundingBox();
  if (!box) throw new Error('row has no box');
  await row.click({ position: { x: box.width * 0.6, y: box.height - 6 } });
  const dialog = page.locator('#details');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#details-title')).toHaveText(title);
  await expect(dialog.locator('[data-close]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // A title in the Top 10 opens it too; the close button shuts it.
  await page.locator('#top-list .top-item__title').first().click();
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-close]').click();
  await expect(dialog).toBeHidden();
});

test('best by genre, hot takes and the community column are filled in', async ({ page, isMobile }) => {
  await ready(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Best by genre' })).toBeVisible();
  const genres = page.locator('#genre-best .gbest');
  expect(await genres.count()).toBeGreaterThan(0);
  for (const card of (await genres.all()).slice(0, 3)) expect(await card.locator('li').count()).toBeLessThanOrEqual(3);
  await expect(genres.first().locator('.gbest__mean')).toContainText(/Mean score \d+\.\d/);

  // Community scores come from data/community.json; without it the page leaves all of this out.
  const takes = page.locator('#takes');
  if ((await takes.count()) === 0) return;
  await expect(page.getByRole('heading', { level: 2, name: 'Hot takes' })).toBeVisible();
  await expect(page.locator('#list-wrap')).not.toHaveAttribute('data-no-community', /.*/);
  // Narrow lists leave the column out; the details panel still has the score.
  if (!isMobile) await expect(page.locator('#anime-list .item__community').first()).toBeVisible();
  await expect(page.locator('#sort option[value="community"]')).toHaveCount(1);
});

test('a hot take shows both scores in their places on the scale, and a click on it opens the title', async ({ page }) => {
  await ready(page);
  const box = page.locator('#hot-takes');
  test.skip((await box.locator('.take').count()) === 0, 'no community scores in the data');
  await box.locator('.takes__cols').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(box).toHaveClass(/is-in/);
  // Wait for my score to arrive at its place.
  await expect.poll(() => box.locator('.take__me').first().evaluate((el) => el.getAnimations().length)).toBe(0);
  for (const take of await box.locator('.take').all()) {
    const at = await take.evaluate((el) => {
      const track = el.querySelector('.take__track')!.getBoundingClientRect();
      const place = (cls: string) => ((el.querySelector(cls)!.getBoundingClientRect().left - track.left) / track.width) * 100;
      const bar = el.querySelector('.take__bar')!.getBoundingClientRect();
      const scale = el.querySelector('.take__scale')!.getBoundingClientRect();
      const labels = [...el.querySelectorAll('.take__score')].map((l) => l.getBoundingClientRect());
      return {
        me: place('.take__me'), them: place('.take__them'), bar: (bar.width / track.width) * 100,
        scores: [...el.querySelectorAll('.take__score')].map((l) => Number(l.textContent!.match(/\d+$/)![0])),
        inside: labels.every((l) => l.left >= scale.left && l.right <= scale.right),
      };
    });
    const [them, me] = at.scores as [number, number];
    expect(at.them).toBeCloseTo(them, 0);
    expect(at.me).toBeCloseTo(me, 0);
    expect(at.bar).toBeCloseTo(Math.abs(me - them), 0);
    expect(at.inside).toBe(true);
  }
  const first = box.locator('.take').first();
  await first.locator('.take__scale').click({ force: true });
  await expect(page.locator('#details')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('anime')).toBe(await first.locator('[data-open]').getAttribute('data-open'));
});

test('"All" in the hot takes sorts the list by how far my score is from the community', async ({ page }) => {
  await ready(page);
  const links = page.locator('.takes__all');
  test.skip((await links.count()) < 2, 'no community scores in the data');
  const gaps = async () => (await page.locator('#anime-list .item .gap').allTextContents()).slice(0, 12).map((t) => Number(t.replace('−', '-').replace('±', '')));
  await links.last().click();
  await expect(page).toHaveURL(/[?&]sort=gap&dir=asc/);
  await expect(page.locator('#sort')).toHaveValue('gap');
  await expect(page.locator('#list')).toBeInViewport();
  const low = await gaps();
  expect(low[0]).toBeLessThan(0);
  expect(low).toEqual([...low].sort((a, b) => a - b));
  // The gap it is sorted by is on every row, on a phone as well.
  await expect(page.locator('#anime-list .item .gap').first()).toBeVisible();
  await links.first().click();
  await expect(page).toHaveURL(/[?&]sort=gap(?!&dir)/);
  const high = await gaps();
  expect(high[0]).toBeGreaterThan(0);
  expect(high).toEqual([...high].sort((a, b) => b - a));
});

test('a bar in the chart of the hot takes tells its titles, and leads to them in the list', async ({ page, isMobile }) => {
  await ready(page);
  const tilt = page.locator('.tilt');
  test.skip((await tilt.count()) === 0, 'no community scores in the data');
  await tilt.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const bars = tilt.locator('.tilt__step:has(input:enabled)');
  const [first, second] = [bars.nth(0), bars.nth(1)];
  const says = (bar: typeof first) => bar.locator('.tilt__says').innerText();
  const pick = tilt.locator('.tilt__pick');
  const height = (await tilt.boundingBox())!.height;
  await expect(tilt.locator('.tilt__all')).toBeVisible();
  await expect(pick).toBeEmpty();

  if (isMobile) {
    // A tap picks, another one lets go; only the link leads away.
    await first.tap();
    await expect(pick).toContainText(await says(first));
    await expect(tilt.locator('.tilt__all')).toBeHidden();
    await second.tap();
    await expect(pick).toContainText(await says(second));
    await second.tap();
    await expect(pick).toBeEmpty();
    await expect(tilt.locator('.tilt__all')).toBeVisible();
    // A finger drawn along the bars picks each one it comes to.
    const [from, to] = [(await second.boundingBox())!, (await first.boundingBox())!];
    const at = (box: typeof from) => [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at({ ...from, x: (from.x + to.x) / 2 }) });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(to) });
    // The finger comes to rest: after a fling the browser itself swallows the next tap, on any page.
    await page.waitForTimeout(150);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(pick).toContainText(await says(first));
    expect(new URL(page.url()).search).toBe('');
  } else {
    await second.hover();
    await expect(pick).toContainText(await says(second));
    await first.hover();
    await expect(pick).toContainText(await says(first));
    await expect(tilt.locator('.is-picked')).toHaveCount(1);
    await page.locator('#takes-title').hover();
    await expect(pick).toBeEmpty();
    await expect(tilt.locator('.tilt__all')).toBeVisible();
    // The keyboard picks with the arrows and stays in the chart.
    await first.locator('input').focus();
    await page.keyboard.press('ArrowRight');
    await expect(pick).toContainText(await says(second));
    await page.keyboard.press('ArrowLeft');
    await expect(pick).toContainText(await says(first));
    expect(new URL(page.url()).search).toBe('');
  }
  expect((await tilt.boundingBox())!.height).toBe(height);

  const [count, at] = [parseInt(await says(first)), await first.locator('input').inputValue()];
  await (isMobile ? pick.locator('a').tap() : first.click());
  await expect(page).toHaveURL(new RegExp(`[?&]q=gap%3A${at}&sort=gap`));
  await expect(page.locator('#list')).toBeInViewport();
  await expect(page.locator('#result-count')).toContainText(new RegExp(`^${count} of `));
  await page.locator('#clear-filters').click();
  await expect(page.locator('#result-count')).toContainText('Showing all');
});

for (const [id, box] of [['characters', 'chars'], ['episodes', 'eps']] as const) {
  test(`the ${id} section shows whole rows and expands to everything`, async ({ page }) => {
    // Notes of our own, so the test has a ranking and enough picks in any data.
    const { items } = (await (await page.request.get('/data.json')).json()) as { items: { key: string; malId: number | null }[] };
    const img = 'https://s4.anilist.co/file/anilistcdn/character/medium/none.png';
    const annotations = Object.fromEntries(
      items
        .filter((i) => i.malId)
        .slice(0, 68)
        .map((i, n) => [
          i.key,
          {
            // The last eight are second titles of characters ranked 5 to 12 ("+1").
            favoriteCharacter: `Hero ${n < 60 ? n : n - 56}`,
            favoriteCharacterImage: img,
            favoriteCharacterScore: n < 20 ? 100 - n : n < 60 ? null : 156 - n,
            bestEpisode: n < 60 ? 1 + n : null,
            bestEpisodeScore: n < 20 ? 100 - n : null,
          },
        ]),
    );
    await page.route('**/api/annotations', (r) => r.fulfill({ json: { annotations } }));
    await ready(page);
    await expect(page.locator(`#${id}-note`)).toHaveText(`60 ${id}, 20 ranked`);
    const entries = page.locator(`#${box} :is(.char, .cc, .ep, .rk-row)`);
    // Five characters on cards, four episodes on the film strip.
    await expect(page.locator(`#${box} :is(.cc, .ep) .tier__num`)).toHaveText(['100', '99', '98', '97', ...(id === 'characters' ? ['96'] : [])]);
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (id === 'characters') {
      // "+1" opens the list of titles, each with its own panel; a click elsewhere or Escape closes the list.
      const also = page.locator('#chars .rk-row .also').first();
      await expect(also.locator('.also__list button')).toHaveCount(2);
      const other = also.locator('.also__list button').last();
      await expect(other).toBeHidden();
      await also.locator('summary').click();
      await expect(other).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(other).toBeHidden();
      await also.locator('summary').click();
      await page.locator('#characters-note').click();
      await expect(other).toBeHidden();
      await also.locator('summary').click();
      await expect(page.locator('#details')).toBeHidden();
      await other.click();
      await expect(page.locator('#details-title')).toHaveText(await other.innerText(), { useInnerText: true });
      await page.keyboard.press('Escape');
      await expect(page.locator('#details')).toBeHidden();
    }
    const toggle = page.locator(`#${box}-toggle`);
    const rows = page.locator(`#${box} .rk-rows`).first();
    // Every list ends in a full row.
    const cols = await rows.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect((await rows.locator('.rk-row:not([data-cut])').count()) % cols).toBe(0);
    const few = await entries.count();
    expect(few).toBeLessThan(60);
    // The ones that are there stay as they are; the rest joins them, also when the button is pressed again meanwhile.
    await entries.evaluateAll((all) => all.forEach((e) => e.setAttribute('data-seen', '')));
    await toggle.evaluate((b) => [1, 2, 3].forEach(() => (b as HTMLElement).click()));
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(entries).toHaveCount(60);
    await expect(page.locator(`#${box} [data-seen]`)).toHaveCount(few);
    await expect(page.locator(`#${box} [data-cut]`)).toHaveCount(0);
    const keys = await entries.locator('.open-btn').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.open));
    expect(new Set(keys).size).toBe(60);
    await expect(entries.last()).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveText('Show all 60');
    await expect(entries).toHaveCount(few);
    expect((await rows.locator('.rk-row:not([data-cut])').count()) % cols).toBe(0);
  });
}

test('the film strip runs in, and its frames and the tiles of the season chart open their title', async ({ page, isMobile }) => {
  const { items } = (await (await page.request.get('/data.json')).json()) as { items: { key: string; malId: number | null; total: number | null }[] };
  // Ten titles with a known length: five finales, five first episodes; two of them scored.
  const picked = items.filter((i) => i.malId && (i.total ?? 0) > 5).slice(0, 10);
  const annotations = Object.fromEntries(
    picked.map((i, n) => [i.key, { bestEpisode: n < 5 ? i.total : 1, bestEpisodeTitle: `Name ${n}`, bestEpisodeScore: n < 2 ? 100 - n : null }]),
  );
  await page.route('**/api/annotations', (r) => r.fulfill({ json: { annotations } }));
  await ready(page);
  const film = page.locator('#eps .ep__film').first();
  const moved = () => film.evaluate((el) => getComputedStyle(el).translate);
  expect(await moved()).toBe('-200%');
  await page.locator('#episodes').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await expect.poll(moved).toBe('none');
  await expect(page.locator('#eps .places__sum')).toHaveText('5 of 10 are the finale');
  await expect(page.locator('#eps .places__label')).toHaveText(['First 5', 'Early 0', 'Middle 0', 'Late 0', 'Finale 5']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  // The whole frame opens the title, not only the name under it.
  const title = async () => page.locator('#details-title').innerText();
  await page.locator('#eps .ep').first().click({ position: { x: 90, y: 70 } });
  await expect(page.locator('#details')).toBeVisible();
  const first = await title();
  await expect(page.locator('#details .details__picks')).toContainText('Name 0');
  await page.keyboard.press('Escape');
  await expect(page.locator('#details')).toBeHidden();
  if (isMobile) return;
  // The last tile of the pile of finales.
  await page.locator('#eps .places__tile').last().click();
  await expect(page.locator('#details .details__picks')).toContainText(/Name [1-4]/);
  expect(await title()).not.toBe(first);
});

test('a column of the season chart tells its episodes, and leads to their titles in the list', async ({ page, isMobile }) => {
  const { items } = (await (await page.request.get('/data.json')).json()) as { items: { key: string; malId: number | null; total: number | null }[] };
  // Ten titles with a known length: six finales, four first episodes.
  const picked = items.filter((i) => i.malId && (i.total ?? 0) > 5).slice(0, 10);
  const annotations = Object.fromEntries(picked.map((i, n) => [i.key, { bestEpisode: n < 6 ? i.total : 1 }]));
  await page.route('**/api/annotations', (r) => r.fulfill({ json: { annotations } }));
  await ready(page);
  const card = page.locator('#eps .places');
  await card.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const column = (place: string) => card.locator(`.places__col:has([value=${place}])`);
  const [sum, pick] = [card.locator('.places__sum > strong'), card.locator('.places__pick')];
  const box = await card.boundingBox();
  await expect(sum).toBeVisible();
  await expect(column('early').locator('input')).toBeDisabled();

  if (isMobile) {
    // A tile is too small for a finger: it picks the column, and opens nothing.
    await column('first').locator('.places__tile').first().tap();
    await expect(pick).toContainText('4 of 10 are the first episode Show in the list');
    await expect(sum).toBeHidden();
    await expect(page.locator('#details')).toBeHidden();
    await column('early').tap({ force: true }); // empty, so it changes nothing
    await expect(pick).toContainText('4 of 10');
    await column('first').tap();
    await expect(pick).toBeEmpty();
    await expect(sum).toBeVisible();
    await column('first').tap();
  } else {
    await column('finale').locator('.places__label').hover();
    await expect(pick).toContainText('6 of 10 are the finale Show in the list');
    await column('first').locator('.places__label').hover();
    await expect(sum).toBeHidden();
    await page.locator('#episodes-title').hover();
    await expect(pick).toBeEmpty();
    // The arrows skip the empty columns.
    await column('first').locator('input').focus();
    await page.keyboard.press('ArrowRight');
    await expect(pick).toContainText('6 of 10 are the finale');
    await page.keyboard.press('ArrowRight');
  }
  await expect(pick).toContainText('4 of 10 are the first episode');
  expect(await card.boundingBox()).toEqual(box); // nothing moved
  expect(new URL(page.url()).search).toBe('');

  await (isMobile ? pick.locator('a').tap() : column('first').locator('.places__label').click());
  await expect(page).toHaveURL(/[?&]q=best%3Afirst/);
  await expect(page.locator('#list')).toBeInViewport();
  await expect(page.locator('#result-count')).toContainText(/^4 of /);
  // Seasons of one series are not folded into one row here.
  await expect(page.locator('#anime-list .item')).toHaveCount(4);
});

test('the best characters turn over when they come into view, and the others go in three orders', async ({ page, isMobile }) => {
  const { items } = (await (await page.request.get('/data.json')).json()) as { items: { key: string; malId: number | null }[] };
  const img = 'https://s4.anilist.co/file/anilistcdn/character/medium/none.png';
  // One scored character, and 30 without a score of which the last by name was picked for three titles.
  const annotations = Object.fromEntries(
    items
      .filter((i) => i.malId)
      .slice(0, 33)
      .map((i, n) => [
        i.key,
        { favoriteCharacter: n === 0 ? 'Best' : n > 29 ? 'Zoe' : `Hero ${String(n).padStart(2, '0')}`, favoriteCharacterImage: img, favoriteCharacterScore: n === 0 ? 99 : null },
      ]),
  );
  await page.route('**/api/annotations', (r) => r.fulfill({ json: { annotations } }));
  await ready(page);
  const card = page.locator('#chars .cc__card').first();
  const turned = () => card.evaluate((el) => getComputedStyle(el).rotate);
  expect(await turned()).toBe('y 180deg');
  await page.locator('#characters').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await expect(page.locator('#chars')).toHaveClass(/is-dealt/);
  expect(await turned()).toBe('none');

  const names = page.locator('#chars .char__name');
  await expect(names.first()).not.toHaveText('Zoe');
  const tab = (name: string) => page.getByRole('group', { name: 'Order of the characters without a score' }).getByRole('button', { name });
  await tab('Most titles').click();
  await expect(names.first()).toHaveText('Zoe');
  await expect(tab('Most titles')).toHaveAttribute('aria-pressed', 'true');
  await expect(tab('Best titles')).toHaveAttribute('aria-pressed', 'false');
  // "+2" lies on the portrait and opens the titles, not the panel.
  const also = page.locator('#chars .char .also').first();
  await also.locator('summary').click();
  await expect(also.locator('.also__list button')).toHaveCount(3);
  await expect(also.locator('.also__list button').first()).toBeVisible();
  await expect(page.locator('#details')).toBeHidden();
  await page.keyboard.press('Escape');
  await tab('A–Z').click();
  await expect(names.first()).toHaveText('Hero 01');
  // The order stays when the rest is shown.
  await page.locator('#chars-toggle').click();
  await expect(names).toHaveCount(30);
  await expect(names.last()).toHaveText('Zoe');
  await expect(tab('A–Z')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  if (isMobile) return;
  // An S+ character tilts under the mouse like the covers of the Top 10.
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await expect(async () => {
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.3);
    await expect(card.locator('.foil')).toHaveCount(1, { timeout: 200 });
  }).toPass({ timeout: 5000 });
  await page.mouse.move(2, 2);
  await expect(card.locator('.foil')).toHaveCount(0);
});

test('a genre card shows the whole list filtered to that genre', async ({ page }) => {
  await ready(page);
  const card = page.locator('#genre-best .gbest').first();
  const link = card.locator('.gbest__open');
  const genre = (await link.getAttribute('data-genre-link'))!;
  const count = Number((await card.locator('.gbest__count').innerText()).match(/\d+/)?.[0]);
  // Click the card itself, at the far end of its header, not its name or one of the titles in it.
  const box = (await card.boundingBox())!;
  await card.click({ position: { x: box.width - 10, y: 10 } });
  await expect(page.locator('#filter-genre')).toHaveValue(genre);
  await expect(page).toHaveURL(new RegExp(`[?&]genre=${encodeURIComponent(genre).replace(/%20/g, '\\+')}`));
  await expect(page.locator('#result-count')).toHaveText(new RegExp(`^${count} of \\d+ titles$`));
  await expect(page.locator('#list')).toBeInViewport();
  await expect(page.locator('#details')).toBeHidden();

  // A title inside a card still opens its details instead.
  await page.locator('#genre-best .gbest-item__title').first().click();
  await expect(page.locator('#details')).toBeVisible();
});

test('the covers of a genre are spread when it comes into view, and open their titles', async ({ page }) => {
  await ready(page);
  const box = page.locator('#genre-best');
  await expect(box).not.toHaveClass(/is-in/);
  await page.locator('#genres').scrollIntoViewIfNeeded();
  await box.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(box).toHaveClass(/is-in/);
  await expect(box).not.toHaveClass(/is-dealing/);
  const card = box.locator('.gbest').first();
  const covers = card.locator('.gbest-item__cover');
  test.skip((await covers.count()) < 3, 'the first genre has fewer than three rated titles');
  const [front, left, right] = await covers.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  expect(left!.left).toBeLessThan(front!.left);
  expect(right!.right).toBeGreaterThan(front!.right);
  // All three stay inside the card and above its name.
  const edge = (await card.boundingBox())!;
  expect(left!.left).toBeGreaterThanOrEqual(edge.x);
  expect(right!.right).toBeLessThanOrEqual(edge.x + edge.width);
  expect(front!.bottom).toBeLessThan((await card.locator('.gbest__name').boundingBox())!.y);
  // The part of the second cover that shows beside the front one opens the second title.
  const second = await card.locator('[data-open]').nth(1).getAttribute('data-open');
  await page.mouse.click((left!.left + front!.left) / 2 + 4, front!.top + front!.height / 2);
  await expect(page.locator('#details')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('anime')).toBe(second);
});

test('best by genre can show the genres I rate highest', async ({ page }) => {
  await ready(page);
  const tabs = page.locator('#genre-tabs');
  test.skip(await tabs.isHidden(), 'no genre has ten rated titles');
  const means = async () => (await page.locator('#genre-best .gbest__mean strong').allInnerTexts()).map(Number);
  const names = async () => (await page.locator('#genre-best .gbest__open').evaluateAll((all) => all.map((a) => (a as HTMLElement).dataset.genreLink))).join();
  const before = await names();
  await tabs.getByRole('button', { name: 'Rated highest' }).click();
  await expect(tabs.getByRole('button', { name: 'Rated highest' })).toHaveAttribute('aria-pressed', 'true');
  const sorted = await means();
  expect(sorted.length).toBeGreaterThan(0);
  expect(sorted).toEqual([...sorted].sort((a, b) => b - a));
  await tabs.getByRole('button', { name: 'Most watched' }).click();
  expect(await names()).toBe(before);
  // The mean score is part of the card too: it leads to the list like the rest of it.
  const card = page.locator('#genre-best .gbest').first();
  await card.locator('.gbest__mean').click();
  await expect(page.locator('#filter-genre')).toHaveValue((await card.locator('.gbest__open').getAttribute('data-genre-link'))!);
});

test('the Charts link lands on the charts even while the page is still scrolling', async ({ page }) => {
  await ready(page);
  const rows = await titles(page).count();
  // Start a long smooth scroll (like the tail of a mouse-wheel flick) and click mid-way.
  await page.evaluate(() => window.scrollBy({ top: 1500, behavior: 'smooth' }));
  await page.waitForTimeout(60);
  await page.locator('.nav a[href="#charts"]').click();
  await page.waitForTimeout(2500);
  const top = await page.locator('#charts-title').evaluate((el) => el.getBoundingClientRect().top);
  // Its title just under the header: at the scroll padding (taller on phones, where the links take a second row).
  const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
  expect(Math.abs(top - pad)).toBeLessThan(10);
  expect(await titles(page).count()).toBe(rows);
});

test('the back-to-top button shows once the header is gone and the page is scrolled up', async ({ page }) => {
  await ready(page);
  const button = page.locator('#to-top');
  await expect(button).toBeHidden();
  await page.evaluate(() => document.getElementById('list')!.scrollIntoView());
  // Scrolling down it would only cover what is at the right edge: it waits until the page goes up.
  await page.waitForTimeout(400);
  await expect(button).toBeHidden();
  await page.evaluate(() => window.scrollBy(0, -200));
  await expect(button).toBeVisible();
  await button.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(button).toBeHidden();
});

test('the menu marks the section on the screen, and keeps the mark in sight on a phone', async ({ page }) => {
  await ready(page);
  const marked = page.locator('.nav [aria-current]');
  await expect(marked).toHaveCount(0);
  // (Without notes there are no characters and no episodes.)
  for (const id of ['top', 'takes', 'charts', 'watching']) {
    await page.locator(`#${id}`).evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(marked).toHaveCount(1);
    await expect(marked).toHaveAttribute('href', `#${id}`);
    await expect(marked).toBeInViewport({ ratio: 1 });
  }
  // Back at the very top nothing is marked; the name of the site leads there without loading it again.
  await page.evaluate(() => Object.assign(window, { samePage: true }));
  await page.locator('.brand').click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(marked).toHaveCount(0);
  expect(await page.evaluate(() => 'samePage' in window)).toBe(true);
});

test('every number in the header leads to what it counts', async ({ page }) => {
  await ready(page);
  const stat = (label: string) => page.locator('.stat', { hasText: label });
  const number = async (label: string) => (await stat(label).locator('.stat__link').innerText()).split(/[\n,] /)[0]!.trim();
  await page.waitForTimeout(1000); // the numbers count up
  const completed = await number('Completed');
  await stat('Completed').click();
  await expect(page.locator('#list')).toBeInViewport();
  await expect(page.locator('#result-count')).toContainText(new RegExp(`^${completed} of `));
  expect(new URL(page.url()).searchParams.get('status')).toBe('completed');

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await stat('Anime').click();
  await expect(page.locator('#result-count')).toContainText('Showing all');
  for (const [label, id] of [['Hours watched', 'time'], ['Mean score', 'tier-scale'], ['Episodes', 'watching']] as const) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await stat(label).click();
    await expect(page.locator(`#${id}`)).toBeInViewport();
  }
});

test('the magnifier in the top bar leads to the search from anywhere', async ({ page }) => {
  await ready(page);
  await page.locator('#top').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await page.locator('#top-search').click();
  await expect(page.locator('#search')).toBeFocused();
  await expect(page.locator('#search')).toBeInViewport();
  await page.keyboard.type('gosick');
  await expect(page.locator('#anime-list .item').first()).toContainText('Gosick');
});

test('the header numbers count up and end on the exact values', async ({ page }) => {
  await page.goto('/');
  const anime = page.locator('#stats .stat__value').first();
  // Mid-count the number is below the total; at the end it is exactly the total from the list line.
  await expect(page.locator('#list-total')).toContainText(/titles/);
  const total = (await page.locator('#list-total').innerText()).replace(/\D/g, '');
  await expect.poll(async () => (await anime.innerText()).trim().split('\n')[0]).toBe(Number(total).toLocaleString('en-US'));
});

test('the podium rises once it comes into view', async ({ page, isMobile }) => {
  test.skip(isMobile, 'on a phone the three stand still');
  await ready(page);
  const first = page.locator('#top-list .top-item--p1');
  // Before it is on screen the podium waits under the floor (checked without the class, so timing cannot race).
  expect(await page.evaluate(() => document.documentElement.classList.contains('motion'))).toBe(true);
  await page.locator('#top').scrollIntoViewIfNeeded();
  await expect(page.locator('#top-list')).toHaveClass(/is-in/);
  await expect.poll(() => first.evaluate((el) => getComputedStyle(el).translate)).toMatch(/^(none|0px)( 0(px|%))?$/);
  // The floor cuts it off only while it rises.
  await expect(page.locator('#top-list')).toHaveClass(/is-up/);
  expect(await page.locator('.top__podium').evaluate((el) => getComputedStyle(el).clipPath)).toBe('none');
});

test('the podium keeps its order and holds its text, however long; places 4 to 10 fill one row', async ({ page, isMobile }) => {
  await goodScores(page);
  await ready(page);
  await page.locator('#top-list').scrollIntoViewIfNeeded();
  await expect(page.locator('.top-item--podium .fav')).toHaveCount(6);
  await page.locator('.top-item--podium .top-item__title').evaluateAll((els) => {
    // Third place says the most and first place the least.
    els.forEach((el, i) => (el.textContent = 'A very long title that never seems to end '.repeat(i * 2 + 1)));
  });
  await page.waitForTimeout(1500); // the rise
  const steps = await page.locator('.top-item__step').evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect();
      const inside = [...el.querySelectorAll('.top-item__title, .tier, .fav')].map((c) => c.getBoundingClientRect());
      return {
        top: box.top,
        bottom: box.bottom,
        holds: inside.every((c) => c.bottom < box.bottom && c.left >= box.left && c.right <= box.right + 1),
      };
    }),
  );
  const [first, second, third] = steps as [(typeof steps)[0], (typeof steps)[0], (typeof steps)[0]];
  expect(steps.every((s) => s.holds)).toBe(true);
  expect(second.top).toBeLessThan(third.top - 8);
  expect(Math.abs(second.bottom - third.bottom)).toBeLessThan(1);
  if (!isMobile) {
    expect(first.top).toBeLessThan(second.top - 8);
    expect(Math.abs(first.bottom - second.bottom)).toBeLessThan(1);
  }
  const rest = page.locator('.top__rest');
  const tops = await rest.locator('.top-item').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(tops).toHaveLength(7);
  expect(new Set(tops).size).toBe(1);
  // A phone swipes the row, a computer shows all of it.
  expect(await rest.evaluate((el) => el.scrollWidth > el.clientWidth + 4)).toBe(isMobile);
});

test('the status highlight slides to the pressed tab', async ({ page }) => {
  await ready(page);
  const glider = page.locator('#status-tabs .tabs__glider');
  const pressed = async () => {
    const g = (await glider.boundingBox())!;
    const t = (await page.locator('#status-tabs .tab[aria-pressed="true"]').boundingBox())!;
    return Math.abs(g.x - t.x) < 1.5 && Math.abs(g.width - t.width) < 1.5;
  };
  await expect.poll(pressed).toBe(true);
  await page.locator('.tab[data-status="dropped"]').click();
  await expect.poll(pressed).toBe(true);
});

test('the cover flies into the details panel and back, leaving nothing behind', async ({ page }) => {
  await ready(page);
  const row = page.locator('#anime-list .item').first();
  const box = (await row.boundingBox())!;
  await row.click({ position: { x: box.width * 0.6, y: box.height - 6 } });
  const dialog = page.locator('#details');
  await expect(dialog).toBeVisible();
  // While it flies, a copy of the cover is on top of everything.
  await expect(page.locator('.cover-flyer')).toHaveCount(1);
  await expect(page.locator('.cover-flyer')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // The copy is gone once it has landed, and the row shows its own cover again.
  await expect(page.locator('.cover-flyer')).toHaveCount(0);
  await expect(row.locator('img.cover').locator('..')).toHaveCSS('visibility', 'visible');
  await expect(dialog.locator('.details__cover')).toHaveCount(0);
});

test('nothing waits to animate when the system asks for reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.classList.contains('motion'))).toBe(false);
  const anime = (await page.locator('#stats .stat__value').first().innerText()).trim();
  expect(anime).not.toBe('0');
});

test('while the details are open, the cover is gone from its row (it is in the panel), and back after', async ({ page }) => {
  await ready(page);
  const row = page.locator('#anime-list .item').first();
  const cover = row.locator('.item__cover');
  const box = (await row.boundingBox())!;
  await row.click({ position: { x: box.width * 0.6, y: box.height - 6 } });
  await expect(page.locator('#details')).toBeVisible();
  // Only where the flight runs (view transitions, motion allowed) is the row's cover hidden.
  const flies = await page.evaluate(() => Boolean(document.startViewTransition) && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (flies) expect(await cover.evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(page.locator('#details')).toBeHidden();
  await expect.poll(() => cover.evaluate((el) => getComputedStyle(el).visibility)).toBe('visible');
});

test('a title has its own link: opening it puts it in the address, the link opens it again', async ({ page }) => {
  await ready(page);
  const row = page.locator('#anime-list .item').first();
  const key = (await row.getAttribute('data-key'))!;
  await row.locator('.item__title').click();
  await expect(page.locator('#details')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('anime')).toBe(key);
  // "Copy link" gives the address that shows the cover and my score where it is pasted.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void (document.title = t) } });
  });
  await page.locator('#details [data-copy-link]').click();
  await expect(page.locator('#details .copy-link__done')).toHaveText('Link copied');
  const shared = await page.title();
  expect(new URL(shared).pathname).toMatch(/^\/a\/[\w-]+\/$/);
  const html = await (await page.request.get(shared)).text();
  expect(html).toMatch(/<meta property="og:title" content="[^"]+ · \d+\/100">/);
  expect(html).toMatch(/<meta property="og:image" content="https:\/\/(s4\.anilist\.co|cdn\.myanimelist\.net)\//);
  const link = page.url();
  await page.keyboard.press('Escape');
  await expect.poll(() => new URL(page.url()).searchParams.has('anime')).toBe(false);

  await page.goto(link);
  await expect(page.locator('#details')).toBeVisible();
  await expect(page.locator('#details-title')).toHaveText(await row.locator('.item__title').innerText(), { useInnerText: true });
  // So does the shared address.
  await page.goto(shared);
  await expect(page.locator('#details')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('anime')).toBe(key);
  // An unknown title just leaves the page as it is, with a clean address.
  await page.goto('/?anime=mal%3A1');
  await expect(page.locator('#result-count')).toContainText(/titles/);
  await expect.poll(() => new URL(page.url()).searchParams.has('anime')).toBe(false);
  await expect(page.locator('#details')).toBeHidden();
});

test('"Show all" puts every matching title on the page at once', async ({ page }) => {
  await ready(page);
  const total = Number((await page.locator('#list-total').innerText()).replace(/\D/g, ''));
  await expect(page.locator('#show-all')).toHaveText(`Show all ${total}`);
  await page.locator('#show-all').click();
  await expect(page.locator('#anime-list .item')).toHaveCount(total);
  await expect(page.locator('#list-more')).toBeHidden();
});

test('JP | EN switches the titles to English everywhere and is remembered', async ({ page }) => {
  await ready(page);
  const data = await (await page.request.get('/data.json')).json();
  const withEn = data.items.find((i: { titleEn: string | null; title: string }) => i.titleEn && i.titleEn !== i.title);
  await page.locator('#search').fill(withEn.title);
  const title = page.locator(`#anime-list .item[data-key="${withEn.key}"] .item__title`);
  await expect(title).toHaveText(withEn.title, { useInnerText: true });
  const jp = page.getByRole('button', { name: 'JP', exact: true });
  const en = page.getByRole('button', { name: 'EN', exact: true });
  await expect(jp).toHaveAttribute('aria-pressed', 'true');
  await en.click();
  await expect(en).toHaveAttribute('aria-pressed', 'true');
  await expect(jp).toHaveAttribute('aria-pressed', 'false');
  await expect(title).toHaveText(withEn.titleEn, { useInnerText: true });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-titles', 'en');
  await expect(page.locator(`#anime-list .item[data-key="${withEn.key}"] .item__title`)).toHaveText(withEn.titleEn, { useInnerText: true });
  await expect(en).toHaveAttribute('aria-pressed', 'true');
  await jp.click();
  await expect(page.locator(`#anime-list .item[data-key="${withEn.key}"] .item__title`)).toHaveText(withEn.title, { useInnerText: true });
});

test('a link to a section lands on it, and a cover that fails turns into a tinted block', async ({ page }) => {
  await page.route(/\/(cover|anime)\/.*\.(jpg|png|webp)/, (route) => route.abort());
  await page.goto('/?status=watching#list');
  await expect(page.locator('#result-count')).toContainText(/titles/);
  await page.waitForLoadState('networkidle');
  const top = await page.evaluate(() => document.getElementById('list')!.getBoundingClientRect().top);
  expect(Math.abs(top)).toBeLessThan(120);
  // No broken-image box with the alt text: a block with the first letter instead.
  await expect(page.locator('#anime-list .item').first().locator('.cover--empty')).toBeVisible();
  await expect(page.locator('#anime-list .item').first().locator('img.cover')).toHaveCount(0);
});

test('Back closes the details panel and keeps the visitor on the page', async ({ page }) => {
  await ready(page);
  const row = page.locator('#anime-list .item').first();
  await row.locator('.item__title').click();
  await expect(page.locator('#details')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#details')).toBeHidden();
  expect(new URL(page.url()).pathname).toBe('/');
  expect(new URL(page.url()).searchParams.has('anime')).toBe(false);
  // Forward opens it again, and Back still closes it.
  const name = await row.locator('.item__title').innerText();
  await page.goForward();
  await expect(page.locator('#details')).toBeVisible();
  await expect(page.locator('#details-title')).toHaveText(name, { useInnerText: true });
  expect(new URL(page.url()).searchParams.has('anime')).toBe(true);
  await page.goBack();
  await expect(page.locator('#details')).toBeHidden();
  expect(new URL(page.url()).searchParams.has('anime')).toBe(false);

  // Opened from a link: Back closes it too, instead of leaving the site.
  const key = (await row.getAttribute('data-key'))!;
  await page.goto(`/?anime=${encodeURIComponent(key)}`);
  await expect(page.locator('#details')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#details')).toBeHidden();
  expect(new URL(page.url()).pathname).toBe('/');
});

test('search finds titles past dashes and the phone menu puts the list first', async ({ page, isMobile }) => {
  await ready(page);
  const data = await (await page.request.get('/data.json')).json();
  const dashed = data.items.find((i: { title: string }) => /\w-\w/.test(i.title));
  test.skip(!dashed, 'no title with a dash in this dataset');
  await page.locator('#search').fill(dashed.title.replace(/-/g, ' '));
  await expect(page.locator(`#anime-list .item[data-key="${dashed.key}"]`)).toBeVisible();
  if (isMobile) {
    const first = await page.evaluate(() => {
      const links = [...document.querySelectorAll<HTMLElement>('.nav a:not([hidden])')];
      return links.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0]!.textContent;
    });
    expect(first).toBe('List');
  }
});

test('closing a panel leaves the page where it was, even after a jump to an earlier section', async ({ page }) => {
  await ready(page);
  await page.locator('.nav a[href="#genres"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#genres');
  await page.waitForTimeout(800);
  await page.evaluate(() => document.getElementById('list')!.scrollIntoView({ behavior: 'instant' }));
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => Math.round(window.scrollY));
  await page.locator('#anime-list .item__title').first().click();
  await expect(page.locator('#details')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#details')).toBeHidden();
  await page.waitForTimeout(500);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(5);
  // And with Back.
  await page.locator('#anime-list .item__title').first().click();
  await expect(page.locator('#details')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#details')).toBeHidden();
  await page.waitForTimeout(500);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(5);
});

test('"Group seasons" folds a series into one row, and the link keeps it', async ({ page }) => {
  await ready(page);
  const data = await (await page.request.get('/data.json')).json();
  const total = data.items.length + data.entries.length;
  const inSeries = new Set(Object.values(data.series)).size;
  expect(inSeries).toBeGreaterThan(5);
  const button = page.locator('#group-series');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('group')).toBe('1');
  await page.locator('#search').fill('naruto');
  const rows = page.locator('#anime-list > .item');
  await expect(rows).toHaveCount(1);
  const folded = page.locator('#anime-list > .series .item');
  await expect(folded.first()).toBeHidden();
  await page.locator('#anime-list > .series summary').click();
  await expect(folded.first()).toBeVisible();
  expect(1 + (await folded.count())).toBe(Number(await page.locator('#status-tabs .tab[data-status="all"] .tab__count').innerText()));
  // A folded title opens like any other.
  await folded.first().locator('.item__title').click();
  await expect(page.locator('#details')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#details')).toBeHidden();
  // Every title is still there, and the button is for the list view only.
  await page.goto('/?group=1');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  // Not a pointer click: scrolling to the button makes the list grow, which moves the button away
  // on a slow machine.
  await page.locator('#show-all').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#anime-list .item')).toHaveCount(total);
  expect(await rows.count()).toBeLessThan(total - 50);
  await page.locator('.view-toggle [data-view="grid"]').click();
  await expect(button).toBeHidden();
  await expect(rows.first()).toBeVisible();
  await expect(page.locator('#anime-list .series')).toHaveCount(0);
});

test('when the list data cannot be loaded, the page says so and tries again', async ({ page }) => {
  let down = true;
  await page.route(/\/data(\.\w+)?\.json$/, (route) => (down ? route.abort() : route.continue()));
  await page.goto('/');
  const note = page.locator('#load-note');
  await expect(note).toBeVisible({ timeout: 10_000 });
  down = false;
  await page.locator('#load-retry').click();
  await expect(note).toBeHidden();
  await page.locator('#search').fill('naruto');
  await expect(page.locator('#result-count')).toContainText(/^\d+ of \d+ titles/);
});

test('the page loads the very data it was built with, once, and has a second address for it', async ({ page, request }) => {
  const html = await (await request.get('/')).text();
  const named = /href="(\/_astro\/data\.[0-9a-f]{10}\.json)" as="fetch"/.exec(html)?.[1];
  expect(named).toBeTruthy();
  const [byName, plain] = await Promise.all([request.get(named!), request.get('/data.json')]);
  expect(byName.headers()['cache-control']).toContain('immutable');
  expect(plain.headers()['cache-control']).toContain('max-age=0');
  expect(await byName.text()).toBe(await plain.text());

  const asked: string[] = [];
  page.on('request', (r) => /\/data[^/]*\.json$/.test(r.url()) && asked.push(new URL(r.url()).pathname));
  await ready(page);
  expect(asked).toEqual([named]);
  // The page was open over a deploy, and its data is gone.
  await page.route(`**${named}`, (route) => route.fulfill({ status: 404, body: '' }));
  await page.reload();
  await page.locator('#search').fill('naruto');
  await expect(page.locator('#result-count')).toContainText(/^\d+ of \d+ titles/);
  expect(asked.at(-1)).toBe('/data.json');
});

test('"Group seasons" is remembered between visits, a link with it is not', async ({ page }) => {
  await page.goto('/?group=1');
  const button = page.locator('#group-series');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await ready(page);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await ready(page);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#anime-list > .series').first()).toBeAttached();
  await button.click();
  await ready(page);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
});

test('with high contrast on, pressed buttons look pressed', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await ready(page);
  const colors = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.cssText = 'forced-color-adjust: none; background: Highlight; color: HighlightText';
      const [own, system] = [getComputedStyle(el), getComputedStyle(probe)];
      const same = own.backgroundColor === system.backgroundColor && own.color === system.color;
      probe.remove();
      return same;
    });
  for (const group of ['#status-tabs', '.view-toggle', '#titles-toggle']) {
    expect(await colors(`${group} [aria-pressed="true"]`)).toBe(true);
    expect(await colors(`${group} [aria-pressed="false"]`)).toBe(false);
  }
});

test('the Top 10 shows one title per series, or the movies, with the honorable mentions under it', async ({ page, isMobile }) => {
  type Item = { key: string; title: string; type: string; malId: number | null };
  const { items, series } = (await (await page.request.get('/data.json')).json()) as { items: Item[]; series: Record<string, number> };
  // Two seasons of one series lead; a movie is far behind; one more title is singled out.
  const of = (i: Item) => (i.malId === null ? undefined : series[String(i.malId)]);
  const first = items.find((i) => of(i) !== undefined && items.some((o) => o !== i && of(o) === of(i)))!;
  const second = items.find((i) => i !== first && of(i) === of(first))!;
  const alone = items.filter((i) => i.malId !== null && of(i) === undefined && i.type === 'TV').slice(0, 14);
  const movie = items.find((i) => i.type === 'Movie' && i.malId !== null && of(i) === undefined)!;
  const annotations = {
    ...Object.fromEntries(items.map((i) => [i.key, { noScore: true }])),
    ...Object.fromEntries(alone.map((i, n) => [i.key, { refinedScore: 90 - n }])),
    [first.key]: { refinedScore: 99 },
    [second.key]: { refinedScore: 98 },
    [movie.key]: { refinedScore: 40 },
    [alone[13]!.key]: { refinedScore: 60, highlight: true },
  };
  await page.route('**/api/annotations', (r) => r.fulfill({ json: { annotations } }));
  await ready(page);
  const keys = () => page.locator('#top-list .top-item__title').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.open));
  await expect.poll(keys).toEqual([first.key, second.key, ...alone.slice(0, 8).map((i) => i.key)]);
  const tab = (view: string) => page.locator(`#top-tabs [data-top="${view}"]`);

  const below = () => page.evaluate(() => document.querySelector('#top-tabs')!.getBoundingClientRect().top - document.querySelector('#top-title')!.getBoundingClientRect().top);
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const before = await below();
  await tab('series').click();
  await expect(tab('series')).toHaveAttribute('aria-pressed', 'true');
  expect(await keys()).toEqual([first.key, ...alone.slice(0, 9).map((i) => i.key)]);
  await expect(page.locator('#top-list .top-item__of')).toHaveText('best of 2');
  // Nothing above the tabs may change with them: they would jump away from under the finger.
  expect(await below()).toBeCloseTo(before, 0);
  await tab('movies').click();
  expect(await keys()).toEqual([movie.key]);

  // The mentions stay the same whatever is picked above; a click opens the title, the link the list.
  const mentions = page.locator('#top-mentions .hm');
  await expect(mentions).toHaveCount(1);
  await mentions.locator('.hm__title').click();
  await expect(page.locator('#details-title')).toContainText(alone[13]!.title);
  await page.keyboard.press('Escape');
  await page.locator('#top-mentions .group-btn').click();
  await expect(page).toHaveURL(/tier=highlighted/);
  await expect(page.locator('#anime-list .item')).toHaveCount(1);
});

test('the Top 10 can be saved as a picture', async ({ page }) => {
  // The covers come from outside: answer for them, with the permission their server gives.
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const asked: string[] = [];
  await page.route(/s4\.anilist\.co|cdn\.myanimelist\.net/, (route) => {
    if (route.request().url().endsWith('?picture')) asked.push(route.request().url());
    return route.fulfill({ body: pixel, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await ready(page);
  const button = page.locator('#top-picture');
  await expect(button).toHaveText('Save as picture');
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe('axo86-top-10.png');
  const file = readFileSync(await download.path());
  expect(file.subarray(1, 4).toString()).toBe('PNG');
  expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([1600, 1000]);
  expect(asked).toHaveLength(10);
  await expect(button).toHaveText('Picture saved');
  await expect(button).toHaveText('Save as picture', { timeout: 6000 });
  // The one on the screen is saved, under its own name.
  await page.locator('#top-tabs [data-top="series"]').click();
  const [other] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(other.suggestedFilename()).toBe('axo86-top-10-series.png');
});

test('the status tabs count what the other filters leave', async ({ page }) => {
  await ready(page);
  const watching = page.locator('#status-tabs .tab[data-status="watching"] .tab__count');
  const before = Number(await watching.innerText());
  await page.locator('#search').fill('eighty six');
  await expect(page.locator('#status-tabs .tab[data-status="all"] .tab__count')).toHaveText(String(await titles(page).count()));
  expect(Number(await watching.innerText())).toBeLessThan(before);
  await page.locator('#search').fill('');
  await expect(watching).toHaveText(String(before));
});

test('a search with a typo still finds the title, and says so', async ({ page, request }) => {
  await ready(page);
  const data = await (await request.get('/data.json')).json();
  // A long one-word title: drop its second letter to make the typo.
  const target = data.items.find((i: { title: string }) => /^[A-Za-z]{8,}$/.test(i.title.split(' ')[0]!));
  const word = target.title.split(' ')[0] as string;
  const typo = word[0] + word.slice(2);
  await page.locator('#search').fill(typo);
  await expect(page.locator('#result-count')).toContainText(`No exact match for “${typo}”`);
  await expect(page.locator(`#anime-list .item[data-key="${target.key}"]`)).toBeVisible();
});

test('endless effects pause off screen and pick up in step when back', async ({ page }) => {
  await ready(page);
  const top = page.locator('#top-list .tier--perfect').first();
  await top.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const states = () =>
    top.evaluate((el) => el.getAnimations({ subtree: true }).map((a) => [a.playState, Math.round(Number(a.startTime))] as const));
  // The podium may still be on its way up, with the badge under the floor.
  await expect.poll(async () => (await states()).every(([s]) => s === 'running')).toBe(true);
  const running = await states();
  expect(running.length).toBeGreaterThan(0);
  await page.locator('#charts').scrollIntoViewIfNeeded();
  await expect.poll(async () => (await states()).every(([s]) => s === 'paused')).toBe(true);
  await top.scrollIntoViewIfNeeded();
  await expect.poll(async () => (await states()).every(([s]) => s === 'running')).toBe(true);
  // Back on their own clock: the same start times as before the pause.
  expect((await states()).map(([, t]) => t)).toEqual(running.map(([, t]) => t));
});

test('the page never scrolls sideways, and the section links stay on one line, at any width', async ({ page }) => {
  await ready(page);
  for (const width of [320, 344, 375, 640, 768, 800, 840, 960, 1100, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('#top-list').scrollIntoViewIfNeeded();
    // The rings of perfect covers turn, so look over a good part of a turn (a quarter takes 1.25 s).
    const extra = await page.evaluate(async () => {
      let most = 0;
      for (let i = 0; i < 14; i++) {
        most = Math.max(most, document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await new Promise((r) => setTimeout(r, 100));
      }
      return most;
    });
    expect(extra, `sideways scroll at ${width} px`).toBe(0);
    const heights = await page.locator('.nav a').evaluateAll((links) => links.map((a) => a.getBoundingClientRect().height));
    expect(Math.max(...heights), `section links at ${width} px`).toBeLessThan(40);
  }
});

test('one small font file covers the "ą", without the whole extended set', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('.woff2')) fonts.push(r.url());
  });
  await ready(page);
  await page.evaluate(() => document.fonts.ready);
  expect(fonts.some((f) => f.includes('a-ogonek'))).toBe(true);
  expect(fonts.some((f) => f.includes('latin-ext'))).toBe(false);
});

test('on a touch screen the bar’s small buttons take taps a little outside what is drawn', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch screens only');
  await ready(page);
  const box = (await page.locator('#theme-toggle').boundingBox())!;
  const hit = (x: number, y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest('button, a')?.id, [x, y]);
  expect(await hit(box.x + box.width / 2, box.y - 3)).toBe('theme-toggle');
  expect(await hit(box.x + box.width + 3, box.y + box.height / 2)).toBe('theme-toggle');
  const en = (await page.locator('[data-titles="en"]').boundingBox())!;
  const titlesAt = (x: number, y: number) =>
    page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest<HTMLElement>('[data-titles]:not(html)')?.dataset.titles, [x, y]);
  expect(await titlesAt(en.x + en.width + 8, en.y + en.height / 2)).toBe('en');
  expect(await titlesAt(en.x - 3, en.y + en.height / 2)).toBe('romaji');
});

/** Notes of our own: sixty titles from 100 down to 91, the rest without a score, whatever the data. */
async function goodScores(page: Page): Promise<void> {
  const { items } = (await (await page.request.get('/data.json')).json()) as { items: { key: string; malId: number | null; image: string | null }[] };
  const good = items.filter((i) => i.malId && i.image).slice(0, 60);
  const annotations = Object.fromEntries([
    ...items.map((i) => [i.key, { noScore: true }] as const),
    ...good.map((i, n) => [i.key, { refinedScore: 100 - Math.floor(n / 6), favoriteCharacter: `Hero ${n}`, favoriteCharacterScore: 90, bestEpisode: 3 }] as const),
  ]);
  await page.route('**/api/annotations', (r) => r.fulfill({ json: { annotations } }));
}

test('on a computer the header becomes a wall of covers; a phone keeps the strip', async ({ page, isMobile }) => {
  await goodScores(page);
  await ready(page);
  const rows = page.locator('#hero-covers .hero__track');
  if (isMobile) {
    await expect(rows).toHaveCount(1);
    return;
  }
  await expect(rows).toHaveCount(3);
  // No cover twice within the wall, apart from the second half of each row, which closes the loop.
  const covers = await rows.evaluateAll((all) =>
    all.map((r) => {
      const src = [...r.querySelectorAll('img')].map((i) => i.src);
      return { same: src.slice(0, src.length / 2).join() === src.slice(src.length / 2).join(), titles: [...new Set(src)], width: r.scrollWidth / 2 };
    }),
  );
  expect(covers.every((r) => r.same)).toBe(true);
  expect(new Set(covers.flatMap((r) => r.titles)).size).toBe(10 + 12 + 12);
  expect(Math.min(...covers.map((r) => r.width))).toBeGreaterThan(page.viewportSize()!.width);
  // The outer rows flow against the middle one.
  const directions = await rows.evaluateAll((all) => all.map((r) => getComputedStyle(r).animationDirection));
  expect(directions).toEqual(['reverse', 'normal', 'reverse']);
  // It leans after the mouse and comes back to rest.
  const lean = () => page.locator('#hero-covers').evaluate((el) => (el as HTMLElement).style.rotate);
  await expect(async () => {
    await page.mouse.move(200, 200);
    await page.mouse.move(1000, 300);
    await expect.poll(lean, { timeout: 300 }).toContain('deg');
  }).toPass({ timeout: 8000 });
  await page.locator('#list').scrollIntoViewIfNeeded();
  await page.mouse.move(600, 400);
  await expect.poll(lean).toBe('');
  // Out of sight, all three rows stand still.
  await expect.poll(() => rows.evaluateAll((all) => all.every((r) => r.getAnimations().every((a) => a.playState === 'paused')))).toBe(true);
});

test('drawing an anime: a card from my best titles, its other side, another one, its details', async ({ page }) => {
  await goodScores(page);
  await ready(page);
  await page.locator('#hero-draw').click();
  const stage = page.locator('dialog.draw');
  const title = stage.locator('.draw__title');
  await expect(stage).toHaveAttribute('data-open', '', { timeout: 15_000 });
  await expect(stage).toHaveAttribute('data-tier', /^(sp|s)$/);
  const first = (await title.textContent())!;
  expect(first.length).toBeGreaterThan(0);
  await expect(stage.locator('[role=status]')).toContainText(`${first}. My score`);
  // The side under the cover: the score, the character, the episode.
  const info = stage.locator('.draw__info');
  await stage.locator('.draw__card').click();
  await expect(info.locator('.draw__score strong')).toHaveText(/^(100|9\d)$/);
  await expect(info).toContainText('Favorite character');
  await expect(info).toContainText('Best episode');
  // Another card; a click while it is being dealt skips the show.
  await stage.getByRole('button', { name: 'Draw again' }).click();
  await expect(stage).not.toHaveAttribute('data-open', '');
  await expect(async () => {
    if ((await stage.getAttribute('data-open')) === null) await page.mouse.click(5, 300);
    await expect(stage).toHaveAttribute('data-open', '', { timeout: 100 });
  }).toPass({ timeout: 15_000 });
  await expect(title).not.toHaveText(first);
  const second = (await title.textContent())!;
  await stage.getByRole('button', { name: 'Details' }).click();
  await expect(stage).not.toBeVisible();
  await expect(page.locator('.details__title')).toContainText(second);
});

test('drawing an anime with reduced motion shows the card at once; Escape closes it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await goodScores(page);
  await ready(page);
  await page.locator('#hero-draw').click();
  const stage = page.locator('dialog.draw');
  await expect(stage).toHaveAttribute('data-open', '', { timeout: 6000 });
  const results = await new AxeBuilder({ page }).include('dialog.draw').analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(stage).not.toBeVisible();
  await expect(page.locator('#hero-draw')).toBeFocused();
});

test('an S+ cover in the Top 10 tilts under the mouse like a foil card, and lies flat again', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse only');
  await goodScores(page);
  await ready(page);
  const cover = page.locator('#top-list .top-item--top .top-item__cover').first();
  await page.locator('#top').scrollIntoViewIfNeeded();
  await expect(page.locator('#top-list')).toHaveClass(/is-up/); // the podium rises first
  await cover.scrollIntoViewIfNeeded();
  const box = (await cover.boundingBox())!;
  await expect(async () => {
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6);
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.2);
    await expect(cover.locator('.foil')).toHaveCount(1, { timeout: 200 });
    expect(await cover.evaluate((el) => (el as HTMLElement).style.rotate)).toContain('deg');
  }).toPass({ timeout: 5000 });
  await page.mouse.move(2, 2);
  await expect(cover.locator('.foil')).toHaveCount(0);
  expect(await cover.evaluate((el) => (el as HTMLElement).style.rotate)).toBe('');
});
