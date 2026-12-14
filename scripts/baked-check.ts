/**
 * Says whether the live site needs a rebuild because my notes or hand-added titles changed since
 * it was built. Three GETs to my own site; writes `stale=true|false` for GitHub Actions.
 *
 *   npx tsx scripts/baked-check.ts
 *
 * If the site cannot be read, it answers false: the next run tries again.
 */
import { appendFileSync } from 'node:fs';
import { SITE } from '../src/config/site';
import { bakedIsStale } from '../src/lib/baked';

async function get(path: string, field?: string): Promise<unknown> {
  const res = await fetch(new URL(path, SITE.url), { headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const body = (await res.json()) as Record<string, unknown>;
  if (field && !(field in body)) throw new Error(`${path}: no ${field}`);
  return field ? body[field] : body;
}

let stale = false;
try {
  const [baked, annotations, entries] = await Promise.all([get('/data.json'), get('/api/annotations', 'annotations'), get('/api/entries', 'entries')]);
  stale = bakedIsStale(baked as { annotations?: unknown; entries?: unknown }, { annotations, entries });
  console.log(stale ? 'Notes or hand-added titles changed since the last build: rebuilding.' : 'The live page is up to date.');
} catch (err) {
  console.warn(`Could not compare (${(err as Error).message}); trying again on the next run.`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `stale=${stale}\n`);
