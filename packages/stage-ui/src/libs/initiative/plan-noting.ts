import type { Conversation } from '@proj-airi/core-agent'

import { format } from 'date-fns'
import { trimEnd, trimStart } from 'es-toolkit'

/** A plan found in a remark: what is coming up, and how many hours ahead it starts. */
export interface PlanNote {
  what: string
  hoursFromNow: number
}

/**
 * Builds the one-shot request that finds something coming up in a remark, for
 * cards that opt into `initiative.anticipate`.
 *
 * The answer becomes a plan the character asks about after it is over. The
 * model gets the local time, so it can resolve "tomorrow" or "on Friday", and
 * it answers with hours from now, which needs no date parsing here.
 */
export function planNotingConversation(remark: string, now: number): Conversation {
  return {
    turns: [
      {
        type: 'system',
        id: 'plan-noting-instructions',
        authority: 'system',
        content: [{
          type: 'text',
          text: 'The user\'s message can mention something that is coming up for them at a later time, '
            + 'for example an interview tomorrow or a trip on Friday. '
            + `The local time now is ${format(now, 'EEEE, d MMMM yyyy, HH:mm')}. `
            + 'If the message mentions one, reply with one line: the number of hours from now until it starts, '
            + 'a vertical bar, and what it is in two to six lowercase words (for example: 20 | job interview). '
            + 'If it mentions none, or its time is unknown or already past, reply with: none',
        }],
      },
      {
        type: 'user',
        id: 'plan-noting-remark',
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
 * Reads the model's reply as a plan, or `undefined` when the remark had none
 * or the reply is not in the asked form.
 *
 * @example
 * parsePlanNote('20 | job interview')
 * // => { what: 'job interview', hoursFromNow: 20 }
 *
 * @example
 * parsePlanNote('None')
 * // => undefined
 */
export function parsePlanNote(reply: string): PlanNote | undefined {
  const firstLine = reply.trim().split('\n')[0] ?? ''
  const bar = firstLine.indexOf('|')
  if (bar < 0)
    return undefined

  // Character trims, not an anchored regular expression: the reply comes from
  // a model, and `[…]+$` is retried from every position of a long run.
  const hoursFromNow = Number.parseFloat(trimStart(firstLine.slice(0, bar).trim(), LEADING_MARKS))
  const what = trimEnd(trimStart(firstLine.slice(bar + 1).trim(), LEADING_MARKS), TRAILING_MARKS)
    .trim()
    .toLowerCase()

  if (!Number.isFinite(hoursFromNow) || hoursFromNow <= 0 || !what || what === 'none')
    return undefined

  return { what, hoursFromNow }
}
