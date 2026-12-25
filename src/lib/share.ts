/**
 * The address to share for one title: a small static page (src/pages/a/[id].astro) that tells
 * Discord and others the title, my score and the cover, and sends a visitor on to the list with
 * the title's panel open. The page is as fresh as the last build.
 */
export function shareId(key: string): string | null {
  if (key.startsWith('mal:')) return key.slice(4);
  // A letter first, so a slug that is only a number cannot be taken for a MAL id.
  if (key.startsWith('oa:')) return `oa-${key.slice(3)}`;
  return null;
}

export function sharePath(key: string): string | null {
  const id = shareId(key);
  return id && `/a/${encodeURIComponent(id)}/`;
}
