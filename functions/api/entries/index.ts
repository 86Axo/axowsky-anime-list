import type { Env } from '../../../server/auth';
import { listEntries } from '../../../server/entries';
import { publicRead } from '../../../server/public-read';

/** Public, read-only: the titles I added by hand. */
export const onRequestGet: PagesFunction<Env> = ({ request, env }) =>
  publicRead(request, env, '/api/entries', async () => ({ entries: await listEntries(env.DB) }));
