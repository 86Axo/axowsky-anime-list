import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { E2E } from '../../playwright.config';
import { newSessionPayload, SESSION_COOKIE, signSession } from '../../server/auth';

const origin = `http://localhost:${E2E.port}`;
const KEY = 'mal:999999001';
const url = `/api/annotations/${encodeURIComponent(KEY)}`;
const body = {
  refinedScore: 93,
  review: 'E2E test review',
  tags: ['rewatchable', ' made me cry '],
  favoriteCharacter: 'Test Character',
  bestEpisode: 7,
  bestEpisodeTitle: ' The One <7> ',
  favoriteCharacterScore: 97,
  bestEpisodeScore: 91.4,
  quote: ' A line that stayed. ',
  quoteBy: 'Test Character',
};

async function sessionCookie(githubId: string): Promise<string> {
  const token = await signSession(newSessionPayload(githubId, 'e2e-admin'), E2E.sessionSecret);
  return `${SESSION_COOKIE}=${token}`;
}

/** A save on top of whatever is stored now, the way the panel does it. */
async function saveOver(request: APIRequestContext, target: string, data: object, headers: Record<string, string>) {
  const now = (await (await request.get('/api/annotations', { headers })).json()).annotations[decodeURIComponent(target.split('/').pop()!)];
  return request.put(target, { data: { ...data, baseUpdatedAt: now?.updatedAt ?? null }, headers });
}

/** Where the notes of a title on my list are stored. */
async function urlOf(request: APIRequestContext, title: string): Promise<string> {
  const data = await (await request.get('/data.json')).json();
  return `/api/annotations/${encodeURIComponent(data.items.find((i: { title: string }) => i.title === title).key)}`;
}

/** The admin panel, signed in, with nothing asked from outside. */
async function panel(browser: Browser, request: APIRequestContext, title: string) {
  const cookie = await sessionCookie(E2E.adminGithubId);
  const context = await browser.newContext({ extraHTTPHeaders: { Cookie: cookie }, viewport: { width: 1280, height: 900 } });
  await context.route(/graphql\.anilist\.co|api\.ani\.zip/, (route) => route.abort());
  const page = await context.newPage();
  const row = page.locator('.adm-row:visible');
  const key = decodeURIComponent((await urlOf(request, title)).split('/').pop()!);
  return {
    headers: { Origin: origin, Cookie: cookie },
    context,
    page,
    row,
    find: async (text: string) => {
      await page.goto('/admin/');
      await expect(row.first()).toBeVisible();
      await page.locator('#adm-search').fill(text);
    },
    stored: async () => (await (await request.get('/api/annotations')).json()).annotations[key],
  };
}

test('annotations can be read by anyone', async ({ request }) => {
  const res = await request.get('/api/annotations');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/json');
  expect(typeof (await res.json()).annotations).toBe('object');
});

test('the write API rejects unauthenticated requests', async ({ request }) => {
  const res = await request.put(url, { data: body, headers: { Origin: origin } });
  expect(res.status()).toBe(401);
  const del = await request.delete(url, { headers: { Origin: origin } });
  expect(del.status()).toBe(401);
  expect((await (await request.get('/api/annotations')).json()).annotations[KEY]).toBeUndefined();
});

test('the write API rejects a forged or foreign session', async ({ request }) => {
  const forged = await request.put(url, { data: body, headers: { Origin: origin, Cookie: `${SESSION_COOKIE}=abc.def` } });
  expect(forged.status()).toBe(401);
  // A correctly signed session for a different GitHub account is still refused.
  const other = await request.put(url, { data: body, headers: { Origin: origin, Cookie: await sessionCookie('1') } });
  expect(other.status()).toBe(401);
});

test('the write API rejects cross-origin requests even with a valid session', async ({ request }) => {
  const cookie = await sessionCookie(E2E.adminGithubId);
  const res = await request.put(url, { data: body, headers: { Origin: 'https://evil.example', Cookie: cookie } });
  expect(res.status()).toBe(403);
});

