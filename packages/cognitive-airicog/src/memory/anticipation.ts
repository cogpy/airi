/**
 * AiriCog Anticipation
 *
 * Episodic memory looks back: what happened, and how firmly it is held. This
 * module looks forward. The other party says something is coming up, and the
 * character keeps it with its time. Before that time, asking about it makes
 * no sense. Right after it, asking is at its most apt, and the moment passes
 * within days.
 *
 * Like the rest of the memory module, it does no storage and no language work.
 * A caller extracts the plan and its time from a remark, and stores the result.
 */

import type { InitiativePlan } from '../initiative/initiative'

/**
 * Something the other party said was coming up.
 */
export interface Anticipation {
  id: string
  /** What is coming up, in a few words. */
  what: string
  /** Epoch milliseconds at which it starts. */
  dueAt: number
  /** Epoch milliseconds at which the character noted it. */
  notedAt: number
}

export interface AnticipationConfig {
  /**
   * Time after `dueAt` before asking makes sense. The thing itself takes
   * time, and asking while it still runs reads as not listening.
   *
   * @default 3600000
   */
  graceMs: number
  /**
   * Time after the grace at which the aptness of asking falls to ~37%. Raise
   * it for a character who asks about last week. Lower it for one who only
   * asks about today.
   *
   * @default 86400000
   */
  askWindowMs: number
  /**
   * Aptness below which a plan is dropped, `0` to `1`.
   *
   * @default 0.05
   */
  retentionFloor: number
  /**
   * Longest time ahead a plan can be noted, in hours. A plan further out is
   * not noted, because a time that far ahead is mostly a guess.
   *
   * @default 1440
   */
  maxHorizonHours: number
  /**
   * Longest description kept, in characters. A longer one is the extractor
   * answering the remark, not naming the plan.
   *
   * @default 120
   */
  maxWhatLength: number
}

export function createDefaultAnticipationConfig(): AnticipationConfig {
  return {
    graceMs: 3_600_000,
    askWindowMs: 86_400_000,
    retentionFloor: 0.05,
    maxHorizonHours: 1440,
    maxWhatLength: 120,
  }
}

/**
 * Builds an anticipation from what an extractor found in a remark, or
 * `undefined` when the result is not a usable plan.
 *
 * @example
 * createAnticipation({ id: 'p1', what: 'job interview', hoursFromNow: 20 }, 0)
 * // => { id: 'p1', what: 'job interview', dueAt: 72000000, notedAt: 0 }
 */
export function createAnticipation(
  found: { id: string, what: string, hoursFromNow: number },
  now: number,
  config: Partial<AnticipationConfig> = {},
): Anticipation | undefined {
  const resolved = { ...createDefaultAnticipationConfig(), ...config }
  const what = found.what.trim()

  if (!what || what.length > resolved.maxWhatLength)
    return undefined
  if (!Number.isFinite(found.hoursFromNow) || found.hoursFromNow <= 0 || found.hoursFromNow > resolved.maxHorizonHours)
    return undefined

  return { id: found.id, what, dueAt: now + found.hoursFromNow * 3_600_000, notedAt: now }
}

/**
 * How apt asking about a plan is now, `0` to `1`.
 *
 * Zero until the plan is over, which is `graceMs` after it starts. Then it
 * starts at 1 and decays, `exp(-t / askWindowMs)`: the best moment to ask is
 * the first one, and a week later the question is stale.
 */
export function anticipationSalience(
  anticipation: Anticipation,
  now: number,
  config: Partial<AnticipationConfig> = {},
): number {
  const resolved = { ...createDefaultAnticipationConfig(), ...config }
  const sinceOverMs = now - anticipation.dueAt - Math.max(0, resolved.graceMs)

  if (!Number.isFinite(sinceOverMs) || sinceOverMs < 0)
    return 0
  if (resolved.askWindowMs <= 0)
    return sinceOverMs === 0 ? 1 : 0

  return Math.exp(-sinceOverMs / resolved.askWindowMs)
}

/**
 * Whether a plan is still worth keeping: it is still ahead, or asking about
 * it is still apt.
 */
export function shouldRetainAnticipation(
  anticipation: Anticipation,
  now: number,
  config: Partial<AnticipationConfig> = {},
): boolean {
  const resolved = { ...createDefaultAnticipationConfig(), ...config }

  if (now < anticipation.dueAt + Math.max(0, resolved.graceMs))
    return true

  return anticipationSalience(anticipation, now, resolved) >= resolved.retentionFloor
}

/**
 * Offers the plans that are over as things the character can ask about.
 *
 * This is what closes the loop with `initiative`: the aptness of asking
 * becomes the salience of a check-in. Plans still ahead are left out.
 */
export function asInitiativePlans(
  anticipations: readonly Anticipation[],
  now: number,
  config: Partial<AnticipationConfig> = {},
): InitiativePlan[] {
  const plans: InitiativePlan[] = []

  for (const anticipation of anticipations) {
    const salience = anticipationSalience(anticipation, now, config)
    if (salience > 0)
      plans.push({ id: anticipation.id, what: anticipation.what, salience })
  }

  return plans
}
