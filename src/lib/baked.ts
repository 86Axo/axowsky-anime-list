import { annotationsFingerprint, sanitizeAnnotationMap } from './annotations';
import { entriesFingerprint, keepCommunity, sanitizeEntries } from './entries';

/**
 * Whether the notes and hand-added titles built into the live page (its /data.json) differ from
 * the database. While they do, every visit first shows the built-in values and then swaps in the
 * fresh ones, so the site is rebuilt.
 */
export function bakedIsStale(
  baked: { annotations?: unknown; entries?: unknown },
  fresh: { annotations: unknown; entries: unknown },
): boolean {
  const bakedEntries = sanitizeEntries(baked.entries);
  return (
    annotationsFingerprint(sanitizeAnnotationMap(baked.annotations)) !== annotationsFingerprint(sanitizeAnnotationMap(fresh.annotations)) ||
    // Compared the way the page compares them: the database copy lacks the weekly community scores.
    entriesFingerprint(bakedEntries) !== entriesFingerprint(keepCommunity(sanitizeEntries(fresh.entries), bakedEntries))
  );
}
