import type { MoodBaseline } from './attunement'

import { describe, expect, it } from 'vitest'

import { decideInitiative } from '../initiative/initiative'
import { asInitiativeMoodShift, createMoodBaseline, moodShift, noteMoodRemarked, noteUserValence } from './attunement'

/** A baseline after the messages of `valences` on each day from `from.lastDay + 1`, `days` times. */
function afterDays(days: number, valences: readonly number[], from: MoodBaseline = createMoodBaseline()): MoodBaseline {
  let baseline = from
  const start = (from.lastDay ?? 0) + 1
  for (let day = start; day < start + days; day += 1) {
    for (const valence of valences)
      baseline = noteUserValence(baseline, valence, day)
  }
  return baseline
}

/** Ten ordinary days: mostly neutral, a little pleasant. */
function ordinaryDays(): MoodBaseline {
  return afterDays(10, [0.45, 0, 0, 0.8])
}

describe('noteUserValence', () => {
  it('sums the messages of a day', () => {
    const baseline = noteUserValence(noteUserValence(createMoodBaseline(), 0.8, 1), -0.2, 1)

    expect(baseline).toMatchObject({ lastDay: 1, todayCount: 2, days: 0 })
    expect(baseline.todaySum).toBeCloseTo(0.6)
  })

  it('counts the day before into the usual mood when a new day starts', () => {
    const baseline = noteUserValence(noteUserValence(noteUserValence(createMoodBaseline(), 0.8, 1), 0.4, 1), 0, 2)

    expect(baseline.days).toBe(1)
    expect(baseline.usual).toBeCloseTo(0.6)
    expect(baseline).toMatchObject({ lastDay: 2, todaySum: 0, todayCount: 1 })
  })

  it('learns the usual mood and its spread over days', () => {
    let baseline = createMoodBaseline()
    for (let day = 1; day <= 40; day += 1)
      baseline = noteUserValence(baseline, day % 2 === 0 ? 0.5 : 0.1, day)

    expect(baseline.usual).toBeCloseTo(0.3, 1)
    expect(Math.sqrt(baseline.variance)).toBeCloseTo(0.2, 1)
  })

  it('reads a day before the last one as the last one', () => {
    const baseline = noteUserValence(noteUserValence(createMoodBaseline(), 0.8, 5), 0.2, 4)

    expect(baseline).toMatchObject({ lastDay: 5, todayCount: 2, days: 0 })
  })

  it('clamps a valence outside -1 to 1, and ignores a value that is not a number', () => {
    const baseline = noteUserValence(createMoodBaseline(), 9, 1)

    expect(baseline.todaySum).toBe(1)
    expect(noteUserValence(baseline, Number.NaN, 1)).toBe(baseline)
    expect(noteUserValence(baseline, 0.5, Number.NaN)).toBe(baseline)
  })
})

describe('moodShift', () => {
  it('finds no shift on an ordinary day', () => {
    const today = afterDays(1, [0.45, 0, 0, 0.8], ordinaryDays())

    expect(moodShift(today, today.lastDay!)).toMatchObject({ direction: 'none' })
  })

  it('notices a day that is lower than usual', () => {
    const today = afterDays(1, [-0.7, -0.7, 0, -0.35], ordinaryDays())
    const shift = moodShift(today, today.lastDay!)

    expect(shift.direction).toBe('lower')
    expect(shift.strength).toBeGreaterThan(0.5)
    expect(shift.today).toBeLessThan(shift.usual)
  })

  it('notices a day that is higher than usual', () => {
    const lowDays = afterDays(10, [-0.35, 0, -0.7, 0])
    const today = afterDays(1, [0.8, 0.8, 0.45, 0.8], lowDays)

    expect(moodShift(today, today.lastDay!).direction).toBe('higher')
  })

  it('does not take one sad message for a low day', () => {
    const today = afterDays(1, [-0.7], ordinaryDays())

    expect(moodShift(today, today.lastDay!).direction).toBe('none')
  })

  it('finds no shift before she knows their usual mood', () => {
    const today = afterDays(1, [-0.7, -0.7, -0.7, -0.7], afterDays(1, [0.45, 0, 0, 0.8]))

    expect(moodShift(today, today.lastDay!).direction).toBe('none')
  })

  it('reads less into a low day from someone whose days vary a lot', () => {
    const steady = afterDays(1, [-0.2, -0.2, -0.2, -0.2], ordinaryDays())
    let varied = createMoodBaseline()
    for (let day = 1; day <= 10; day += 1)
      varied = afterDays(1, day % 2 === 0 ? [0.8, 0.8, 0.8] : [-0.7, -0.7, -0.7], varied)
    varied = afterDays(1, [-0.2, -0.2, -0.2, -0.2], varied)

    expect(moodShift(steady, steady.lastDay!).strength).toBeGreaterThan(moodShift(varied, varied.lastDay!).strength)
    expect(moodShift(varied, varied.lastDay!).direction).toBe('none')
  })

  it('finds no shift on a day without a message', () => {
    const baseline = ordinaryDays()

    expect(moodShift(baseline, baseline.lastDay! + 1)).toMatchObject({ direction: 'none', strength: 0 })
    expect(moodShift(createMoodBaseline(), 1)).toMatchObject({ direction: 'none', strength: 0 })
  })

  it('makes a lasting change the new usual', () => {
    const settled = afterDays(40, [-0.7, -0.7, 0, -0.35], ordinaryDays())
    const today = afterDays(1, [-0.7, -0.7, 0, -0.35], settled)

    expect(moodShift(today, today.lastDay!).direction).toBe('none')
  })
})

describe('asInitiativeMoodShift', () => {
  it('offers a noticed shift once a day', () => {
    const today = afterDays(1, [-0.7, -0.7, 0, -0.35], ordinaryDays())
    const day = today.lastDay!

    expect(asInitiativeMoodShift(today, day)).toMatchObject({ direction: 'lower' })
    expect(asInitiativeMoodShift(noteMoodRemarked(today, day), day)).toBeUndefined()
  })

  it('offers nothing on an ordinary day', () => {
    const today = afterDays(1, [0.45, 0, 0, 0.8], ordinaryDays())

    expect(asInitiativeMoodShift(today, today.lastDay!)).toBeUndefined()
  })

  it('feeds a remark on the shift once the conversation is quiet', () => {
    const today = afterDays(1, [-0.7, -0.7, 0, -0.35], ordinaryDays())
    const now = 1_000_000

    expect(decideInitiative({ now, lastInteractionAt: now - 600_000, candidates: [], moodShift: asInitiativeMoodShift(today, today.lastDay!) }))
      .toMatchObject({ act: true, kind: 'mood-shift', direction: 'lower' })
  })
})
