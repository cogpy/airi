import type { HeldOpinion } from '@proj-airi/cognitive-airicog/affect'

/** Longest subject name quoted. A longer one is cut. */
const MAX_SUBJECT_LENGTH = 60

/** How a held attitude is worded in the line that the model reads. */
function phrase(attitude: number): string {
  if (attitude >= 0.6)
    return 'you love'
  if (attitude > 0)
    return 'you like'
  if (attitude <= -0.6)
    return 'you dislike'
  return 'you are not fond of'
}

/**
 * One line that tells the model how she has come to feel about subjects, for
 * the prompt. Returns `undefined` when she holds no opinion.
 *
 * The instruction is to let the opinion show when the subject comes up, not
 * to list it. A model told its opinions otherwise recites them.
 *
 * @example
 * describeOpinionsForPrompt([{ subject: 'minecraft', attitude: 0.7, confidence: 0.8 }])
 * // => 'Over past conversations, you have come to feel this way: you love "minecraft". Let it show when one of these subjects comes up. Do not list them.'
 */
export function describeOpinionsForPrompt(opinions: readonly HeldOpinion[]): string | undefined {
  if (opinions.length === 0)
    return undefined

  const feelings = opinions
    .map(opinion => `${phrase(opinion.attitude)} "${opinion.subject.slice(0, MAX_SUBJECT_LENGTH)}"`)
    .join(', ')
  return `Over past conversations, you have come to feel this way: ${feelings}. Let it show when one of these subjects comes up. Do not list them.`
}