test('a signed-in admin can save, and the public page shows the result', async ({ request, page }) => {
  const headers = { Origin: origin, Cookie: await sessionCookie(E2E.adminGithubId) };

  const bad = await request.put('/api/annotations/not%20a%20key', { data: body, headers });
  expect(bad.status()).toBe(400);

  const saved = await request.put(url, { data: body, headers });
  expect(saved.status()).toBe(200);
  expect((await saved.json()).annotation).toMatchObject({
    refinedScore: 93,
    review: 'E2E test review',
    tags: ['rewatchable', 'made me cry'],
    favoriteCharacter: 'Test Character',
    bestEpisode: 7,
    bestEpisodeTitle: 'The One <7>',
    quote: 'A line that stayed.',
    quoteBy: 'Test Character',
  });
  const read = (await (await request.get('/api/annotations')).json()).annotations[KEY];
  expect(read.refinedScore).toBe(93);
  expect(read.quote).toBe('A line that stayed.');
  expect(read).toMatchObject({ bestEpisode: 7, bestEpisodeTitle: 'The One <7>', favoriteCharacterScore: 97, bestEpisodeScore: 91 });
  expect(read.quoteBy).toBe('Test Character');

  // Out-of-range scores are dropped rather than stored.
  const clamped = await saveOver(request, url, { ...body, refinedScore: 500 }, headers);
  expect((await clamped.json()).annotation.refinedScore).toBeNull();

  const removed = await request.delete(url, { headers });
  expect(removed.status()).toBe(200);
  expect((await (await request.get('/api/annotations')).json()).annotations[KEY]).toBeUndefined();

  // Annotate a real list entry and check that the page picks it up without a rebuild.
  const data = await (await request.get('/data.json')).json();
  const target = data.items.find((i: { status: string; score: number | null }) => i.status === 'Dropped' && i.score !== null);
  const targetUrl = `/api/annotations/${encodeURIComponent(target.key)}`;
  try {
    await request.put(targetUrl, {
      data: { refinedScore: 97, tags: ['e2e-tag'], review: 'Shown inline.', favoriteCharacter: 'E2E Hero' },
      headers,
    });
    await page.goto('/?status=dropped');
    const row = page.locator(`#anime-list .item[data-key="${target.key}"]`);
    await expect(row.locator('.tier__num')).toHaveText('97');
    await expect(row.locator('.tier__name')).toHaveText('S+');
    // S+ (95–100) gets its own finish and a ring round the cover.
    await expect(row).toHaveClass(/item--top/);
    await expect(row.locator('.tier')).toHaveClass(/tier--top/);

    // A title with an honorable mention keeps its own tier badge; a gold bookmark and the words mark it.
    await saveOver(request, targetUrl, { refinedScore: 72, highlight: true, tags: ['e2e-tag'], review: 'Shown inline.', favoriteCharacter: 'E2E Hero' }, headers);
    await page.reload();
    await expect(row).toHaveClass(/item--highlight/);
    await expect(row).not.toHaveClass(/item--top/);
    await expect(row.locator('.tier')).not.toHaveClass(/tier--top/);
    await expect(row.locator('.tier')).toHaveText(/^B\s*72\s*Good$/);
    await expect(row.locator('.mention')).toBeVisible();
    await expect(row.locator('.mention')).toHaveText('Honorable mention');
    await expect(row.locator('.ribbon')).toBeVisible();
    await page.locator('#only-mentions').click();
    await expect(page.locator('#anime-list .item')).toHaveCount(1);
    await expect(row.locator('.chips li')).toHaveText('e2e-tag');
    // The favorite character needs no click; the review does.
    await expect(row.locator('.fav__name')).toBeVisible();
    await expect(row.locator('.fav__name')).toHaveText('E2E Hero');
    await expect(row.locator('.note__body')).toBeHidden();
    await row.locator('.note summary').click();
    await expect(row.locator('.note__body')).toContainText('Shown inline.');
  } finally {
    await request.delete(targetUrl, { headers });
  }
});

test('a save that is no notes, or does not know the stored ones, never deletes them', async ({ request }) => {
  const headers = { Origin: origin, Cookie: await sessionCookie(E2E.adminGithubId), 'Content-Type': 'application/json' };
  const target = '/api/annotations/mal%3A999999301';
  const stored = async () => (await (await request.get('/api/annotations')).json()).annotations['mal:999999301'];
  try {
    const first = (await (await request.put(target, { data: { review: 'Keep me.' }, headers })).json()).annotation;
    for (const data of ['null', '[]', '"x"', '7']) expect((await request.put(target, { data: Buffer.from(data), headers })).status(), data).toBe(400);
    for (const data of [{}, { review: '' }, { baseUpdatedAt: null }, { review: 'Over it.', baseUpdatedAt: '2020-01-01' }]) {
      expect((await request.put(target, { data, headers })).status()).toBe(409);
    }
    expect((await stored()).review).toBe('Keep me.');
    // Of several saves at the very same moment one wins, and the others are told.
    for (let round = 0; round < 5; round++) {
      const baseUpdatedAt = (await stored()).updatedAt;
      const all = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => request.put(target, { data: { review: `Tab ${n}.`, baseUpdatedAt }, headers })));
      const won = all.filter((r) => r.status() === 200);
      expect(all.map((r) => r.status()).sort()).toEqual([200, 409, 409, 409, 409, 409]);
      expect((await stored()).review).toBe((await won[0]!.json()).annotation.review);
    }
    // Emptied by someone who has seen them: deleted.
    expect((await request.put(target, { data: { baseUpdatedAt: first.updatedAt }, headers })).status()).toBe(409);
    expect((await request.put(target, { data: { baseUpdatedAt: (await stored()).updatedAt }, headers })).status()).toBe(200);
    expect(await stored()).toBeUndefined();
    // A key that cannot be read is an ordinary "no".
    expect((await request.put('/api/annotations/%E0%A4%A', { data: { review: 'x' }, headers })).status()).toBe(400);
  } finally {
    await request.delete(target, { headers });
  }
});

test('visitors share a kept copy of the notes; I and the next visitor see a change at once', async ({ request }) => {
  const headers = { Origin: origin, Cookie: await sessionCookie(E2E.adminGithubId) };
  const target = '/api/annotations/mal%3A999999302';
  const review = async (path: string, as?: Record<string, string>) => (await (await request.get(path, { headers: as })).json()).annotations['mal:999999302']?.review;
  try {
    const open = await request.get('/api/annotations');
    expect(open.headers()['cache-control']).toBe('public, max-age=60');
    expect(open.headers()['x-content-type-options']).toBe('nosniff');
    expect(open.headers()['content-security-policy']).toContain("default-src 'none'");
    expect((await request.get('/api/annotations', { headers })).headers()['cache-control']).toBe('no-store');
    expect((await request.get('/api/entries')).headers()['cache-control']).toBe('public, max-age=60');

    await request.put(target, { data: { review: 'One.' }, headers });
    expect(await review('/api/annotations', headers)).toBe('One.');
    expect(await review('/api/annotations')).toBe('One.');
    await saveOver(request, target, { review: 'Two.' }, headers);
    expect(await review('/api/annotations?x=1')).toBe('Two.');
    await request.delete(target, { headers });
    expect(await review('/api/annotations')).toBeUndefined();
  } finally {
    await request.delete(target, { headers });
  }
});

