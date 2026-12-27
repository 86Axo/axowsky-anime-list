/**
 * Deletes old deployments of the site. Each one stays online at an address of its own and reads the
 * same database with the code it had back then, so an old one would get around whatever was fixed since.
 * Runs at the end of the Deploy workflow; the newest ones are kept to go back to if a deploy goes wrong.
 *
 *   node scripts/prune-deployments.ts      (needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID)
 *
 * It uses no packages: they would see the token. A problem here is only a warning, never a failed deploy.
 */
import { pathToFileURL } from 'node:url';

const PROJECT = 'axo86';
const KEEP = 10;
const PER_PAGE = 25;

export interface Deployment {
  id: string;
  created_on: string;
}

/** Everything but the newest `keep` and the one that is live. */
export function toDelete(all: Deployment[], live: string, keep = KEEP): Deployment[] {
  return [...all].sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on)).slice(keep).filter((d) => d.id !== live);
}

async function api<T>(path: string, method = 'GET'): Promise<T> {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${PROJECT}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json()) as { success: boolean; result: T; errors?: { message: string }[] };
  if (!body.success) throw new Error(body.errors?.map((e) => e.message).join('; ') || `HTTP ${res.status}`);
  return body.result;
}

async function main(): Promise<void> {
  const live = (await api<{ canonical_deployment: { id: string } | null }>('')).canonical_deployment?.id;
  // Not knowing which one is live, nothing is deleted.
  if (!live) throw new Error('Cloudflare did not say which deployment is live');
  const all: Deployment[] = [];
  for (let page = 1; ; page++) {
    const some = await api<Deployment[]>(`/deployments?page=${page}&per_page=${PER_PAGE}`);
    all.push(...some);
    if (some.length < PER_PAGE) break;
  }
  const old = toDelete(all, live);
  let deleted = 0;
  for (const d of old) {
    try {
      await api(`/deployments/${d.id}`, 'DELETE');
      deleted++;
    } catch (err) {
      console.warn(`::warning::Deployment ${d.id} of ${d.created_on} is still there: ${(err as Error).message}`);
    }
  }
  console.log(`${all.length} deployments, ${deleted} of ${old.length} old ones deleted.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: Error) => console.warn(`::warning::Old deployments were not deleted: ${err.message}`));
}
