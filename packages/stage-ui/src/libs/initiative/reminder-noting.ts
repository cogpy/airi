import type { Reminder } from '@proj-airi/cognitive-airicog/memory'
import type { Conversation } from '@proj-airi/core-agent'

import { format, formatDistance } from 'date-fns'
import { trimEnd, trimStart } from 'es-toolkit'

/** A reminder found in a remark: what to remind the user of, and how many minutes ahead. */
export interface ReminderNote {
  what: string
  minutesFromNow: number
}

/**
 * Builds the one-shot request that finds a request for a reminder in a
 * remark, for cards that opt into `initiative.remind`.
 *
 * The model gets the local time, so it can resolve "at nine" or "tomorrow",
 * and it answers with minutes from now, which needs no date parsing here.
 */
export function reminderNotingConversation(remark: string, now: number): Conversation {
  return {
    turns: [
      {
        type: 'system',
        id: 'reminder-noting-instructions',
        authority: 'system',
        content: [{
          type: 'text',
          text: 'The user\'s message can ask to be reminded of something at a later time, '
            + 'for example in half an hour or tomorrow at nine. '
            + `The local time now is ${format(now, 'EEEE, d MMMM yyyy, HH:mm')}. `
            + 'If the message asks for a reminder, reply with one line: the number of minutes from now until that time, '
            + 'a vertical bar, and what to remind them of in two to eight lowercase words (for example: 30 | take the pizza out). '
            + 'If it asks for none, or the time is unknown or already past, reply with: none',
        }],
      },
      {
        type: 'user',
        id: 'reminder-noting-remark',
        content: [{ type: 'text', text: remark }],
      },
    ],
  }
}

/** Quotes a model puts before a value. */
const LEADING_MARKS = ['"', '\'', '“', '‘', '`']
/** Quotes and sentence punctuation a model puts after a value. */
const TRAILING_MARKS = ['"', '\'', '”', '’', '`', '.', '!', '?']

/**
 * Reads the model's reply as a reminder, or `undefined` when the remark asked
 * for none or the reply is not in the asked form.
 *
 * @example
 * parseReminderNote('30 | take the pizza out')
 * // => { what: 'take the pizza out', minutesFromNow: 30 }
 *
 * @example
 * parseReminderNote('None')
 * // => undefined
 */
export function parseReminderNote(reply: string): ReminderNote | undefined {
  const firstLine = reply.trim().split('\n')[0] ?? ''
  const bar = firstLine.indexOf('|')
  if (bar < 0)
    return undefined

  // Character trims, not an anchored regular expression: the reply comes from
  // a model, and `[…]+$` is retried from every position of a long run.
  const minutesFromNow = Number.parseFloat(trimStart(firstLine.slice(0, bar).trim(), LEADING_MARKS))
  const what = trimEnd(trimStart(firstLine.slice(bar + 1).trim(), LEADING_MARKS), TRAILING_MARKS)
    .trim()
    .toLowerCase()

  if (!Number.isFinite(minutesFromNow) || minutesFromNow <= 0 || !what || what === 'none')
    return undefined

  return { what, minutesFromNow }
}

/** Most reminders listed in the prompt. The soonest come first. */
const MAX_LISTED_REMINDERS = 5

/**
 * Tells the model that she keeps reminders, and which ones she holds, for
 * cards that opt into `initiative.remind`. Without it, a model can refuse a
 * request that the character does in fact keep.
 *
 * @example
 * describeRemindersForPrompt([{ id: 'r1', what: 'take the pizza out', dueAt: 1_800_000, notedAt: 0 }], 0)
 * // => 'You keep reminders for the user. ...\nReminders you hold now:\n- in 30 minutes: "take the pizza out"'
 */
export function describeRemindersForPrompt(reminders: readonly Reminder[], now: number): string {
  const lines = [...reminders]
    .sort((a, b) => a.dueAt - b.dueAt)
    .slice(0, MAX_LISTED_REMINDERS)
    .map(reminder => reminder.dueAt > now
      ? `- in ${formatDistance(now, reminder.dueAt)}: "${reminder.what}"`
      : `- due now: "${reminder.what}"`)

  return [
    'You keep reminders for the user. When the user asks you to remind them of something at a later time, you can agree. You are told when the time comes, and you remind them then.',
    ...(lines.length > 0 ? ['Reminders you hold now:', ...lines] : []),
  ].join('\n')
}