test('the panel at an address written in another way leads to the sign-in', async ({ page }) => {
  await page.route('https://github.com/**', (route) => route.fulfill({ body: 'GitHub' }));
  await page.goto('/%61dmin/');
  await page.waitForURL(/github\.com\/login/);
});

test('/admin is gated on the server', async ({ request }) => {
  const anonymous = await request.get('/admin', { maxRedirects: 0 });
  expect(anonymous.status()).toBe(302);
  expect(anonymous.headers().location).toContain('/api/auth/login');

  const login = await request.get('/api/auth/login', { maxRedirects: 0 });
  expect(login.status()).toBe(302);
  expect(login.headers().location).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?/);

  // Pages may first redirect /admin to its canonical URL; follow that by hand so the cookie is kept.
  const cookie = await sessionCookie(E2E.adminGithubId);
  let admin = await request.get('/admin', { headers: { Cookie: cookie }, maxRedirects: 0 });
  if (admin.status() >= 300 && admin.status() < 400) {
    const location = admin.headers().location ?? '';
    expect(location.replace(/\/$/, '').endsWith('/admin')).toBe(true);
    admin = await request.get(location, { headers: { Cookie: cookie }, maxRedirects: 0 });
  }
  expect(admin.status()).toBe(200);
  expect(admin.headers()['cache-control']).toContain('no-store');
  expect(await admin.text()).toContain('Notes and scores');

  const me = await (await request.get('/api/auth/me')).json();
  expect(me).toMatchObject({ authenticated: false, mode: 'github' });
});

test('a manual position decides the Top 10 order between titles with the same score', async ({ request, page }) => {
  const headers = { Origin: origin, Cookie: await sessionCookie(E2E.adminGithubId) };
  await page.goto('/');
  const topTitles = page.locator('#top-list .top-item__title');
  await expect(topTitles).toHaveCount(10);
  const [first, second] = await topTitles.allInnerTexts();
  const data = await (await request.get('/data.json')).json();
  const find = (title: string) => data.items.find((i: { title: string }) => i.title === title);
  const a = find(first!);
  const b = find(second!);
  test.skip(a.score !== b.score, 'the two best titles do not share a score in this dataset');
  const urlOf = (key: string) => `/api/annotations/${encodeURIComponent(key)}`;
  try {
    expect((await request.put(urlOf(b.key), { data: { topOrder: 1 }, headers })).status()).toBe(200);
    expect((await request.put(urlOf(a.key), { data: { topOrder: 2 }, headers })).status()).toBe(200);
    await page.reload();
    await expect(topTitles.nth(0)).toHaveText(second!, { useInnerText: true });
    await expect(topTitles.nth(1)).toHaveText(first!, { useInnerText: true });
  } finally {
    await request.delete(urlOf(a.key), { headers });
    await request.delete(urlOf(b.key), { headers });
  }
});

