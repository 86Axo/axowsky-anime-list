import { listAnnotations } from '../../../server/annotations';
import type { Env } from '../../../server/auth';
import { publicRead } from '../../../server/public-read';

/** Public, read-only: every annotation, keyed by `mal:<id>` / `oa:<slug>`. */
export const onRequestGet: PagesFunction<Env> = ({ request, env }) =>
  publicRead(request, env, '/api/annotations', async () => ({ annotations: await listAnnotations(env.DB) }));
