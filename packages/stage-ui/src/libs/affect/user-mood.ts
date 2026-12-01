import type { AffectiveEvent } from '@proj-airi/cognitive-airicog/affect'
import type { Conversation } from '@proj-airi/core-agent'

import { createDefaultMoodConfig } from '@proj-airi/cognitive-airicog/affect'
import { trimEnd, trimStart } from 'es-toolkit'

import { Emotion } from '../../constants/emotions'

/**
 * The feelings a user message can show, by the word the model answers with.
 * `think` and `question` are display states of the character, not feelings,
 * so they are not offered.
 */
const USER_MOODS: ReadonlyMap<string, Emotion> = new Map([
  ['happy', Emotion.Happy],
  ['sad', Emotion.Sad],
  ['angry', Emotion.Angry],
  ['awkward', Emotion.Awkward],
  ['curious', Emotion.Curious],
  ['surprised', Emotion.Surprise],
  ['neutral', Emotion.Neutral],
])

/**
 * Builds the one-shot request that names the feeling of a user message, for
 * cards that opt into `initiative.empathy`.
 */
export function userMoodConversation(remark: string): Conversation {
  return {
    turns: [
      {
        type: 'system',
        id: 'user-mood-instructions',
        authority: 'system',
        content: [{
          type: 'text',
          text: `Name the feeling that the user's message shows, as one word from this list: ${[...USER_MOODS.keys()].join(', ')}. Reply with the word only.`,
        }],
      },
      {
        type: 'user',
        id: 'user-mood-remark',
        content: [{ type: 'text', text: remark }],
      },
    ],
  }
}

/** Quotes a model puts before a word. */
const LEADING_MARKS = ['"', '\'', '“', '‘', '`', '*']
/** Quotes and sentence punctuation a model puts after a word. */
const TRAILING_MARKS = ['"', '\'', '”', '’', '`', '*', '.', '!', '?', ',']

/**
 * Reads the model's reply as a feeling, or `undefined` when the reply is not
 * one of the offered words.
 *
 * @example
 * parseUserMood('Sad.')
 * // => Emotion.Sad
 */
export function parseUserMood(reply: string): Emotion | undefined {
  const firstWord = reply.trim().split(/\s/, 1)[0] ?? ''
  // Character trims, not an anchored regular expression: the reply comes from
  // a model, and `[…]+$` is retried from every position of a long run.
  const word = trimEnd(trimStart(firstWord, LEADING_MARKS), TRAILING_MARKS).toLowerCase()
  return USER_MOODS.get(word)
}

/**
 * The share of a user's feeling that she takes on: the valence scaled by
 * `strength`, and the arousal moved from rest toward the user's by `strength`.
 *
 * @example
 * contagionEvent({ valence: -0.7, arousal: 0.25 }, 0.5)
 * // => { valence: -0.35, arousal: 0.275 }
 */
export function contagionEvent(event: AffectiveEvent, strength: number = 0.5): AffectiveEvent {
  const share = Math.min(1, Math.max(0, strength))
  const resting = createDefaultMoodConfig().baselineArousal
  // Without an arousal, the mood module reads the strength of the valence as arousal.
  const arousal = event.arousal ?? Math.abs(event.valence)
  return {
    valence: event.valence * share,
    arousal: resting + (arousal - resting) * share,
  }
}