test('the admin panel edits notes and reorders the Top 10', async ({ browser, request }) => {
  const cookie = await sessionCookie(E2E.adminGithubId);
  // The session cookie is Secure and __Host- prefixed; sending it as a header works on plain-http localhost.
  const context = await browser.newContext({ extraHTTPHeaders: { Cookie: cookie }, viewport: { width: 1280, height: 900 } });
  // The panel asks AniList for the cast from the browser. Answer for it here, so the test needs no outside network.
  const kanade = 'https://s4.anilist.co/file/anilistcdn/character/medium/e2e-kanade.png';
  await context.route('https://api.ani.zip/**', (route) =>
    route.fulfill({ json: { episodes: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, { title: { en: `My Song ${i + 1}` } }])) } }),
  );
  await context.route('https://graphql.anilist.co/**', (route) =>
    route.fulfill({
      json: {
        data: {
          Media: {
            characters: {
              pageInfo: { hasNextPage: false },
              nodes: [
                { name: { full: 'Yuzuru Otonashi', native: null, alternative: [] }, image: { medium: null } },
                { name: { full: 'Kanade Tachibana', native: null, alternative: ['Tenshi'] }, image: { medium: kanade } },
              ],
            },
          },
        },
      },
    }),
  );
  const page = await context.newPage();
  const stored = async () =>
    Object.values((await (await request.get('/api/annotations')).json()).annotations) as {
      review: string | null;
      topOrder: number | null;
      favoriteCharacter: string | null;
      favoriteCharacterImage: string | null;
    }[];
  await page.goto('/admin/');
  await expect(page.locator('#adm-user')).toHaveText('Signed in as e2e-admin');

  // Notes and scores
  await page.locator('#adm-search').fill('angel beats');
  const row = page.locator('.adm-row:visible');
  await expect(row).toHaveCount(1);
  await row.locator('.adm-row__head').click();
  const save = row.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();

  await row.locator('[name="refinedScore"]').fill('88');
  await expect(row.locator('[data-preview] .tier__num')).toHaveText('88'); // live preview before saving
  await expect(row.locator('.adm-status')).toHaveText('Unsaved changes');
  await row.locator('[name="tags"]').fill('made me cry');
  await row.locator('[name="tags"]').press('Enter');
  await row.locator('[name="tags"]').fill('rewatchable');
  await row.locator('[name="tags"]').press('Enter');
  await expect(row.locator('[data-tags] li')).toHaveCount(2);
  // The cast is offered to pick from; a typed first name finds the same character and its picture.
  await expect(row.locator('[data-cast] .adm-pill')).toHaveCount(2);
  await row.locator('[name="favoriteCharacter"]').fill('Kanade');
  await expect(row.locator('[data-avatar]')).toBeVisible();
  await row.locator('[data-cast] .adm-pill', { hasText: 'Kanade Tachibana' }).click();
  await expect(row.locator('[name="favoriteCharacter"]')).toHaveValue('Kanade Tachibana');
  // The best episode: picked from the list of names, or typed; the name follows the number unless it is my own.
  const [episode, episodeName, episodeList] = ['[name="bestEpisode"]', '[name="bestEpisodeTitle"]', '[data-episode-list]'].map((l) => row.locator(l));
  await expect(episodeList!.locator('option')).toHaveCount(14);
  await episodeList!.selectOption('5');
  await expect(episode!).toHaveValue('5');
  await expect(episodeName!).toHaveValue('My Song 5');
  await episode!.fill('99');
  await expect(row.locator('.adm-status')).toHaveText('The best episode must be a whole number from 1 to 13.');
  await expect(save).toBeDisabled();
  await episodeName!.fill('Mine');
  await episode!.fill('');
  await expect(row.locator('.adm-status')).toHaveText('Give the number of the best episode, too.');
  await episode!.fill('4');
  await expect(episodeName!).toHaveValue('Mine');
  await episodeName!.fill('');
  await episode!.fill('3');
  await expect(episodeName!).toHaveValue('My Song 3');
  await expect(episodeList!).toHaveValue('3');
  // Scores for both; another episode starts without one.
  const characterScore = row.locator('[name="favoriteCharacterScore"]');
  const episodeScore = row.locator('[name="bestEpisodeScore"]');
  await characterScore.fill('97');
  await expect(row.locator('[data-rate="character"] .tier__num')).toHaveText('97');
  await episodeScore.fill('101');
  await expect(row.locator('.adm-status')).toHaveText('The score must be a whole number from 1 to 100.');
  await expect(save).toBeDisabled();
  await episodeScore.fill('80');
  await episodeList!.selectOption('4');
  await expect(episodeScore).toHaveValue('');
  await episodeList!.selectOption('3');
  await episodeScore.fill('92');
  await row.locator('[data-episode]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/admin-episode.png' });
  await row.locator('[name="review"]').fill('Admin e2e review.');
  // The honorable mention is a single checkbox; the preview shows the words straight away.
  await row.locator('[data-highlight]').check();
  await expect(row.locator('[data-preview] .mention')).toBeVisible();
  await save.click();
  await expect(row.locator('.adm-status')).toHaveText('Saved.');
  await expect(row.locator('.adm-row__marks')).toContainText('✧ honorable mention');
  expect((await stored()).find((a) => a.favoriteCharacter === 'Kanade Tachibana')?.favoriteCharacterImage).toBe(kanade);
  await expect(save).toBeDisabled();
  await expect(row.locator('.adm-row__marks .tier__num')).toHaveText('88');
  await expect(row.locator('.adm-row__marks')).toContainText('own score');
  await expect(row.locator('.adm-row__marks')).toContainText('best: ep 3 · 92');
  await expect(row.locator('.adm-row__marks')).toContainText('Kanade Tachibana · 97');
  // "Picks to score" lists what has a character or an episode but no score for it; a row being edited stays until closed.
  await expect(page.locator('#adm-unscored-count')).toHaveText('(0)');
  await characterScore.fill('');
  await save.click();
  await expect(page.locator('#adm-unscored-count')).toHaveText('(1)');
  await page.locator('#adm-unscored').check();
  await expect(row).toHaveCount(1);
  await characterScore.fill('97');
  await save.click();
  await expect(row.locator('.adm-status')).toHaveText('Saved.');
  await expect(page.locator('#adm-unscored-count')).toHaveText('(0)');
  await row.locator('.adm-row__head').click();
  await expect(row).toHaveCount(0);
  await page.locator('#adm-unscored').uncheck();
  await row.locator('.adm-row__head').click();
  // The public page shows it on the row and in the details panel.
  const visitor = await context.newPage();
  await visitor.goto('/?q=angel+beats');
  await expect(visitor.locator('#anime-list .fav--ep')).toContainText('Ep 3');
  await expect(visitor.locator('#anime-list .fav--ep .fav__name')).toHaveText('My Song 3');
  await visitor.locator('#anime-list .item__title').first().click();
  await expect(visitor.locator('#details .ep-tile__num')).toHaveText('3');
  await expect(visitor.locator('#details .details__picks')).toContainText('Kanade Tachibana');
  await expect(visitor.locator('#details .details__picks')).toContainText('My Song 3');
  await visitor.keyboard.press('Escape');
  // Both sections rank them; each opens the title.
  await expect(visitor.locator('#characters-note')).toHaveText('1 character, all ranked');
  await expect(visitor.locator('#chars .cc')).toContainText('Kanade Tachibana');
  await expect(visitor.locator('#chars .cc .tier__num')).toHaveText('97');
  await expect(visitor.locator('#eps .ep')).toContainText('My Song 3');
  await visitor.locator('#eps .ep__name').click();
  await expect(visitor.locator('#details .ep-tile__num')).toHaveText('3');
  await visitor.close();
  await expect(row.locator('.adm-row__marks')).toContainText('2 tags');
  await expect(row.locator('.adm-row__marks')).toContainText('review');
  await page.screenshot({ path: 'test-results/admin.png' });
  expect((await stored()).some((a) => a.review === 'Admin e2e review.')).toBe(true);

  // An out-of-range score is refused by the script too, not only by the input's own max attribute.
  await row.locator('[name="refinedScore"]').evaluate((el: HTMLInputElement) => el.removeAttribute('max'));
  await row.locator('[name="refinedScore"]').fill('140');
  await expect(row.locator('.adm-status')).toContainText('must be a whole number');
  await row.getByRole('button', { name: 'Discard changes' }).click();
  await expect(row.locator('[name="refinedScore"]')).toHaveValue('88');

  // Removing everything takes two clicks.
  await row.locator('[data-clear]').click();
  await expect(row.locator('[data-clear]')).toHaveText('Click again to remove');
  await row.locator('[data-clear]').click();
  await expect(row.locator('.adm-status')).toHaveText('Removed.');
  expect((await stored()).some((a) => a.review === 'Admin e2e review.')).toBe(false);

  // Top 10 order
  await page.locator('.adm-tabs [data-panel="top"]').click();
  const topRows = page.locator('#top-groups .top-row');
  expect(await topRows.count()).toBeGreaterThanOrEqual(10);
  const titleAt = (n: number) => topRows.nth(n).locator('.top-row__title').innerText();
  const [one, two] = [await titleAt(0), await titleAt(1)];
  await expect(page.locator('#top-save')).toBeDisabled();
  await topRows.nth(0).getByRole('button', { name: /down$/ }).click();
  expect(await titleAt(0)).toBe(two);
  expect(await titleAt(1)).toBe(one);
  await page.screenshot({ path: 'test-results/admin-top.png' });
  await page.locator('#top-save').click();
  await expect(page.locator('#top-status')).toHaveText('Order saved.');
  expect((await stored()).filter((a) => a.topOrder !== null).length).toBeGreaterThan(1);

  // The public page follows the saved order.
  const publicPage = await context.newPage();
  await publicPage.goto('/');
  await expect(publicPage.locator('#top-list .top-item__title').first()).toHaveText(two, { useInnerText: true });
  await publicPage.close();

  await page.locator('#top-reset').click();
  await expect(page.locator('#top-status')).toHaveText('Back to automatic order.');
  expect((await stored()).filter((a) => a.topOrder !== null)).toHaveLength(0);
  expect(await titleAt(0)).toBe(one);
  await context.close();
});

