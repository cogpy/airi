/**
 * AiriCog Reminders
 *
 * Anticipation keeps what the other party said was coming up for them. A
 * reminder is what they asked the character to tell them at a later time.
 * It is a promise, so its moment is exact: before its time it is nothing,
 * and at its time it is due at once.
 *
 * A reminder that was not given on time is still worth giving for some
 * hours, with a word that it is late. After that, it is dropped.
 *
 * Like the rest of the memory module, it does no storage and no language work.
 * A caller extracts the request and its time from a remark, and stores the result.
 */

import type { InitiativeReminder } from '../initiative/initiative'

/** Something the other party asked to be reminded of. */
export interface Reminder {
  id: string
  /** What to remind them of, in a few words. */
  what: string
  /** Epoch milliseconds at which to remind them. */
  dueAt: number
  /** Epoch milliseconds at which they asked. */
  notedAt: number
}

export interface ReminderConfig {
  /**
   * Time after `dueAt` at which the aptness of a late reminder falls to ~37%.
   * At the default, she still gives a reminder that is half a day late, and
   * not one that is a day late.
   *
   * @default 43200000
   */
  lateWindowMs: number
  /**
   * Aptness below which a late reminder is dropped, `0` to `1`.
   *
   * @default 0.05
   */
  retentionFloor: number
  /**
   * Longest time ahead a reminder can be set, in minutes.
   *
   * @default 43200
   */
  maxHorizonMinutes: number
  /**
   * Longest description kept, in characters. A longer one is the extractor
   * answering the remark, not naming the reminder.
   *
   * @default 160
   */
  maxWhatLength: number
}

export function createDefaultReminderConfig(): ReminderConfig {
  return {
    lateWindowMs: 43_200_000,
    retentionFloor: 0.05,
    maxHorizonMinutes: 43_200,
    maxWhatLength: 160,
  }
}

/**
 * Builds a reminder from what an extractor found in a remark, or `undefined`
 * when the result is not a usable reminder.
 *
 * @example
 * createReminder({ id: 'r1', what: 'call the dentist', minutesFromNow: 30 }, 0)
 * // => { id: 'r1', what: 'call the dentist', dueAt: 1800000, notedAt: 0 }
 */
export function createReminder(
  found: { id: string, what: string, minutesFromNow: number },
  now: number,
  config: Partial<ReminderConfig> = {},
): Reminder | undefined {
  const resolved = { ...createDefaultReminderConfig(), ...config }
  const what = found.what.trim()

  if (!what || what.length > resolved.maxWhatLength)
    return undefined
  if (!Number.isFinite(found.minutesFromNow) || found.minutesFromNow <= 0 || found.minutesFromNow > resolved.maxHorizonMinutes)
    return undefined

  return { id: found.id, what, dueAt: now + found.minutesFromNow * 60_000, notedAt: now }
}

/**
 * How apt giving a reminder is now, `0` to `1`.
 *
 * Zero before its time. At its time it is 1, and then it decays,
 * `exp(-late / lateWindowMs)`: a reminder is worth less the later it comes.
 */
export function reminderSalience(
  reminder: Reminder,
  now: number,
  config: Partial<ReminderConfig> = {},
): number {
  const resolved = { ...createDefaultReminderConfig(), ...config }
  const lateMs = now - reminder.dueAt

  if (!Number.isFinite(lateMs) || lateMs < 0)
    return 0
  if (resolved.lateWindowMs <= 0)
    return lateMs === 0 ? 1 : 0

  return Math.exp(-lateMs / resolved.lateWindowMs)
}

/** Whether a reminder is still worth keeping: its time is ahead, or giving it late is still apt. */
export function shouldRetainReminder(
  reminder: Reminder,
  now: number,
  config: Partial<ReminderConfig> = {},
): boolean {
  const resolved = { ...createDefaultReminderConfig(), ...config }

  if (now < reminder.dueAt)
    return true

  return reminderSalience(reminder, now, resolved) >= resolved.retentionFloor
}

/**
 * Offers the reminders whose time has come as things the character gives.
 *
 * This is what closes the loop with `initiative`: the aptness becomes the
 * salience of a `reminder` act. Reminders still ahead are left out.
 */
export function asInitiativeReminders(
  reminders: readonly Reminder[],
  now: number,
  config: Partial<ReminderConfig> = {},
): InitiativeReminder[] {
  const due: InitiativeReminder[] = []

  for (const reminder of reminders) {
    const salience = reminderSalience(reminder, now, config)
    if (salience > 0)
      due.push({ id: reminder.id, what: reminder.what, salience, lateMs: now - reminder.dueAt })
  }

  return due
}
