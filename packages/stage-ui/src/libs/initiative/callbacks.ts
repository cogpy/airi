import type { CuedEpisode } from '@proj-airi/cognitive-airicog/memory'

import type { ContextMessage } from '../../types/chat'

import { ContextUpdateStrategy } from '@proj-airi/server-sdk'
import { formatDistance } from 'date-fns'
import { nanoid } from 'nanoid'

/** Source id of the callback context, so the context store replaces or removes its own copy. */
export const CALLBACKS_CONTEXT_SOURCE_ID = 'memory-callbacks'

/** Longest remark quoted in a callback. A long remark is cut. */
const MAX_QUOTED_MEMORY = 160

function quote(text: string): string {
  return text.length > MAX_QUOTED_MEMORY ? `${text.slice(0, MAX_QUOTED_MEMORY)}…` : text
}

/**
 * Puts the older memories that a user message brought back into the chat
 * context, for the reply to that message. The model decides whether one fits.
 * It says whose words each memory is, so she does not quote the user's
 * remark as her own.
 *
 * @example
 * callbacksContextMessage([{ episode: { id: 'e1', atomId: 'my cat opens doors', at: 0, salience: 0.8 }, strength: 0.7, relevance: 0.5 }], 259_200_000)
 * // => { ..., text: 'Older memories that the user\'s message brings back...\n- 3 days ago, the user said: "my cat opens doors"' }
 */
export function callbacksContextMessage(recalled: readonly CuedEpisode[], now: number): ContextMessage {
  const lines = recalled.flatMap(({ episode }) => {
    if (episode.atomId === undefined)
      return []
    const ago = formatDistance(episode.at, now)
    return [episode.kind === 'reflection'
      ? `- ${ago} ago, you came to think: "${quote(episode.atomId)}"`
      : `- ${ago} ago, the user said: "${quote(episode.atomId)}"`]
  })

  return {
    id: nanoid(),
    contextId: CALLBACKS_CONTEXT_SOURCE_ID,
    lane: 'memory',
    strategy: ContextUpdateStrategy.ReplaceSelf,
    metadata: { source: { id: CALLBACKS_CONTEXT_SOURCE_ID } },
    text: [
      'Older memories that the user\'s message brings back. You can bring one up in your reply, in your own words, if it fits. Do not force it.',
      ...lines,
    ].join('\n'),
    createdAt: now,
  }
}