test('a save based on outdated notes is refused, and the newer notes stay', async ({ request }) => {
  const headers = { Origin: origin, Cookie: await sessionCookie(E2E.adminGithubId) };
  const at = (n: number) => `/api/annotations/${encodeURIComponent(`mal:99999920${n}`)}`;
  const put = (n: number, data: object) => request.put(at(n), { data, headers });
  const stored = async (n: number) => (await (await request.get('/api/annotations')).json()).annotations[`mal:99999920${n}`];
  try {
    const first = (await (await put(1, { review: 'First.', favoriteCharacter: 'Old Tab', baseUpdatedAt: null })).json()).annotation;
    // Two tabs worked from the same notes: the second save would wipe what the first one wrote.
    expect((await put(1, { review: 'Newer.', favoriteCharacter: 'Old Tab', baseUpdatedAt: first.updatedAt })).status()).toBe(200);
    const late = await put(1, { refinedScore: 50, baseUpdatedAt: first.updatedAt });
    expect(late.status()).toBe(409);
    expect((await late.json()).current).toMatchObject({ review: 'Newer.', refinedScore: null });
    expect(await stored(1)).toMatchObject({ review: 'Newer.', refinedScore: null });
    // Notes that appeared, or went away, since the page was opened count as changed, too.
    expect((await put(1, { refinedScore: 50, baseUpdatedAt: null })).status()).toBe(409);
    expect((await put(3, { refinedScore: 50, baseUpdatedAt: first.updatedAt })).status()).toBe(409);
    expect(await stored(3)).toBeUndefined();
    // A character's score reaches the other title, which is then a new version there as well.
    const other = await (await put(2, { favoriteCharacter: 'Old Tab', favoriteCharacterScore: 90, baseUpdatedAt: null })).json();
    expect(other.also).toEqual(['mal:999999201']);
    expect(await stored(1)).toMatchObject({ favoriteCharacterScore: 90, updatedAt: other.annotation.updatedAt });
  } finally {
    for (const n of [1, 2, 3]) await request.delete(at(n), { headers });
  }
});

test('the panel keeps notes safe: not loaded, changed in another tab, not saved yet', async ({ browser, request }) => {
  const cookie = await sessionCookie(E2E.adminGithubId);
  const headers = { Origin: origin, Cookie: cookie };
  const context = await browser.newContext({ extraHTTPHeaders: { Cookie: cookie }, viewport: { width: 1280, height: 900 } });
  await context.route(/graphql\.anilist\.co|api\.ani\.zip/, (route) => route.abort());
  const data = await (await request.get('/data.json')).json();
  const target = data.items.find((i: { title: string }) => i.title === 'Angel Beats!');
  const targetUrl = `/api/annotations/${encodeURIComponent(target.key)}`;
  const stored = async () => (await (await request.get('/api/annotations')).json()).annotations[target.key];
  const page = await context.newPage();
  const row = page.locator('.adm-row:visible');
  const save = row.getByRole('button', { name: 'Save', exact: true });
  const open = async () => {
    await page.goto('/admin/');
    await expect(page.locator('#adm-user')).toHaveText('Signed in as e2e-admin');
    await page.locator('#adm-search').fill('angel beats');
    await expect(row).toHaveCount(1);
    await row.locator('.adm-row__head').click();
  };
  try {
    await request.put(targetUrl, { data: { review: 'Worth keeping.' }, headers });

    // The notes cannot be loaded: nothing can be saved over them.
    await page.route('**/api/annotations', (route) => route.fulfill({ status: 500, json: { error: 'down' } }));
    await open();
    await expect(page.locator('#adm-banner')).toContainText('Your notes could not be loaded');
    await row.locator('[name="refinedScore"]').fill('77');
    await expect(save).toBeDisabled();
    await page.unroute('**/api/annotations');

    // Leaving with an unsaved change asks first.
    const asked = page.waitForEvent('dialog').then(async (d) => {
      expect(d.type()).toBe('beforeunload');
      await d.accept();
    });
    await Promise.all([asked, page.reload()]);

    // Another tab saves in the meantime.
    await open();
    await expect(row.locator('[name="review"]')).toHaveValue('Worth keeping.');
    await saveOver(request, targetUrl, { review: 'Newer.' }, headers);
    await row.locator('[name="refinedScore"]').fill('77');
    await save.click();
    await expect(row.locator('.adm-status')).toContainText('changed in another tab');
    expect(await stored()).toMatchObject({ review: 'Newer.', refinedScore: null });
    await row.getByRole('button', { name: 'Discard changes' }).click();
    await expect(row.locator('[name="review"]')).toHaveValue('Newer.');
    await row.locator('[name="refinedScore"]').fill('77');
    await save.click();
    await expect(row.locator('.adm-status')).toHaveText('Saved.');
    expect(await stored()).toMatchObject({ review: 'Newer.', refinedScore: 77 });
  } finally {
    await request.delete(targetUrl, { headers });
    await context.close();
  }
});

