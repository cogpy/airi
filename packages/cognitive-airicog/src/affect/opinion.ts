/**
 * AiriCog Opinions
 *
 * Mood is how the character feels now, and it settles back within minutes.
 * An opinion is how she has come to feel about one subject. It forms from the
 * feelings she had each time the subject came up, and it stays.
 *
 * Each feeling moves the attitude part of the way toward its valence, so one
 * bad conversation does not undo many good ones. Confidence grows with the
 * number of times the subject came up, so a subject met once gives no opinion.
 *
 * Like the mood module, it does no storage and reads no clock.
 */

/** How the character feels about one subject. */
export interface Opinion {
  /** The subject, as a name she can say. */
  subject: string
  /** `-1` (dislikes) to `1` (likes). */
  attitude: number
  /** Weighted number of times the subject came up with a feeling. */
  exposure: number
  /** Epoch milliseconds of the last feeling about it. */
  at: number
}

export interface OpinionConfig {
  /**
   * Share of the distance to a new feeling that the attitude moves, `0` to `1`.
   * Raise it for a fickle character, lower it for a steady one.
   *
   * @default 0.3
   */
  learningRate: number
  /**
   * Exposure at which confidence reaches ~63%.
   *
   * @default 3
   */
  evidenceScale: number
  /**
   * Confidence below which an opinion is not held, `0` to `1`.
   *
   * @default 0.5
   */
  minConfidence: number
  /**
   * Strength of attitude below which an opinion is not held, `0` to `1`. A
   * subject she feels nothing much about has no opinion.
   *
   * @default 0.25
   */
  minAttitude: number
  /**
   * Most subjects kept. The ones met least, and longest ago, go first.
   *
   * @default 50
   */
  maxOpinions: number
}

export function createDefaultOpinionConfig(): OpinionConfig {
  return {
    learningRate: 0.3,
    evidenceScale: 3,
    minConfidence: 0.5,
    minAttitude: 0.25,
    maxOpinions: 50,
  }
}

function clampSigned(value: number): number {
  return Math.min(1, Math.max(-1, value))
}

/**
 * Records a feeling of `valence`, `-1` to `1`, about `subject` at `at`.
 * Returns the new list. A blank subject or a non-finite valence changes nothing.
 */
export function noteFeeling(
  opinions: readonly Opinion[],
  subject: string,
  valence: number,
  at: number,
  config: Partial<OpinionConfig> = {},
): Opinion[] {
  const resolved = { ...createDefaultOpinionConfig(), ...config }
  const name = subject.trim()
  if (!name || !Number.isFinite(valence))
    return [...opinions]

  const feeling = clampSigned(valence)
  const rate = Math.min(1, Math.max(0, resolved.learningRate))
  const existing = opinions.find(opinion => opinion.subject === name)
  const updated: Opinion = existing
    ? { subject: name, attitude: clampSigned(existing.attitude + rate * (feeling - existing.attitude)), exposure: existing.exposure + 1, at }
    : { subject: name, attitude: rate * feeling, exposure: 1, at }

  const rest = opinions.filter(opinion => opinion.subject !== name)
  const next = [...rest, updated]
  if (next.length <= resolved.maxOpinions)
    return next

  return next
    .sort((a, b) => b.exposure - a.exposure || b.at - a.at)
    .slice(0, Math.max(0, resolved.maxOpinions))
}

/** How sure the character is of an opinion, `0` to `1`. */
export function opinionConfidence(opinion: Opinion, config: Partial<OpinionConfig> = {}): number {
  const { evidenceScale } = { ...createDefaultOpinionConfig(), ...config }
  if (evidenceScale <= 0)
    return 1
  return 1 - Math.exp(-Math.max(0, opinion.exposure) / evidenceScale)
}

/** An opinion that is strong and sure enough to show. */
export interface HeldOpinion {
  subject: string
  attitude: number
  confidence: number
}

/**
 * The opinions she holds, strongest first: by strength of attitude times
 * confidence. Weak or unsure ones are left out.
 */
export function heldOpinions(
  opinions: readonly Opinion[],
  limit: number = 5,
  config: Partial<OpinionConfig> = {},
): HeldOpinion[] {
  const resolved = { ...createDefaultOpinionConfig(), ...config }

  return opinions
    .map(opinion => ({ subject: opinion.subject, attitude: opinion.attitude, confidence: opinionConfidence(opinion, resolved) }))
    .filter(held => held.confidence >= resolved.minConfidence && Math.abs(held.attitude) >= resolved.minAttitude)
    .sort((a, b) => Math.abs(b.attitude) * b.confidence - Math.abs(a.attitude) * a.confidence)
    .slice(0, Math.max(0, limit))
}
