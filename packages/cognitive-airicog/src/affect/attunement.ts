/**
 * AiriCog Attunement
 *
 * Mood is how the character feels. This module is about how the other party
 * feels, over days. Each message of theirs shows a feeling, as a valence. A
 * day has a mean valence, and over many days there is a usual one, with a
 * usual spread. A day that sits far from the usual is a shift: they seem
 * lower than usual, or higher.
 *
 * Reading the feeling of a message is not done here. A caller reads it, for
 * example with a model, and gives the valence. A day is whatever integer the
 * caller counts days with. The module does no storage and reads no clock.
 */

import type { InitiativeMoodShift } from '../initiative/initiative'

/** The usual mood of the other party, and their mood today. */
export interface MoodBaseline {
  /** Usual valence of a day, `-1` to `1`. */
  usual: number
  /** Usual squared distance of the valence of a day from the usual one. */
  variance: number
  /** Weighted number of past days that the usual mood comes from. */
  days: number
  /** The day that `todaySum` and `todayCount` are for. Omit before the first message. */
  lastDay?: number
  /** Sum of the valences of the messages of `lastDay`. */
  todaySum: number
  /** Number of messages of `lastDay`. */
  todayCount: number
  /** The last day on which the character remarked on a shift. Omit if never. */
  remarkedDay?: number
}

export interface AttunementConfig {
  /**
   * Share of the weight of past days kept when a new day is counted. Older
   * days weigh less, so a lasting change becomes the new usual.
   *
   * @default 0.9
   */
  retention: number
  /**
   * Weighted past days at which the character knows the usual mood ~63% well.
   *
   * @default 4
   */
  evidenceScale: number
  /**
   * Messages of today at which the reading of today is ~63% sure. One sad
   * message is not a low day.
   *
   * @default 3
   */
  messageScale: number
  /**
   * Smallest usual spread assumed. Someone whose days were all alike still
   * varies a little.
   *
   * @default 0.15
   */
  minSpread: number
  /**
   * Distance from the usual, in spreads, at which the strength of a shift is
   * ~76% before evidence. The strength is `tanh(distance / shiftScale)`.
   *
   * @default 2
   */
  shiftScale: number
  /**
   * Strength at or above which a shift is noticed, `0` to `1`.
   *
   * @default 0.5
   */
  noticeAt: number
}

export function createDefaultAttunementConfig(): AttunementConfig {
  return {
    retention: 0.9,
    evidenceScale: 4,
    messageScale: 3,
    minSpread: 0.15,
    shiftScale: 2,
    noticeAt: 0.5,
  }
}

export function createMoodBaseline(): MoodBaseline {
  return { usual: 0, variance: 0, days: 0, todaySum: 0, todayCount: 0 }
}

function clampSigned(value: number): number {
  return Math.min(1, Math.max(-1, value))
}

/** The baseline with the day it holds counted into the usual mood, and the sums of the day cleared. */
function closeDay(baseline: MoodBaseline, config: AttunementConfig): MoodBaseline {
  if (baseline.todayCount <= 0)
    return { ...baseline, todaySum: 0, todayCount: 0 }

  const keep = Math.min(1, Math.max(0, config.retention))
  const dayValence = baseline.todaySum / baseline.todayCount
  const days = baseline.days * keep + 1
  const distance = dayValence - baseline.usual
  const usual = baseline.usual + distance / days
  // A weighted running variance: the past days keep `days - 1` of the weight.
  const variance = Math.max(0, (baseline.variance * (days - 1) + distance * (dayValence - usual)) / days)

  return { ...baseline, usual, variance, days, todaySum: 0, todayCount: 0 }
}

/**
 * Records the `valence`, `-1` to `1`, of one message of the other party on
 * `day`. Returns the new baseline.
 *
 * The first message of a new day counts the day before into the usual mood.
 * A day before the last one counts as the last one. A valence or a day that
 * is not a number changes nothing.
 */
export function noteUserValence(
  baseline: MoodBaseline,
  valence: number,
  day: number,
  config: Partial<AttunementConfig> = {},
): MoodBaseline {
  if (!Number.isFinite(valence) || !Number.isFinite(day))
    return baseline

  const resolved = { ...createDefaultAttunementConfig(), ...config }
  const newDay = baseline.lastDay === undefined || day > baseline.lastDay
  const current = newDay ? { ...closeDay(baseline, resolved), lastDay: day } : baseline

  return { ...current, todaySum: current.todaySum + clampSigned(valence), todayCount: current.todayCount + 1 }
}

/** How the mood of the other party today differs from their usual one, with the terms that say why. */
export interface MoodShift {
  /** `none` when no shift is marked enough to notice. */
  direction: 'lower' | 'higher' | 'none'
  /** How marked the shift is, `0` to `1`. */
  strength: number
  /** Mean valence of today, `-1` to `1`. */
  today: number
  /** Usual valence of a day, `-1` to `1`. */
  usual: number
  /** How well the character knows the usual mood and today, `0` to `1`. */
  evidence: number
}

/**
 * Reads how the mood of the other party on `day` differs from their usual one.
 *
 * The distance is counted in spreads, and the strength is
 * `tanh(distance / shiftScale)` times the evidence. The evidence is how many
 * past days the usual mood comes from, times how many messages today has. A
 * strength below `noticeAt` gives `none`. So does a day without a message.
 */
export function moodShift(
  baseline: MoodBaseline,
  day: number,
  config: Partial<AttunementConfig> = {},
): MoodShift {
  const resolved = { ...createDefaultAttunementConfig(), ...config }
  const none: MoodShift = { direction: 'none', strength: 0, today: baseline.usual, usual: baseline.usual, evidence: 0 }

  if (baseline.lastDay === undefined || day > baseline.lastDay || baseline.todayCount <= 0 || baseline.days <= 0)
    return none

  const today = baseline.todaySum / baseline.todayCount
  const spread = Math.max(resolved.minSpread, Math.sqrt(Math.max(0, baseline.variance)))
  const known = resolved.evidenceScale <= 0 ? 1 : 1 - Math.exp(-baseline.days / resolved.evidenceScale)
  const read = resolved.messageScale <= 0 ? 1 : 1 - Math.exp(-baseline.todayCount / resolved.messageScale)
  const evidence = known * read
  const distance = spread > 0 ? (today - baseline.usual) / spread : 0
  const marked = resolved.shiftScale > 0 ? Math.tanh(distance / resolved.shiftScale) : Math.sign(distance)
  const strength = Math.abs(marked) * evidence
  const direction = strength < resolved.noticeAt ? 'none' : distance < 0 ? 'lower' : 'higher'

  return { direction, strength, today, usual: baseline.usual, evidence }
}

/** Records that the character remarked on a shift on `day`. She remarks on it once a day. */
export function noteMoodRemarked(baseline: MoodBaseline, day: number): MoodBaseline {
  return { ...baseline, remarkedDay: day }
}

/**
 * Offers a noticed shift as something the character can remark on in a lull,
 * or `undefined` when there is none, or when she already remarked on `day`.
 */
export function asInitiativeMoodShift(
  baseline: MoodBaseline,
  day: number,
  config: Partial<AttunementConfig> = {},
): InitiativeMoodShift | undefined {
  if (baseline.remarkedDay !== undefined && baseline.remarkedDay >= day)
    return undefined

  const shift = moodShift(baseline, day, config)
  return shift.direction === 'none' ? undefined : { direction: shift.direction, strength: shift.strength }
}
