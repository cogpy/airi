/**
 * AiriCog Milestones
 *
 * Episodic memory holds what was said. This module holds how long the
 * character and the other party have known each other, counted in days with
 * a conversation. From that count come milestones: a week in a row, a
 * hundred days in all, a year since the first conversation.
 *
 * A day is whatever integer the caller counts days with. The module does no
 * storage and reads no clock.
 */

import type { InitiativeMilestone } from '../initiative/initiative'

/** How long the character and the other party have known each other. */
export interface Acquaintance {
  /** The day of the first conversation. Omit before it. */
  firstDay?: number
  /** The last day with a conversation. Omit before the first one. */
  lastDay?: number
  /** Days with a conversation, in all. */
  days: number
  /** Days in a row with a conversation, up to `lastDay`. */
  streak: number
  /** Ids of the milestones the character already mentioned, newest last. */
  marked: string[]
}

export interface MilestoneConfig {
  /**
   * Lengths of a run of days in a row that are milestones.
   *
   * @default [3, 7, 14, 30, 50, 100, 200, 365]
   */
  streaks: readonly number[]
  /**
   * Counts of days with a conversation that are milestones.
   *
   * @default [10, 25, 50, 100, 250, 500, 1000]
   */
  dayCounts: readonly number[]
  /**
   * Days since the first conversation that are milestones: a month, a
   * hundred days, and each of the first three years.
   *
   * @default [30, 100, 365, 730, 1095]
   */
  sinceDays: readonly number[]
  /**
   * Days after an anniversary on which it still counts. The other party can
   * be away on the day itself.
   *
   * @default 2
   */
  sinceGraceDays: number
  /**
   * Most marked milestones kept. The oldest go first.
   *
   * @default 40
   */
  maxMarked: number
}

export function createDefaultMilestoneConfig(): MilestoneConfig {
  return {
    streaks: [3, 7, 14, 30, 50, 100, 200, 365],
    dayCounts: [10, 25, 50, 100, 250, 500, 1000],
    sinceDays: [30, 100, 365, 730, 1095],
    sinceGraceDays: 2,
    maxMarked: 40,
  }
}

export function createAcquaintance(): Acquaintance {
  return { days: 0, streak: 0, marked: [] }
}

/**
 * Records a conversation on `day`. Returns the new acquaintance.
 *
 * A day counts once. The day after the last one extends the streak, and a
 * later day starts a new one. A day before the last one, or one that is not
 * a number, changes nothing: a clock that ran backwards is not a new day.
 */
export function noteConversationDay(acquaintance: Acquaintance, day: number): Acquaintance {
  if (!Number.isFinite(day))
    return acquaintance
  if (acquaintance.lastDay !== undefined && day <= acquaintance.lastDay)
    return acquaintance

  return {
    ...acquaintance,
    firstDay: acquaintance.firstDay ?? day,
    lastDay: day,
    days: acquaintance.days + 1,
    streak: acquaintance.lastDay !== undefined && day === acquaintance.lastDay + 1 ? acquaintance.streak + 1 : 1,
  }
}

/**
 * The milestones reached on `day` that the character has not mentioned yet,
 * the rarest first: an anniversary, then a streak, then a count of days.
 *
 * Nothing is reached on a day without a conversation. A streak has its own
 * id for each run, so a second week in a row months later counts again. An
 * anniversary is left out when she already mentioned a streak of the same
 * length: for someone who comes each day, the two are one event a day apart.
 * A count of days is left out when it equals a streak reached the same day,
 * because then the two say the same thing.
 */
export function dueMilestones(
  acquaintance: Acquaintance,
  day: number,
  config: Partial<MilestoneConfig> = {},
): InitiativeMilestone[] {
  const resolved = { ...createDefaultMilestoneConfig(), ...config }
  const { firstDay, lastDay } = acquaintance
  if (firstDay === undefined || lastDay === undefined || lastDay !== day)
    return []

  const reached: InitiativeMilestone[] = []

  const elapsed = day - firstDay
  const anniversary = [...resolved.sinceDays]
    .sort((a, b) => b - a)
    .find(since => elapsed >= since && elapsed <= since + Math.max(0, resolved.sinceGraceDays))
  if (anniversary !== undefined && !acquaintance.marked.some(id => id.startsWith(`streak:${anniversary}@`)))
    reached.push({ id: `since:${anniversary}`, kind: 'since', count: anniversary })

  const streakReached = resolved.streaks.includes(acquaintance.streak)
  if (streakReached)
    reached.push({ id: `streak:${acquaintance.streak}@${lastDay - acquaintance.streak + 1}`, kind: 'streak', count: acquaintance.streak })

  if (resolved.dayCounts.includes(acquaintance.days) && (!streakReached || acquaintance.streak !== acquaintance.days))
    reached.push({ id: `days:${acquaintance.days}`, kind: 'days', count: acquaintance.days })

  const marked = new Set(acquaintance.marked)
  return reached.filter(milestone => !marked.has(milestone.id))
}

/** Records that the character mentioned the milestone `id`. She mentions a milestone once. */
export function markMilestone(
  acquaintance: Acquaintance,
  id: string,
  config: Partial<MilestoneConfig> = {},
): Acquaintance {
  if (acquaintance.marked.includes(id))
    return acquaintance

  const { maxMarked } = { ...createDefaultMilestoneConfig(), ...config }
  return { ...acquaintance, marked: [...acquaintance.marked, id].slice(-Math.max(0, maxMarked)) }
}
