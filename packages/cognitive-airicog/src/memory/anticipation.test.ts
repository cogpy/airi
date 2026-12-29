import type { Anticipation } from './anticipation'

import { describe, expect, it } from 'vitest'

import { decideInitiative } from '../initiative/initiative'
import { anticipationImminence, anticipationSalience, asInitiativePlans, asUpcomingPlans, createAnticipation, createDefaultAnticipationConfig, markSentOff, nextUpcoming, shouldRetainAnticipation } from './anticipation'

const HOUR = 3_600_000
const NOW = 10_000_000

function planDueAt(dueAt: number): Anticipation {
  return { id: 'plan-1', what: 'job interview', dueAt, notedAt: NOW - 24 * HOUR }
}

describe('createAnticipation', () => {
  it('dates the plan from the hours ahead', () => {
    const anticipation = createAnticipation({ id: 'plan-1', what: ' job interview ', hoursFromNow: 20 }, NOW)

    expect(anticipation).toEqual({ id: 'plan-1', what: 'job interview', dueAt: NOW + 20 * HOUR, notedAt: NOW })
  })

  it('refuses a plan that is not ahead', () => {
    expect(createAnticipation({ id: 'p', what: 'exam', hoursFromNow: 0 }, NOW)).toBeUndefined()
    expect(createAnticipation({ id: 'p', what: 'exam', hoursFromNow: -3 }, NOW)).toBeUndefined()
  })

  it('refuses a time that is not a number or is too far ahead', () => {
    const { maxHorizonHours } = createDefaultAnticipationConfig()

    expect(createAnticipation({ id: 'p', what: 'exam', hoursFromNow: Number.NaN }, NOW)).toBeUndefined()
    expect(createAnticipation({ id: 'p', what: 'exam', hoursFromNow: Number.POSITIVE_INFINITY }, NOW)).toBeUndefined()
    expect(createAnticipation({ id: 'p', what: 'exam', hoursFromNow: maxHorizonHours + 1 }, NOW)).toBeUndefined()
  })

  it('refuses an empty or overlong description', () => {
    expect(createAnticipation({ id: 'p', what: '   ', hoursFromNow: 5 }, NOW)).toBeUndefined()
    expect(createAnticipation({ id: 'p', what: 'x'.repeat(500), hoursFromNow: 5 }, NOW)).toBeUndefined()
  })
})

describe('anticipationSalience', () => {
  it('is zero before the plan is over', () => {
    expect(anticipationSalience(planDueAt(NOW + HOUR), NOW)).toBe(0)
    // It started, but the grace has not passed.
    expect(anticipationSalience(planDueAt(NOW - HOUR / 2), NOW)).toBe(0)
  })

  it('is highest right after the plan is over, then fades', () => {
    const { graceMs, askWindowMs } = createDefaultAnticipationConfig()
    const justOver = anticipationSalience(planDueAt(NOW - graceMs), NOW)
    const nextDay = anticipationSalience(planDueAt(NOW - graceMs - askWindowMs), NOW)

    expect(justOver).toBe(1)
    expect(nextDay).toBeCloseTo(Math.exp(-1))
  })
})

describe('shouldRetainAnticipation', () => {
  it('keeps a plan that is still ahead', () => {
    expect(shouldRetainAnticipation(planDueAt(NOW + 100 * HOUR), NOW)).toBe(true)
  })

  it('drops a plan once asking about it is stale', () => {
    expect(shouldRetainAnticipation(planDueAt(NOW - 2 * HOUR), NOW)).toBe(true)
    expect(shouldRetainAnticipation(planDueAt(NOW - 10 * 24 * HOUR), NOW)).toBe(false)
  })
})

describe('asInitiativePlans', () => {
  it('offers only the plans that are over', () => {
    const plans = asInitiativePlans([
      { ...planDueAt(NOW + HOUR), id: 'ahead' },
      { ...planDueAt(NOW - 2 * HOUR), id: 'over' },
    ], NOW)

    expect(plans.map(plan => plan.id)).toEqual(['over'])
  })

  it('feeds a check-in once the plan is over and the conversation is quiet', () => {
    const anticipation = createAnticipation({ id: 'plan-1', what: 'job interview', hoursFromNow: 20 }, NOW)
    if (!anticipation)
      throw new Error('the plan was not noted')

    const before = NOW + 10 * HOUR
    const after = NOW + 22 * HOUR

    expect(decideInitiative({ now: before, lastInteractionAt: before - 600_000, candidates: [], plans: asInitiativePlans([anticipation], before) }).act).toBe(false)
    expect(decideInitiative({ now: after, lastInteractionAt: after - 600_000, candidates: [], plans: asInitiativePlans([anticipation], after) }))
      .toMatchObject({ act: true, kind: 'check-in', planId: 'plan-1', what: 'job interview' })
  })
})