test('a session in use is prolonged when the panel asks who is signed in', async ({ request }) => {
  const me = async (daysAgo: number) => {
    const token = await signSession(newSessionPayload(E2E.adminGithubId, 'e2e-admin', Date.now() - daysAgo * 86_400_000), E2E.sessionSecret);
    const res = await request.get('/api/auth/me', { headers: { Cookie: `${SESSION_COOKIE}=${token}` } });
    return { ...(await res.json()), cookie: res.headers()['set-cookie'] };
  };
  expect(await me(0)).toMatchObject({ authenticated: true, cookie: undefined });
  const used = await me(3);
  expect(used).toMatchObject({ authenticated: true });
  expect(used.cookie).toContain(`${SESSION_COOKIE}=`);
  expect(used.cookie).toContain('HttpOnly');
  expect(Number(/Max-Age=(\d+)/.exec(used.cookie)?.[1])).toBeGreaterThan(6.9 * 86_400);
  expect(await me(8)).toMatchObject({ authenticated: false, cookie: undefined });
});

test('what is typed during a save stays, and so does what a signed-out panel could not save', async ({ browser, request }) => {
  const { headers, context, page, row, find, stored } = await panel(browser, request, 'Angel Beats!');
  const save = row.getByRole('button', { name: 'Save', exact: true });
  const status = row.locator('.adm-status');
  const review = row.locator('[name="review"]');
  try {
    await find('angel beats');
    await row.locator('.adm-row__head').click();
    let letGo = () => {};
    const held = new Promise<void>((ok) => (letGo = ok));
    await page.route('**/api/annotations/*', async (route) => {
      await held;
      await route.continue();
    });
    await review.fill('First sentence.');
    await save.click();
    await expect(status).toHaveText('Saving…');
    await review.fill('First sentence. Second sentence.');
    await expect(save).toBeDisabled();
    letGo();
    await expect(status).toHaveText('Saved. What you typed since then is not saved yet.');
    await expect(review).toHaveValue('First sentence. Second sentence.');
    expect((await stored()).review).toBe('First sentence.');
    await save.click();
    await expect(status).toHaveText('Saved.');
    expect((await stored()).review).toBe('First sentence. Second sentence.');

    // The session ends while the panel is open.
    await page.unroute('**/api/annotations/*');
    await page.route('**/api/annotations/*', (route) => route.fulfill({ status: 401, json: { error: 'Not signed in.' } }));
    await review.fill('Third sentence.');
    await save.click();
    await expect(status).toContainText('you are signed out');
    const link = status.getByRole('link', { name: 'Sign in in a new tab' });
    await expect(link).toHaveAttribute('href', '/api/auth/login');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(review).toHaveValue('Third sentence.');
    await page.unroute('**/api/annotations/*');
    await save.click();
    await expect(status).toHaveText('Saved.');
    expect((await stored()).review).toBe('Third sentence.');
  } finally {
    await request.delete(await urlOf(request, 'Angel Beats!'), { headers });
    await context.close();
  }
});

test('"To check" also names picks and scores that do not fit', async ({ browser, request }) => {
  const { headers, context, page, row, find } = await panel(browser, request, 'Angel Beats!');
  const target = await urlOf(request, 'Angel Beats!');
  try {
    await request.put(target, { data: { bestEpisode: 13, favoriteCharacter: '62' }, headers });
    await find('angel beats');
    await page.locator('#adm-tocheck').check();
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('character is “62”');
    await expect(row).not.toContainText('best episode is');
    await saveOver(request, target, { bestEpisode: 13, progress: { status: 'On Hold', watched: 6, baseStatus: 'Completed', baseWatched: 13 } }, headers);
    await find('angel beats');
    await page.locator('#adm-tocheck').check();
    await expect(row).toContainText('best episode is 13, watched 6');
    await expect(row).not.toContainText('character is');
  } finally {
    await request.delete(target, { headers });
    await context.close();
  }
});

