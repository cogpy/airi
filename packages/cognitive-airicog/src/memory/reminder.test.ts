import type { Reminder } from './reminder'

import { describe, expect, it } from 'vitest'

import { decideInitiative } from '../initiative/initiative'
import { asInitiativeReminders, createDefaultReminderConfig, createReminder, reminderSalience, shouldRetainReminder } from './reminder'

const MINUTE = 60_000
const HOUR = 3_600_000
const NOW = 10_000_000

function dueAt(at: number): Reminder {
  return { id: 'reminder-1', what: 'call the dentist', dueAt: at, notedAt: at - HOUR }
}

describe('createReminder', () => {
  it('dates the reminder from the minutes ahead', () => {
    expect(createReminder({ id: 'r', what: ' call the dentist ', minutesFromNow: 30 }, NOW))
      .toEqual({ id: 'r', what: 'call the dentist', dueAt: NOW + 30 * MINUTE, notedAt: NOW })
  })

  it('refuses a time that is not ahead, not a number, or too far ahead', () => {
    const { maxHorizonMinutes } = createDefaultReminderConfig()

    expect(createReminder({ id: 'r', what: 'x', minutesFromNow: 0 }, NOW)).toBeUndefined()
    expect(createReminder({ id: 'r', what: 'x', minutesFromNow: -5 }, NOW)).toBeUndefined()
    expect(createReminder({ id: 'r', what: 'x', minutesFromNow: Number.NaN }, NOW)).toBeUndefined()
    expect(createReminder({ id: 'r', what: 'x', minutesFromNow: maxHorizonMinutes + 1 }, NOW)).toBeUndefined()
  })

  it('refuses an empty or overlong description', () => {
    expect(createReminder({ id: 'r', what: '   ', minutesFromNow: 5 }, NOW)).toBeUndefined()
    expect(createReminder({ id: 'r', what: 'x'.repeat(500), minutesFromNow: 5 }, NOW)).toBeUndefined()
  })
})

describe('reminderSalience', () => {
  it('is zero before its time', () => {
    expect(reminderSalience(dueAt(NOW + MINUTE), NOW)).toBe(0)
  })

  it('is whole at its time, and less the later it comes', () => {
    const { lateWindowMs } = createDefaultReminderConfig()

    expect(reminderSalience(dueAt(NOW), NOW)).toBe(1)
    expect(reminderSalience(dueAt(NOW - lateWindowMs), NOW)).toBeCloseTo(Math.exp(-1))
  })
})

describe('shouldRetainReminder', () => {
  it('keeps a reminder that is ahead, and drops one that is days late', () => {
    expect(shouldRetainReminder(dueAt(NOW + 100 * HOUR), NOW)).toBe(true)
    expect(shouldRetainReminder(dueAt(NOW - HOUR), NOW)).toBe(true)
    expect(shouldRetainReminder(dueAt(NOW - 72 * HOUR), NOW)).toBe(false)
  })
})

describe('asInitiativeReminders', () => {
  it('offers only the reminders whose time has come, with how late they are', () => {
    const due = asInitiativeReminders([
      { ...dueAt(NOW + MINUTE), id: 'ahead' },
      { ...dueAt(NOW - 2 * MINUTE), id: 'due' },
    ], NOW)

    expect(due.map(reminder => reminder.id)).toEqual(['due'])
    expect(due[0]?.lateMs).toBe(2 * MINUTE)
  })

  it('feeds a reminder at its time, after a short pause', () => {
    const reminder = createReminder({ id: 'reminder-1', what: 'call the dentist', minutesFromNow: 30 }, NOW)
    if (!reminder)
      throw new Error('the reminder was not set')

    const afterPause = (now: number) => decideInitiative({ now, lastInteractionAt: now - 10_000, candidates: [], reminders: asInitiativeReminders([reminder], now) })

    expect(afterPause(NOW + 29 * MINUTE).act).toBe(false)
    expect(afterPause(NOW + 30 * MINUTE)).toMatchObject({ act: true, kind: 'reminder', what: 'call the dentist', lateMs: 0 })
    // Half a day late she still gives it. Two days late she does not.
    expect(afterPause(NOW + 12 * HOUR)).toMatchObject({ act: true, kind: 'reminder' })
    expect(afterPause(NOW + 48 * HOUR).act).toBe(false)
  })
})