describe('anticipationImminence', () => {
  it('grows as the start comes near', () => {
    const dayAhead = anticipationImminence(planDueAt(NOW + 24 * HOUR), NOW)
    const hoursAhead = anticipationImminence(planDueAt(NOW + 3 * HOUR), NOW)
    const soon = anticipationImminence(planDueAt(NOW + HOUR / 4), NOW)

    expect(dayAhead).toBeLessThan(0.01)
    expect(hoursAhead).toBeCloseTo(Math.exp(-1), 2)
    expect(soon).toBeGreaterThan(0.9)
  })

  it('is zero once the plan has started', () => {
    expect(anticipationImminence(planDueAt(NOW), NOW)).toBe(0)
    expect(anticipationImminence(planDueAt(NOW - HOUR), NOW)).toBe(0)
  })

  it('is low right after she was told', () => {
    const justTold: Anticipation = { id: 'plan-1', what: 'job interview', dueAt: NOW + HOUR, notedAt: NOW - 60_000 }
    const toldEarlier: Anticipation = { ...justTold, notedAt: NOW - 3 * HOUR }

    expect(anticipationImminence(justTold, NOW)).toBeLessThan(0.05)
    expect(anticipationImminence(toldEarlier, NOW)).toBeGreaterThan(0.7)
  })

  it('is zero after she mentioned it once', () => {
    expect(anticipationImminence(markSentOff(planDueAt(NOW + HOUR), NOW - 1000), NOW)).toBe(0)
  })
})

describe('asUpcomingPlans', () => {
  it('offers only the plans still ahead, with the time left', () => {
    const plans = asUpcomingPlans([
      { ...planDueAt(NOW + 2 * HOUR), id: 'ahead' },
      { ...planDueAt(NOW - 2 * HOUR), id: 'over' },
    ], NOW)

    expect(plans.map(plan => plan.id)).toEqual(['ahead'])
    expect(plans[0]?.dueInMs).toBe(2 * HOUR)
  })

  it('feeds a send-off shortly before the plan, then a check-in after it', () => {
    const noted = createAnticipation({ id: 'plan-1', what: 'job interview', hoursFromNow: 20 }, NOW)
    if (!noted)
      throw new Error('the plan was not noted')

    const quiet = (now: number, plan: Anticipation) => decideInitiative({
      now,
      lastInteractionAt: now - 600_000,
      candidates: [],
      upcoming: asUpcomingPlans([plan], now),
      plans: asInitiativePlans([plan], now),
    })
    const farAhead = NOW + 2 * HOUR
    const shortlyBefore = NOW + 19 * HOUR
    const after = NOW + 22 * HOUR

    expect(quiet(farAhead, noted).act).toBe(false)
    expect(quiet(shortlyBefore, noted)).toMatchObject({ act: true, kind: 'send-off', planId: 'plan-1', dueInMs: HOUR })
    // She mentions it once, and the plan stays for the check-in.
    const sentOff = markSentOff(noted, shortlyBefore)
    expect(quiet(shortlyBefore + 60_000, sentOff).act).toBe(false)
    expect(quiet(after, sentOff)).toMatchObject({ act: true, kind: 'check-in', planId: 'plan-1' })
  })
})

describe('nextUpcoming', () => {
  it('finds the plan that starts first within the horizon', () => {
    const plans = [
      { ...planDueAt(NOW + 30 * HOUR), id: 'day-after' },
      { ...planDueAt(NOW + 9 * HOUR), id: 'tomorrow-morning' },
      { ...planDueAt(NOW + 14 * HOUR), id: 'tomorrow-noon' },
    ]

    expect(nextUpcoming(plans, NOW, 24 * HOUR)?.id).toBe('tomorrow-morning')
  })

  it('skips plans that started, are past the horizon, or were mentioned', () => {
    const plans = [
      { ...planDueAt(NOW - HOUR), id: 'started' },
      { ...planDueAt(NOW + 30 * HOUR), id: 'far' },
      markSentOff({ ...planDueAt(NOW + 9 * HOUR), id: 'mentioned' }, NOW - HOUR),
    ]

    expect(nextUpcoming(plans, NOW, 24 * HOUR)).toBeUndefined()
  })
})
