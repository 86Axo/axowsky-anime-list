import { authenticate, json, type Env } from './auth';

/**
 * The two public lists (my notes, my hand-added titles) for everyone who opens the page.
 *
 * Each read goes through the whole table, and the free plan has a daily limit of rows. So the
 * answer is kept for a minute in Cloudflare's cache, and however many visitors ask, the database is
 * read about once a minute in each place. Signed in, I always get the database itself.
 */
const KEPT_SECONDS = 60;

/** One fixed address per list, so that `?x=1` and the like cannot get around the cache. */
const keyOf = (request: Request, path: string): Request => new Request(new URL(path, new URL(request.url).origin));

export async function publicRead(request: Request, env: Env, path: string, read: () => Promise<object>): Promise<Response> {
  if (await authenticate(request, env)) return json(await read());
  const key = keyOf(request, path);
  const kept = await caches.default.match(key);
  if (kept) return kept;
  const res = json(await read(), 200, { 'Cache-Control': `public, max-age=${KEPT_SECONDS}` });
  await caches.default.put(key, res.clone());
  return res;
}

/** After a change the next visitor gets the new list (elsewhere in the world within a minute). */
export const forgetRead = (request: Request, path: string): Promise<boolean> => caches.default.delete(keyOf(request, path));
