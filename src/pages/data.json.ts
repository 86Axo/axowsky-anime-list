import type { APIRoute } from 'astro';
import community from '../../data/community.json';
import dataset from '../../data/anime.json';
import type { CommunityFile } from '../lib/community';
import { loadBakedAnnotations, loadBakedEntries } from '../lib/baked-annotations';
import { withCommunity } from '../lib/entries';
import { toListItems } from '../lib/model';
import type { AnimeEntry } from '../lib/types';

/**
 * Static file with the list data the browser needs for search, filters and sorting.
 * `items` is my OglądajAnime list; `entries` are titles I added by hand, merged in by the page;
 * `series` says which titles are seasons of one series, `airs` when the next episodes come out.
 */
export const GET: APIRoute = async () =>
  new Response(
    JSON.stringify({
      items: toListItems(dataset.entries as AnimeEntry[], community as CommunityFile),
      annotations: await loadBakedAnnotations(),
      entries: withCommunity(await loadBakedEntries(), community as CommunityFile),
      series: (community as CommunityFile).series ?? {},
      airs: (community as CommunityFile).airs ?? {},
    }),
    { headers: { 'Content-Type': 'application/json; charset=utf-8' } },
  );
