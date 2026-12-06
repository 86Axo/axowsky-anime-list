/**
 * Rating system: the single place to edit thresholds, labels and tier names.
 *
 * A final score is 1–100. It is my refined score when I set one, otherwise my
 * OglądajAnime score (1–10) × SCORE_MULTIPLIER.
 *
 * Tiers are checked top to bottom; the first whose `min` is ≤ the score wins.
 * Tier colors live in src/styles/tokens.css as `--tier-<id>-*` custom properties.
 */
export const SCORE_MULTIPLIER = 10;

export interface Tier {
  /** CSS-safe id, used for `--tier-<id>-*` variables and the tier filter. */
  id: string;
  /** Badge text. */
  name: string;
  /** Lowest score (inclusive) that still lands in this tier. */
  min: number;
  label: string;
}

// One rule for the whole scale. I rate strictly (50 already means "OK"), so the bottom gets
// as much detail as the middle:
//   - from 30 to 89 every letter is split into a high half (+) and a low half, 5 points each;
//   - S (90–94) and S+ (95–100) above that, with 100 marked as "Perfect" on its own;
//   - below 30 there are three more steps down: F− (20–29), Z (10–19) and Z− (1–9).
// Colors run along the scale from magenta-violet (S+) and violet (S) through blue, green, yellow and orange to red (F−),
// then into ever darker reds for Z and Z−.
export const TIERS: readonly Tier[] = [
  { id: 'sp', name: 'S+', min: 95, label: 'Masterpiece' },
  { id: 's', name: 'S', min: 90, label: 'Exceptional' },
  { id: 'ap', name: 'A+', min: 85, label: 'Excellent' },
  { id: 'a', name: 'A', min: 80, label: 'Great' },
  { id: 'bp', name: 'B+', min: 75, label: 'Very good' },
  { id: 'b', name: 'B', min: 70, label: 'Good' },
  { id: 'cp', name: 'C+', min: 65, label: 'Enjoyable' },
  { id: 'c', name: 'C', min: 60, label: 'Decent' },
  { id: 'dp', name: 'D+', min: 55, label: 'Fine' },
  { id: 'd', name: 'D', min: 50, label: 'OK' },
  { id: 'ep', name: 'E+', min: 45, label: 'Mixed' },
  { id: 'e', name: 'E', min: 40, label: 'Weak' },
  { id: 'fp', name: 'F+', min: 35, label: 'Poor' },
  { id: 'f', name: 'F', min: 30, label: 'Bad' },
  { id: 'fm', name: 'F−', min: 20, label: 'Awful' },
  { id: 'z', name: 'Z', min: 10, label: 'Garbage' },
  { id: 'zm', name: 'Z−', min: 1, label: 'Unwatchable' },
];

/** The top tier (S+, 95–100) gets a small mark of its own on the page. */
export const TOP_TIER_ID = 'sp';

/** A perfect score outshines the rest of the top tier: its own label and a stronger look. */
export const PERFECT_SCORE = 100;
export const PERFECT_LABEL = 'Perfect';

/** OA score (1–10) → 1–100. */
export function convertScore(oaScore: number | null): number | null {
  if (oaScore === null || !Number.isFinite(oaScore)) return null;
  return clampScore(Math.round(oaScore * SCORE_MULTIPLIER));
}

/** Refined score wins over the converted OA score. */
export function finalScore(oaScore: number | null, refined: number | null | undefined): number | null {
  if (typeof refined === 'number' && Number.isFinite(refined)) return clampScore(Math.round(refined));
  return convertScore(oaScore);
}

export function tierFor(score: number | null): Tier | null {
  if (score === null || !Number.isFinite(score) || score < 1) return null;
  return TIERS.find((t) => score >= t.min) ?? null;
}

export function tierById(id: string): Tier | null {
  return TIERS.find((t) => t.id === id) ?? null;
}

function clampScore(n: number): number {
  return Math.min(100, Math.max(1, n));
}
