/**
 * AiriCog Cued Recall
 *
 * `recall` ranks what the character still holds by how firmly she holds it.
 * This module asks a narrower question: given what the other party just said,
 * which older memories does it bring back? A memory that comes back can turn
 * into a callback, such as "like that time you...".
 *
 * Matching is by shared terms, with no model and no embedding. It is a
 * heuristic: it finds a memory that uses the same words, not one that only
 * means the same thing. Named subjects (short noun phrases) match far better
 * than raw remarks.
 */

import type { Episode, MemoryConfig, RecalledEpisode } from './episodic'

import { recall } from './episodic'

/**
 * English words too common to tie a remark to a memory. Other languages rely
 * on the minimum term length and on bigrams.
 */
const STOPWORDS: ReadonlySet<string> = new Set([
  'about',
  'after',
  'again',
  'also',
  'and',
  'are',
  'because',
  'been',
  'but',
  'can',
  'could',
  'did',
  'does',
  'dont',
  'for',
  'from',
  'had',
  'has',
  'have',
  'her',
  'his',
  'how',
  'its',
  'just',
  'like',
  'more',
  'not',
  'now',
  'one',
  'our',
  'out',
  'really',
  'she',
  'some',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'they',
  'this',
  'too',
  'very',
  'was',
  'were',
  'what',
  'when',
  'which',
  'who',
  'will',
  'with',
  'would',
  'you',
  'your',
])

/** Scripts written without spaces between words. Their terms are character bigrams. */
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/** Splits text into runs of letters and digits. */
const TERM_RUN = /[\p{L}\p{N}]+/gu

/** Shortest word of a spaced script that counts as a term. */
const MIN_WORD_LENGTH = 3

/**
 * The terms of a text that can tie it to another text.
 *
 * - A word of a spaced script counts when it has at least three characters
 *   and is not a common English word.
 * - A run of an unspaced script, such as Chinese or Japanese, gives its
 *   character bigrams.
 *
 * @example
 * cueTerms('My cat learned to open doors!')
 * // => Set { 'cat', 'learned', 'open', 'doors' }
 */
export function cueTerms(text: string): Set<string> {
  const terms = new Set<string>()

  for (const [run] of text.normalize('NFKC').toLowerCase().matchAll(TERM_RUN)) {
    if (UNSPACED_SCRIPT.test(run)) {
      const characters = [...run]
      for (let index = 0; index + 1 < characters.length; index++)
        terms.add(characters[index]! + characters[index + 1]!)
      continue
    }
    if (run.length >= MIN_WORD_LENGTH && !STOPWORDS.has(run))
      terms.add(run)
  }

  return terms
}

/**
 * How much two term sets share, `0` to `1`: the cosine of their binary
 * vectors, `|A ∩ B| / sqrt(|A| × |B|)`. A short text and a long one that
 * share a term still score. An overlap of the union scores them near zero.
 */
export function cueRelevance(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0)
    return 0

  let shared = 0
  for (const term of a) {
    if (b.has(term))
      shared++
  }

  return shared / Math.sqrt(a.size * b.size)
}

export interface CueConfig {
  /**
   * Youngest memory that can come back. A younger one is part of the current
   * thread, so recalling it is not a callback.
   *
   * @default 600000
   */
  minAgeMs: number
  /**
   * Relevance below which a memory does not come back, `0` to `1`.
   *
   * @default 0.15
   */
  minRelevance: number
  /**
   * Most memories that come back for one cue.
   *
   * @default 3
   */
  limit: number
}

export function createDefaultCueConfig(): CueConfig {
  return {
    minAgeMs: 600_000,
    minRelevance: 0.15,
    limit: 3,
  }
}

/** A memory that a cue brought back. */
export interface CuedEpisode extends RecalledEpisode {
  /** How much the memory and the cue share, `0` to `1`. */
  relevance: number
}

/**
 * The older memories that `cue` brings back, most apt first: by relevance
 * times how firmly each one is held. Memories she no longer holds, memories
 * without a subject, and memories younger than `minAgeMs` do not come back.
 * Nothing comes back when nothing is relevant enough.
 */
export function recallForCue(
  episodes: readonly Episode[],
  cue: string,
  now: number,
  config: Partial<CueConfig & MemoryConfig> = {},
): CuedEpisode[] {
  const resolved = { ...createDefaultCueConfig(), ...config }
  const cueSet = cueTerms(cue)
  if (cueSet.size === 0 || resolved.limit <= 0)
    return []

  const cued: CuedEpisode[] = []
  for (const held of recall(episodes, now, config)) {
    const { episode } = held
    if (episode.atomId === undefined || now - episode.at < resolved.minAgeMs)
      continue

    const relevance = cueRelevance(cueSet, cueTerms(episode.atomId))
    if (relevance >= resolved.minRelevance)
      cued.push({ ...held, relevance })
  }

  return cued
    .sort((a, b) => b.relevance * b.strength - a.relevance * a.strength)
    .slice(0, resolved.limit)
}
