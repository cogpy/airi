import type { MoodShift } from '@proj-airi/cognitive-airicog/affect'

import type { ContextMessage } from '../../types/chat'

import { ContextUpdateStrategy } from '@proj-airi/server-sdk'
import { nanoid } from 'nanoid'

/** Source id of the mood-shift context, so the context store replaces or removes its own copy. */
export const MOOD_SHIFT_CONTEXT_SOURCE_ID = 'user-mood-shift'

/**
 * Puts a noticed shift in the user's mood into the chat context, so her
 * replies can take it into account. It describes what the messages show. The
 * model decides what to do about it. Returns `undefined` when no shift is
 * noticed, which needs no note.
 *
 * @example
 * moodShiftContextMessage({ direction: 'lower', strength: 0.7, today: -0.4, usual: 0.2, evidence: 0.8 }, 0)?.text
 * // => 'Compared with most days, the user\'s messages today feel lower in mood. ...'
 */
export function moodShiftContextMessage(shift: MoodShift, now: number): ContextMessage | undefined {
  if (shift.direction === 'none')
    return undefined

  return {
    id: nanoid(),
    contextId: MOOD_SHIFT_CONTEXT_SOURCE_ID,
    lane: 'memory',
    strategy: ContextUpdateStrategy.ReplaceSelf,
    metadata: { source: { id: MOOD_SHIFT_CONTEXT_SOURCE_ID } },
    text: shift.direction === 'lower'
      ? 'Compared with most days, the user\'s messages today feel lower in mood. This is a reading of their messages, not something they said. Do not tell them how they feel.'
      : 'Compared with most days, the user\'s messages today feel brighter in mood. This is a reading of their messages, not something they said.',
    createdAt: now,
  }
}
