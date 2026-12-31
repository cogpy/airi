/**
 * AiriCog Availability
 *
 * Routine learns when the other party comes and goes. This module learns
 * when they answer. Each unprompted remark of the character ends answered
 * or ignored, at some hour of the day. Over time the hours differ: at some
 * the other party is at work and does not answer, at others they do.
 *
 * The result is a factor on the threshold of initiative. At an hour with a
 * low answer rate, she speaks up less readily. The factor is relative to
 * the overall rate, so it says nothing about how talkative she is in
 * general. `Temperament` of the ontogenesis module learns that.
 *
 * Like the rest of the memory module, it does no storage and reads no clock.
 */

/** Hours in a day, and so slots in each list of an {@link Availability}. */
const HOURS = 24

/** Answered and total unprompted remarks for each hour of the day. */
export interface Availability {
  /** Weighted answered remarks, one entry for each hour from `0` to `23`. */
  answered: number[]
  /** Weighted remarks, one entry for each hour from `0` to `23`. */
  total: number[]
}

export interface AvailabilityConfig {
  /**
   * Share of the weight of an hour kept at each new outcome in that hour.
   * Older outcomes weigh less, so a changed schedule shows.
   *
   * @default 0.95
   */
  retention: number
  /**
   * Weight of the hour before and the hour after the one read, `0` to `1`.
   * An outcome at 14:00 says something about 13:00 and 15:00 too.
   *
   * @default 0.5
   */
  neighborWeight: number
  /**
   * Number of outcomes that the overall rate counts for at each hour. An
   * hour with few outcomes stays near the overall rate.
   *
   * @default 2
   */
  priorStrength: number
  /**
   * How strongly the rate sets the factor. The factor is
   * `2 ^ (gain * (overallRate - rateAtHour))`.
   *
   * @default 1.5
   */
  gain: number
  /**
   * Lowest factor. Below `1`, she speaks up more readily at a good hour.
   *
   * @default 0.6
   */
  minFactor: number
  /**
   * Highest factor. She never falls fully silent at a bad hour.
   *
   * @default 2
   */
  maxFactor: number
  /**
   * Outcomes near an hour at which the reading is ~63% sure.
   *
   * @default 3
   */
  evidenceScale: number
}

export function createDefaultAvailabilityConfig(): AvailabilityConfig {
  return {
    retention: 0.95,
    neighborWeight: 0.5,
    priorStrength: 2,
    gain: 1.5,
    minFactor: 0.6,
    maxFactor: 2,
    evidenceScale: 3,
  }
}

export function createAvailability(): Availability {
  return { answered: Array.from<number>({ length: HOURS }).fill(0), total: Array.from<number>({ length: HOURS }).fill(0) }
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value))
    return 0

  return Math.min(1, Math.max(0, value))
}

/** The slot of a local hour, `0` to `24` with minutes as a fraction, or `undefined` when it is not a number. */
function slotOf(hour: number): number | undefined {
  if (!Number.isFinite(hour))
    return undefined

  return ((Math.floor(hour) % HOURS) + HOURS) % HOURS
}

/** A list of one weight for each hour, with missing or invalid entries read as 0. */
function weightsOf(list: readonly number[]): number[] {
  return Array.from({ length: HOURS }, (_, slot) => {
    const weight = list[slot]
    return typeof weight === 'number' && Number.isFinite(weight) && weight > 0 ? weight : 0
  })
}

/**
 * Records that an unprompted remark at local `hour` ended `answered` or not.
 * Returns the new availability. An hour that is not a number changes nothing.
 */
export function noteOutcome(
  availability: Availability,
  hour: number,
  answered: boolean,
  config: Partial<AvailabilityConfig> = {},
): Availability {
  const slot = slotOf(hour)
  if (slot === undefined)
    return availability

  const keep = clampUnit({ ...createDefaultAvailabilityConfig(), ...config }.retention)
  const next = { answered: weightsOf(availability.answered), total: weightsOf(availability.total) }
  next.answered[slot] = next.answered[slot]! * keep + (answered ? 1 : 0)
  next.total[slot] = next.total[slot]! * keep + 1

  return next
}

/** How ready the other party is to answer at an hour, with the terms that say why. */
export interface Receptiveness {
  /** Multiplier for the threshold of initiative. Above `1` at an hour when they rarely answer. */
  factor: number
  /** Answer rate at the hour, `0` to `1`, drawn toward the overall rate where outcomes are few. */
  rate: number
  /** Answer rate over all hours, `0` to `1`. `0.5` before any outcome. */
  overall: number
  /** How sure the reading at this hour is, `0` to `1`. */
  confidence: number
}

/**
 * Reads how ready the other party is to answer at local `hour`.
 *
 * The rate at the hour counts the hour itself and, at `neighborWeight`, the
 * hours next to it. It is mixed with the overall rate, which counts for
 * `priorStrength` outcomes. The factor is
 * `2 ^ (gain * (overall - rate))`, kept within `minFactor` and `maxFactor`.
 * Without outcomes, or for an hour that is not a number, the factor is 1.
 */
export function receptiveness(
  availability: Availability,
  hour: number,
  config: Partial<AvailabilityConfig> = {},
): Receptiveness {
  const resolved = { ...createDefaultAvailabilityConfig(), ...config }
  const answered = weightsOf(availability.answered)
  const total = weightsOf(availability.total)
  const allTotal = total.reduce((sum, weight) => sum + weight, 0)
  const overall = allTotal > 0 ? clampUnit(answered.reduce((sum, weight) => sum + weight, 0) / allTotal) : 0.5
  const slot = slotOf(hour)

  if (slot === undefined || allTotal <= 0)
    return { factor: 1, rate: overall, overall, confidence: 0 }

  const neighbor = clampUnit(resolved.neighborWeight)
  const before = (slot + HOURS - 1) % HOURS
  const after = (slot + 1) % HOURS
  const nearAnswered = answered[slot]! + neighbor * (answered[before]! + answered[after]!)
  const nearTotal = total[slot]! + neighbor * (total[before]! + total[after]!)
  const prior = Math.max(0, resolved.priorStrength)
  const rate = nearTotal + prior > 0 ? clampUnit((nearAnswered + prior * overall) / (nearTotal + prior)) : overall
  const confidence = resolved.evidenceScale <= 0 ? (nearTotal > 0 ? 1 : 0) : 1 - Math.exp(-nearTotal / resolved.evidenceScale)
  const factor = Math.min(resolved.maxFactor, Math.max(resolved.minFactor, 2 ** (resolved.gain * (overall - rate))))

  return { factor, rate, overall, confidence }
}
