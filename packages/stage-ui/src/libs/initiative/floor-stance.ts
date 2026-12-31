import type { FloorStance } from '@proj-airi/cognitive-airicog/initiative'

import type { ContextMessage } from '../../types/chat'

import { ContextUpdateStrategy } from '@proj-airi/server-sdk'
import { nanoid } from 'nanoid'

/** Source id of the stance context, so the context store replaces or removes its own copy. */
export const FLOOR_STANCE_CONTEXT_SOURCE_ID = 'floor-stance'

/**
 * Her share of the effort at or above which she has said most of what was
 * said. More talk from her then helps less than a question.
 */
const MOSTLY_HERS = 0.8

/**
 * Puts who carries the conversation into the chat context, for the reply to
 * the user's message. It describes the situation. The model decides what to
 * do about it. Returns `undefined` for a balanced conversation, which needs
 * no note.
 *
 * @example
 * floorStanceContextMessage({ stance: 'follow', theirEffort: 0.8, herEffort: 0.4, share: 0.33, confidence: 0.8, pace: 0.7 }, 0)?.text
 * // => 'The user is carrying the conversation: their last turns were long or asked you things. Stay with what they bring.'
 */
export function floorStanceContextMessage(stance: FloorStance, now: number): ContextMessage | undefined {
  if (stance.stance === 'balanced')
    return undefined

  const text = stance.stance === 'follow'
    ? 'The user is carrying the conversation: their last turns were long or asked you things. Stay with what they bring.'
    : [
        'For the last few turns, the user has answered briefly. The conversation rests on you now.',
        stance.share >= MOSTLY_HERS
          ? 'You have said most of what was said, so a question to them can do more than more talk from you.'
          : 'You can bring in something of your own, or ask them something.',
      ].join(' ')

  return {
    id: nanoid(),
    contextId: FLOOR_STANCE_CONTEXT_SOURCE_ID,
    lane: 'memory',
    strategy: ContextUpdateStrategy.ReplaceSelf,
    metadata: { source: { id: FLOOR_STANCE_CONTEXT_SOURCE_ID } },
    text,
    createdAt: now,
  }
}

/**
 * What she said in a reply, without the `<|...|>` markers she writes for her
 * expression and actions. The effort of her turn is in what she said.
 *
 * Index scans, not a regular expression: the reply comes from a model, and a
 * pattern that looks for the end of each marker is retried for every opening.
 *
 * @example
 * spokenText('<|ACT:{"emotion":"happy"}|> Hi there!')
 * // => ' Hi there!'
 */
export function spokenText(reply: string): string {
  let spoken = ''
  let from = 0

  while (from < reply.length) {
    const open = reply.indexOf('<|', from)
    if (open < 0)
      break
    const close = reply.indexOf('|>', open + 2)
    if (close < 0)
      break
    spoken += reply.slice(from, open)
    from = close + 2
  }

  return spoken + reply.slice(from)
}
