import type { Acquaintance } from './milestone'

import { describe, expect, it } from 'vitest'

import { decideInitiative } from '../initiative/initiative'
import { createAcquaintance, dueMilestones, markMilestone, noteConversationDay } from './milestone'

/** An acquaintance after a conversation on each of `days`. */
function after(days: readonly number[], from: Acquaintance = createAcquaintance()): Acquaintance {
  return days.reduce((acquaintance, day) => noteConversationDay(acquaintance, day), from)
}

/** The days from `first` to `last`, each one. */
function everyDay(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index)
}

describe('noteConversationDay', () => {
  it('counts a day once', () => {
    expect(after([5, 5, 5])).toEqual({ firstDay: 5, lastDay: 5, days: 1, streak: 1, marked: [] })
  })

  it('extends the streak on the next day, and starts a new one after a gap', () => {
    expect(after([5, 6, 7]).streak).toBe(3)
    expect(after([5, 6, 9])).toMatchObject({ firstDay: 5, lastDay: 9, days: 3, streak: 1 })
  })

  it('changes nothing for a day before the last one, or one that is not a number', () => {
    const acquaintance = after([5, 6])

    expect(noteConversationDay(acquaintance, 4)).toBe(acquaintance)
    expect(noteConversationDay(acquaintance, Number.NaN)).toBe(acquaintance)
  })
})

describe('dueMilestones', () => {
  it('reaches a streak on the day it is complete', () => {
    expect(dueMilestones(after(everyDay(1, 6)), 6)).toEqual([])
    expect(dueMilestones(after(everyDay(1, 7)), 7)).toEqual([{ id: 'streak:7@1', kind: 'streak', count: 7 }])
  })

  it('reaches a count of days whatever the gaps', () => {
    const acquaintance = after(Array.from({ length: 10 }, (_, index) => index * 5))

    expect(dueMilestones(acquaintance, 45)).toEqual([{ id: 'days:10', kind: 'days', count: 10 }])
  })

  it('reaches an anniversary, also a day or two after it', () => {
    expect(dueMilestones(after([0, 365]), 365)).toEqual([{ id: 'since:365', kind: 'since', count: 365 }])
    expect(dueMilestones(after([0, 367]), 367)).toEqual([{ id: 'since:365', kind: 'since', count: 365 }])
    expect(dueMilestones(after([0, 368]), 368)).toEqual([])
  })

  it('reaches nothing on a day without a conversation', () => {
    expect(dueMilestones(after(everyDay(1, 7)), 8)).toEqual([])
    expect(dueMilestones(createAcquaintance(), 1)).toEqual([])
  })

  it('puts the rarest first when several fall on one day', () => {
    // Thirty days in a row from day 0: day 30 is a month since the first one.
    const acquaintance = after(everyDay(0, 30))

    expect(dueMilestones(acquaintance, 30).map(milestone => milestone.kind)).toEqual(['since'])
    expect(dueMilestones(after(everyDay(0, 29)), 29).map(milestone => milestone.id)).toEqual(['streak:30@0'])
  })

  it('leaves out an anniversary after a streak of the same length', () => {
    const daily = markMilestone(after(everyDay(0, 29)), 'streak:30@0')

    expect(dueMilestones(after([30], daily), 30)).toEqual([])
    // Without the streak, the month since the first conversation counts.
    expect(dueMilestones(after([0, 30]), 30)).toEqual([{ id: 'since:30', kind: 'since', count: 30 }])
  })

  it('leaves out a count of days that equals a streak reached the same day', () => {
    // Fifty days, each one in a row: the streak says it all.
    expect(dueMilestones(after(everyDay(1, 50)), 50)).toEqual([{ id: 'streak:50@1', kind: 'streak', count: 50 }])
    // Fifty days with a gap: only the count is reached.
    expect(dueMilestones(after([...everyDay(1, 25), ...everyDay(40, 64)]), 64)).toEqual([{ id: 'days:50', kind: 'days', count: 50 }])
  })

  it('leaves out a milestone she already mentioned', () => {
    const acquaintance = markMilestone(after(everyDay(1, 7)), 'streak:7@1')

    expect(dueMilestones(acquaintance, 7)).toEqual([])
  })

  it('counts a second run of the same length again', () => {
    let acquaintance = markMilestone(after(everyDay(1, 3)), 'streak:3@1')
    acquaintance = after(everyDay(20, 22), acquaintance)

    expect(dueMilestones(acquaintance, 22)).toEqual([{ id: 'streak:3@20', kind: 'streak', count: 3 }])
  })

  it('feeds a remark on the milestone once the conversation is quiet', () => {
    const now = 1_000_000
    const milestones = dueMilestones(after(everyDay(1, 7)), 7)

    expect(decideInitiative({ now, lastInteractionAt: now - 600_000, candidates: [], milestones }))
      .toMatchObject({ act: true, kind: 'milestone', milestone: 'streak', count: 7 })
  })
})

describe('markMilestone', () => {
  it('keeps the newest marks past the limit', () => {
    let acquaintance = createAcquaintance()
    for (const id of ['a', 'b', 'c'])
      acquaintance = markMilestone(acquaintance, id, { maxMarked: 2 })

    expect(acquaintance.marked).toEqual(['b', 'c'])
  })

  it('marks a milestone once', () => {
    const acquaintance = markMilestone(createAcquaintance(), 'a')

    expect(markMilestone(acquaintance, 'a')).toBe(acquaintance)
  })
})
