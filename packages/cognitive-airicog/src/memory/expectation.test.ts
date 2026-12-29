import type { SubjectHabits } from './expectation'

import { describe, expect, it } from 'vitest'

import { decideInitiative } from '../initiative/initiative'
import { createDefaultExpectationConfig, createSubjectHabits, missingSubjects, noteAsked, noteSubject, subjectSurprise } from './expectation'

/** Habits after `days` days on which each of `subjects` came up, starting at day 1. */
function habitsAfter(days: number, subjects: readonly string[], from: SubjectHabits = createSubjectHabits()): SubjectHabits {
  let habits = from
  const start = (from.lastDay ?? 0) + 1
  for (let day = start; day < start + days; day += 1) {
    for (const subject of subjects)
      habits = noteSubject(habits, subject, day)
  }
  return habits
}

describe('noteSubject', () => {
  it('counts a subject once a day', () => {
    let habits = noteSubject(createSubjectHabits(), 'work', 1)
    habits = noteSubject(habits, 'work', 1)
    habits = noteSubject(habits, ' work ', 1)

    expect(habits.days).toBe(1)
    expect(habits.subjects).toEqual([{ subject: 'work', weight: 1, lastDay: 1 }])
  })

  it('ages every weight when a new day starts', () => {
    const { retention } = createDefaultExpectationConfig()
    let habits = noteSubject(createSubjectHabits(), 'work', 1)
    habits = noteSubject(habits, 'the cat', 1)
    habits = noteSubject(habits, 'work', 2)

    expect(habits.days).toBeCloseTo(1 + retention)
    expect(habits.subjects.find(habit => habit.subject === 'work')?.weight).toBeCloseTo(1 + retention)
    expect(habits.subjects.find(habit => habit.subject === 'the cat')?.weight).toBeCloseTo(retention)
  })

  it('does not count the days without a conversation', () => {
    let habits = noteSubject(createSubjectHabits(), 'work', 1)
    habits = noteSubject(habits, 'work', 30)

    expect(habits.days).toBeCloseTo(1 + createDefaultExpectationConfig().retention)
  })

  it('reads a day before the last one as the same day', () => {
    let habits = noteSubject(createSubjectHabits(), 'work', 5)
    habits = noteSubject(habits, 'the cat', 4)

    expect(habits.days).toBe(1)
    expect(habits.lastDay).toBe(5)
    expect(habits.subjects.map(habit => habit.lastDay)).toEqual([5, 5])
  })

  it('changes nothing for a blank or overlong subject, or a day that is not a number', () => {
    const habits = noteSubject(createSubjectHabits(), 'work', 1)

    expect(noteSubject(habits, '   ', 2)).toBe(habits)
    expect(noteSubject(habits, 'x'.repeat(500), 2)).toBe(habits)
    expect(noteSubject(habits, 'the cat', Number.NaN)).toBe(habits)
  })

  it('keeps the subjects that come up most when over the limit', () => {
    let habits = habitsAfter(3, ['work'])
    habits = noteSubject(habits, 'the cat', 4)
    habits = noteSubject(habits, 'dinner', 4, { maxSubjects: 2 })

    expect(habits.subjects.map(habit => habit.subject)).toContain('work')
    expect(habits.subjects).toHaveLength(2)
  })

  it('lowers the running novelty as known subjects come back', () => {
    const fresh = noteSubject(createSubjectHabits(), 'work', 1)
    const settled = habitsAfter(10, ['work'])

    expect(fresh.novelty).toBe(1)
    expect(settled.novelty).toBeLessThan(0.45)
  })
})