test('the status of several titles changes at once, and back', async ({ browser, request }) => {
  const names = ['Angel Beats!', 'Charlotte'];
  const { headers, context, page, row, find } = await panel(browser, request, names[0]!);
  const targets = await Promise.all(names.map((name) => urlOf(request, name)));
  const notes = async () => {
    const all = (await (await request.get('/api/annotations')).json()).annotations;
    return targets.map((t) => all[decodeURIComponent(t.split('/').pop()!)]?.progress ?? null);
  };
  const status = page.locator('#bulk-status');
  try {
    await request.put(targets[0]!, { data: { review: 'Stays.' }, headers });
    await find('');
    await expect(page.locator('.adm-row__tick').first()).toBeHidden();
    await page.locator('#bulk-toggle').click();
    for (const name of names) {
      await page.locator('#adm-search').fill(name);
      await row.filter({ has: page.locator('.adm-row__title', { hasText: new RegExp(`^${name}$`) }) }).locator('.adm-row__head').click();
    }
    // The first tick stays although the search now hides its row.
    await expect(page.locator('#bulk-count')).toHaveText('2 selected (1 not shown now)');
    await expect(page.locator('.adm-form:visible')).toHaveCount(0);
    await expect(page.locator('#bulk-apply')).toBeDisabled();

    // Every episode is watched, so the page would show them as Completed whatever I pick.
    await page.locator('#bulk-to').selectOption('On Hold');
    await page.locator('#bulk-apply').click();
    await expect(status).toHaveText('Nothing to change. 2 titles with every episode watched stay Completed.');
    await page.locator('#bulk-to').selectOption('Plan to Watch');
    await page.locator('#bulk-apply').click();
    await expect(status).toHaveText('2 titles changed to Plan to Watch.');
    expect(await notes()).toEqual([expect.objectContaining({ status: 'Plan to Watch', watched: 0 }), expect.objectContaining({ status: 'Plan to Watch', watched: 0 })]);
    await expect(page.locator('#bulk-count')).toHaveText('0 selected');
    await expect(row.first()).toContainText('Plan to Watch');

    await page.locator('#bulk-undo').click();
    await expect(status).toHaveText('2 titles put back.');
    await expect(page.locator('#bulk-undo')).toBeHidden();
    expect(await notes()).toEqual([null, null]);
    expect((await (await request.get('/api/annotations')).json()).annotations[decodeURIComponent(targets[0]!.split('/').pop()!)].review).toBe('Stays.');

    // Select all of what a search shows; the bar goes away with the mode.
    await page.locator('#adm-search').fill('charlotte');
    await page.locator('#bulk-all').click();
    await expect(page.locator('#bulk-count')).toHaveText(`${await row.count()} selected`);
    await page.locator('#bulk-toggle').click();
    await expect(page.locator('#bulk-bar')).toBeHidden();
    await expect(page.locator('.adm-row__tick').first()).toBeHidden();
  } finally {
    await Promise.all(targets.map((t) => request.delete(t, { headers })));
    await context.close();
  }
});

test('"+1" adds an episode straight from the list, several clicks at once, and takes them back', async ({ browser, request }) => {
  const data = await (await request.get('/data.json')).json();
  type Item = { key: string; title: string; status: string; watched: number; total: number | null };
  const free = (i: Item) => data.items.filter((o: Item) => o.title.includes(i.title)).length === 1;
  const show: Item = data.items.find((i: Item) => i.status === 'Watching' && i.watched > 1 && (i.total ?? 0) - i.watched > 3 && free(i));
  const planned: Item = data.items.find((i: Item) => i.status === 'Plan to Watch' && (i.total ?? 0) > 1 && free(i));
  const { headers, context, page, row, find, stored } = await panel(browser, request, show.title);
  const saves: string[] = [];
  page.on('request', (r) => r.method() === 'PUT' && saves.push(r.url()));
  const count = row.locator('.adm-ep__n');
  const [plus, undo] = [row.locator('.adm-ep__plus'), row.locator('[data-ep="undo"]')];
  const at = (n: number, i = show) => `${n} / ${i.total}`;
  try {
    await request.put(await urlOf(request, show.title), { data: { review: 'Stays.' }, headers });
    await find(show.title);
    await expect(count).toHaveText(at(show.watched));
    await expect(undo).toBeHidden();

    // Three clicks show at once and are one save; the notes around them stay.
    for (let i = 0; i < 3; i++) await plus.click();
    await expect(count).toHaveText(at(show.watched + 3));
    await expect(undo).toHaveText('Undo +3');
    await expect.poll(async () => (await stored())?.progress?.watched).toBe(show.watched + 3);
    expect(saves).toHaveLength(1);
    expect((await stored()).review).toBe('Stays.');
    // The row stays closed, and its editor starts from the new number.
    await expect(page.locator('.adm-form:visible')).toHaveCount(0);
    await row.locator('.adm-row__head').click();
    await expect(row.locator('[name="watched"]')).toHaveValue(String(show.watched + 3));

    await undo.click();
    await expect(count).toHaveText(at(show.watched));
    await expect.poll(async () => (await stored())?.progress).toBeNull();
    await expect(row.locator('[name="watched"]')).toHaveValue(String(show.watched));
    await expect(undo).toBeHidden();

    // Seen to the end: Completed, with nothing more to add. The first episode of a planned title starts it.
    for (let i = show.watched; i < show.total!; i++) await plus.click();
    await expect(plus).toBeHidden();
    await expect(row.locator('.adm-row__meta')).toContainText('Completed');
    await undo.click();
    await expect(row.locator('.adm-row__meta')).toContainText('Watching');
    await page.locator('#adm-search').fill(planned.title);
    await expect(row).toHaveCount(1);
    await plus.click();
    await expect(row.locator('.adm-row__meta')).toContainText('Watching');
    await expect(count).toHaveText(at(planned.watched + 1, planned));

    // Not saved: said in the row, and the number goes back to what is stored.
    await context.route('**/api/annotations/*', (route) => route.fulfill({ status: 500, json: { error: 'no luck' } }));
    await plus.click();
    await expect(row.locator('.adm-row__problem')).toHaveText('Not saved: no luck');
    await expect(count).toHaveText(at(planned.watched + 1, planned));
  } finally {
    await Promise.all([show, planned].map(async (i) => request.delete(await urlOf(request, i.title), { headers })));
    await context.close();
  }
});

