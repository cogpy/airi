/**
 * AiriCog Anticipation
 *
 * Episodic memory looks back: what happened, and how firmly it is held. This
 * module looks forward. The other party says something is coming up, and the
 * character keeps it with its time. Before that time, asking about it makes
 * no sense. Right after it, asking is at its most apt, and the moment passes
 * within days.
 *
 * The time before the plan has its own moment too. Shortly before it starts,
 * mentioning it is apt: a wish of luck, or a reminder. That moment grows as
 * the start comes near, and it ends when the plan starts.
 *
 * Like the rest of the memory module, it does no storage and no language work.
 * A caller extracts the plan and its time from a remark, and stores the result.
 */

import type { InitiativePlan, UpcomingPlan } from '../initiative/initiative'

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
  /** Epoch milliseconds at which she mentioned it before it started. Omit if she has not. */
  sentOffAt?: number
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
  /**
   * Time after the plan was noted at which mentioning it again becomes ~63%
   * apt. Right after the other party told her, she has just answered it.
   *
   * @default 1800000
   */
  settleMs: number
  /**
   * Time before the start at which the aptness of a send-off is ~37%. At the
   * default, a send-off becomes likely within about four hours of the start.
   *
   * @default 10800000
   */
  leadMs: number
}

export function createDefaultAnticipationConfig(): AnticipationConfig {
  return {
    graceMs: 3_600_000,
    askWindowMs: 86_400_000,
    retentionFloor: 0.05,
    maxHorizonHours: 1440,
    maxWhatLength: 120,
    settleMs: 1_800_000,
    leadMs: 10_800_000,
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

/**
 * How apt mentioning a plan is before it starts, `0` to `1`.
 *
 * The product of two terms. Nearness is `exp(-timeLeft / leadMs)`: it is 1 at
 * the start and small a day ahead. Settledness grows from 0 after the plan
 * was noted, because she answered it then. It is zero once the plan has
 * started, and zero after she mentioned it once.
 */
export function anticipationImminence(
  anticipation: Anticipation,
  now: number,
  config: Partial<AnticipationConfig> = {},
): number {
  const resolved = { ...createDefaultAnticipationConfig(), ...config }
  const leftMs = anticipation.dueAt - now
  const heldMs = now - anticipation.notedAt

  if (anticipation.sentOffAt !== undefined || !Number.isFinite(leftMs) || leftMs <= 0 || !(heldMs > 0))
    return 0

  const nearness = resolved.leadMs <= 0 ? 0 : Math.exp(-leftMs / resolved.leadMs)
  const settled = resolved.settleMs <= 0 ? 1 : 1 - Math.exp(-heldMs / resolved.settleMs)

  return nearness * settled
}

/**
 * Offers the plans still ahead as things the character can mention before
 * they start. Plans she already mentioned, and plans that started, are left out.
 */
export function asUpcomingPlans(
  anticipations: readonly Anticipation[],
  now: number,
  config: Partial<AnticipationConfig> = {},
): UpcomingPlan[] {
  const plans: UpcomingPlan[] = []

  for (const anticipation of anticipations) {
    const salience = anticipationImminence(anticipation, now, config)
    if (salience > 0)
      plans.push({ id: anticipation.id, what: anticipation.what, salience, dueInMs: anticipation.dueAt - now })
  }

  return plans
}

/**
 * The next plan that starts within `horizonMs` and that she has not
 * mentioned yet, or `undefined`. For a moment that is a send-off anyway, such
 * as a good night: the plan can be far ahead by the clock and still be the
 * next thing the other party does.
 */
export function nextUpcoming(
  anticipations: readonly Anticipation[],
  now: number,
  horizonMs: number,
): Anticipation | undefined {
  let next: Anticipation | undefined

  for (const anticipation of anticipations) {
    const leftMs = anticipation.dueAt - now
    if (anticipation.sentOffAt !== undefined || !(leftMs > 0) || leftMs > horizonMs)
      continue
    if (next === undefined || anticipation.dueAt < next.dueAt)
      next = anticipation
  }

  return next
}

/** Marks a plan as mentioned before its start, at `at`. She mentions a plan once. */
export function markSentOff(anticipation: Anticipation, at: number): Anticipation {
  return { ...anticipation, sentOffAt: at }
}