describe('subjectSurprise', () => {
  it('is not surprised before she knows the habits', () => {
    expect(subjectSurprise(createSubjectHabits(), 'chess', 1).surprise).toBe(0)
    expect(subjectSurprise(habitsAfter(1, ['work']), 'chess', 2).surprise).toBeLessThan(0.25)
  })

  it('is surprised by a new subject from someone who repeats their subjects', () => {
    const habits = habitsAfter(10, ['work', 'the cat'])
    const result = subjectSurprise(habits, 'chess', 11)

    expect(result.known).toBe(false)
    expect(result.surprise).toBeGreaterThan(0.6)
  })

  it('is not surprised by a new subject from someone who always brings new ones', () => {
    let habits = createSubjectHabits()
    for (let day = 1; day <= 10; day += 1)
      habits = noteSubject(habits, `subject ${day}`, day)

    expect(subjectSurprise(habits, 'chess', 11).surprise).toBeLessThan(0.1)
  })

  it('is not surprised by a subject of most days', () => {
    const habits = habitsAfter(10, ['work'])

    expect(subjectSurprise(habits, 'work', 11)).toMatchObject({ known: true, probability: 1, surprise: 0 })
  })

  it('is surprised by a subject that had become rare', () => {
    // It came up once, and then not for nine days of conversation.
    const habits = habitsAfter(9, ['work'], noteSubject(createSubjectHabits(), 'the old band', 1))
    const result = subjectSurprise(habits, 'the old band', 11)

    expect(result.known).toBe(true)
    expect(result.surprise).toBeGreaterThan(0.6)
  })

  it('is no surprise the second time on the same day', () => {
    const habits = noteSubject(habitsAfter(10, ['work']), 'chess', 11)

    expect(subjectSurprise(habits, 'chess', 11).surprise).toBe(0)
  })

  it('reads today apart from the days before it', () => {
    const before = habitsAfter(10, ['work', 'the cat'])
    // Today has started with another subject, so the weights have aged.
    const today = noteSubject(before, 'work', 11)

    expect(subjectSurprise(today, 'the cat', 11).probability).toBeCloseTo(subjectSurprise(before, 'the cat', 11).probability)
  })
})

describe('missingSubjects', () => {
  it('finds nothing missing before anything was said today', () => {
    expect(missingSubjects(habitsAfter(10, ['work']), 11)).toEqual([])
  })

  it('finds a subject of most days that has not come up today', () => {
    let habits = habitsAfter(10, ['work', 'the cat'])
    habits = noteSubject(habits, 'the cat', 11)
    habits = noteSubject(habits, 'dinner', 11)
    const missing = missingSubjects(habits, 11)

    expect(missing.map(entry => entry.subject)).toEqual(['work'])
    expect(missing[0]?.expectation).toBeGreaterThan(0.4)
  })

  it('expects more once more was said today', () => {
    const habits = habitsAfter(10, ['work', 'the cat'])
    const afterOne = noteSubject(habits, 'the cat', 11)
    const afterThree = noteSubject(noteSubject(afterOne, 'dinner', 11), 'the rain', 11)

    expect(missingSubjects(afterThree, 11)[0]!.expectation).toBeGreaterThan(missingSubjects(afterOne, 11)[0]!.expectation)
  })

  it('does not expect a subject of few days', () => {
    // "work" on each of ten days, "the gym" on two of them.
    let habits = createSubjectHabits()
    for (let day = 1; day <= 10; day += 1) {
      habits = noteSubject(habits, 'work', day)
      if (day % 5 === 0)
        habits = noteSubject(habits, 'the gym', day)
    }
    habits = noteSubject(habits, 'dinner', 11)

    expect(missingSubjects(habits, 11).map(entry => entry.subject)).toEqual(['work'])
  })

  it('does not expect anything before she knows the habits', () => {
    const habits = noteSubject(habitsAfter(1, ['work']), 'dinner', 2)

    expect(missingSubjects(habits, 2)).toEqual([])
  })

  it('leaves out a subject she already asked about today, and expects it again the next day', () => {
    let habits = noteSubject(habitsAfter(10, ['work']), 'dinner', 11)
    habits = noteAsked(habits, 'work', 11)

    expect(missingSubjects(habits, 11)).toEqual([])

    habits = noteSubject(habits, 'dinner', 12)
    expect(missingSubjects(habits, 12).map(entry => entry.subject)).toEqual(['work'])
  })

  it('asks about one missing subject a day', () => {
    let habits = noteSubject(habitsAfter(10, ['work', 'the cat']), 'dinner', 11)
    expect(missingSubjects(habits, 11)).toHaveLength(2)

    habits = noteAsked(habits, 'work', 11)

    expect(missingSubjects(habits, 11)).toEqual([])
  })

  it('lets a habit that stopped fade', () => {
    let habits = habitsAfter(10, ['work'])
    for (let day = 11; day <= 30; day += 1)
      habits = noteSubject(habits, 'the new job', day)
    habits = noteSubject(habits, 'dinner', 31)

    expect(missingSubjects(habits, 31).map(entry => entry.subject)).toEqual(['the new job'])
  })

  it('feeds a question about the missing subject once the conversation is quiet', () => {
    let habits = habitsAfter(10, ['work'])
    habits = noteSubject(noteSubject(habits, 'dinner', 11), 'the rain', 11)
    const now = 1_000_000

    expect(decideInitiative({ now, lastInteractionAt: now - 600_000, candidates: [], expected: missingSubjects(habits, 11) }))
      .toMatchObject({ act: true, kind: 'expected', topicAtomId: 'work' })
  })
})