test('characters and episodes can be scored from one list', async ({ browser, request }) => {
  const cookie = await sessionCookie(E2E.adminGithubId);
  const headers = { Origin: origin, Cookie: cookie };
  const data = await (await request.get('/data.json')).json();
  const [a, b, c] = data.items.filter((i: { total: number | null }) => (i.total ?? 0) > 3);
  const urlOf = (i: { key: string }) => `/api/annotations/${encodeURIComponent(i.key)}`;
  const stored = async (i: { key: string }) => (await (await request.get('/api/annotations')).json()).annotations[i.key];
  const context = await browser.newContext({ extraHTTPHeaders: { Cookie: cookie }, viewport: { width: 1280, height: 900 } });
  try {
    await request.put(urlOf(a), { data: { favoriteCharacter: 'Shared Hero', bestEpisode: 2, bestEpisodeTitle: 'The Turn' }, headers });
    await request.put(urlOf(b), { data: { favoriteCharacter: 'shared hero', review: 'Kept.' }, headers });
    await request.put(urlOf(c), { data: { favoriteCharacter: 'Known', favoriteCharacterScore: 80 }, headers });
    const page = await context.newPage();
    await page.goto('/admin/');
    await expect(page.locator('#adm-user')).toHaveText('Signed in as e2e-admin');
    await page.locator('.adm-tabs [data-panel="picks"]').click();
    const rows = page.locator('#pk-list .pk-row');
    await expect(page.locator('#pk-count')).toHaveText('1 of 2 scored');
    await expect(rows).toHaveCount(1); // the scored one is behind the checkbox
    await expect(rows).toContainText('+1 more');
    await rows.locator('input[type="number"]').fill('101');
    await expect(page.locator('#pk-save')).toBeDisabled();
    await rows.locator('input[type="number"]').fill('95');
    await expect(rows.locator('.tier__num')).toHaveText('95');
    await page.locator('[data-pick-kind="episode"]').click();
    await expect(rows).toContainText('The Turn');
    await rows.locator('input[type="range"]').fill('88');
    await expect(page.locator('#pk-save')).toHaveText('Save 2 scores');
    await page.screenshot({ path: 'test-results/admin-picks.png' });
    await page.locator('#pk-save').click();
    await expect(page.locator('#pk-status')).toHaveText('2 scores saved.');
    await expect(page.locator('#pk-none')).toContainText('Every best episode has a score');
    expect(await stored(a)).toMatchObject({ favoriteCharacterScore: 95, bestEpisodeScore: 88, bestEpisodeTitle: 'The Turn' });
    expect(await stored(b)).toMatchObject({ favoriteCharacterScore: 95, review: 'Kept.' });
    await page.locator('[data-pick-kind="character"]').click();
    await page.locator('#pk-open').uncheck();
    await expect(rows).toHaveCount(2);
    await page.locator('#pk-search').fill('known');
    await expect(rows).toHaveCount(1);
    // On a small phone nothing sticks out to the side, in either list.
    await page.setViewportSize({ width: 320, height: 700 });
    for (const tab of ['picks', 'notes']) {
      await page.locator(`.adm-tabs [data-panel="${tab}"]`).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), tab).toBe(320);
    }
  } finally {
    for (const i of [a, b, c]) await request.delete(urlOf(i), { headers });
    await context.close();
  }
});

test('"no score" is stored, keeps my score, and the page shows the title without one', async ({ request, page }) => {
  const headers = { Origin: origin, Cookie: await sessionCookie(E2E.adminGithubId) };
  const data = await (await request.get('/data.json')).json();
  const target = data.items.find((i: { status: string; score: number | null }) => i.status === 'Dropped' && i.score !== null);
  const targetUrl = `/api/annotations/${encodeURIComponent(target.key)}`;
  try {
    const saved = await request.put(targetUrl, { data: { refinedScore: 88, noScore: true }, headers });
    expect((await saved.json()).annotation).toMatchObject({ refinedScore: 88, noScore: true });
    expect((await (await request.get('/api/annotations')).json()).annotations[target.key]).toMatchObject({ refinedScore: 88, noScore: true });
    await page.goto('/?status=dropped');
    const row = page.locator(`#anime-list .item[data-key="${target.key}"]`);
    await expect(row).toBeVisible();
    await expect(row.locator('.tier--none')).toHaveText('Not rated');
  } finally {
    await request.delete(targetUrl, { headers });
  }
});

test('a character has one score in every title they are picked for', async ({ request }) => {
  const headers = { Origin: origin, Cookie: await sessionCookie(E2E.adminGithubId) };
  const at = (n: number) => `/api/annotations/${encodeURIComponent(`mal:99999910${n}`)}`;
  const put = (n: number, data: object) => saveOver(request, at(n), data, headers);
  const scores = async () => {
    const all = (await (await request.get('/api/annotations')).json()).annotations;
    return [1, 2, 3].map((n) => all[`mal:99999910${n}`]?.favoriteCharacterScore);
  };
  try {
    await put(1, { favoriteCharacter: 'Shared  Hero', favoriteCharacterScore: 70 });
    await put(2, { favoriteCharacter: 'shared hero', favoriteCharacterScore: 95, review: 'Kept.' });
    await put(3, { favoriteCharacter: 'Someone Else', favoriteCharacterScore: 50 });
    expect(await scores()).toEqual([95, 95, 50]);
    await put(1, { favoriteCharacter: 'Shared Hero', favoriteCharacterScore: null });
    expect(await scores()).toEqual([null, null, 50]);
    // Dropping the character from one title leaves the others alone.
    await put(1, { favoriteCharacter: 'Shared Hero', favoriteCharacterScore: 88 });
    await put(1, { review: 'No character now.' });
    expect(await scores()).toEqual([null, 88, 50]);
  } finally {
    for (const n of [1, 2, 3]) await request.delete(at(n), { headers });
  }
});
