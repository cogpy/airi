/** Salience an ordinary remark is remembered with. Matches the default of the initiative store. */
const ORDINARY_SALIENCE = 0.6

/** Salience of a remark on a subject that was a complete surprise. */
const SURPRISING_SALIENCE = 0.95

/**
 * The salience a remark is remembered with, given how surprising its subject
 * was, `0` to `1`. A surprise is remembered more firmly, so she is more
 * likely to come back to it in a lull.
 *
 * @example
 * salienceWithSurprise(0)
 * // => 0.6
 * salienceWithSurprise(1)
 * // => 0.95
 */
export function salienceWithSurprise(surprise: number): number {
  const share = Number.isFinite(surprise) ? Math.min(1, Math.max(0, surprise)) : 0
  return ORDINARY_SALIENCE + (SURPRISING_SALIENCE - ORDINARY_SALIENCE) * share
}
