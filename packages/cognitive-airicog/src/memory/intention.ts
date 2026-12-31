/**
 * AiriCog Intentions
 *
 * A reflection is what the character came to understand. An intention is
 * what she then wants to do about it: a question she wants to ask, something
 * she wants to tell, a subject she wants to come back to. It is hers. Nobody
 * asked for it.
 *
 * An intention ripens before she acts on it, so she does not say it in the
 * same breath in which she formed it. Then it fades over days, because a wish
 * nobody acted on stops being one.
 *
 * Like the rest of the memory module, it does no storage and asks no model.
 * The caller sends {@link intentionPrompt} to a model, and stores the result.
 */

import type { InitiativeIntention } from '../initiative/initiative'
import type { Episode } from './episodic'

import { parseReflection } from './reflection'

/** Something the character decided she wants to do. */
export interface Intention {
  id: string
  /** What she wants to do, in her own words. */
  what: string
  /** Epoch milliseconds at which she formed it. */
  at: number
}

export interface IntentionConfig {
  /**
   * Time after forming at which an intention is ~63% ready to act on.
   *
   * @default 600000
   */
  ripenMs: number
  /**
   * Time after forming at which an intention has faded to ~37%. Raise it for
   * a character who holds on to what she wants.
   *
   * @default 259200000
   */
  lifeMs: number
  /**
   * Fading below which an intention is dropped, `0` to `1`.
   *
   * @default 0.05
   */
  retentionFloor: number
  /**
   * Most intentions formed at one time.
   *
   * @default 2
   */
  maxFormed: number
  /**
   * Most intentions held. The oldest go first.
   *
   * @default 5
   */
  maxHeld: number
}

export function createDefaultIntentionConfig(): IntentionConfig {
  return {
    ripenMs: 600_000,
    lifeMs: 259_200_000,
    retentionFloor: 0.05,
    maxFormed: 2,
    maxHeld: 5,
  }
}

/**
 * Builds the request that asks a model what the character now wants to do.
 *
 * `describe` turns an episode into the text the model reads. An episode it
 * returns nothing for is left out.
 */
export function intentionPrompt(
  sources: readonly Episode[],
  describe: (episode: Episode) => string | undefined,
  options: { characterName?: string, maxIntentions?: number } = {},
): string {
  const maxIntentions = options.maxIntentions ?? createDefaultIntentionConfig().maxFormed
  const who = options.characterName ? `You are ${options.characterName}. ` : ''
  const lines = sources
    .map(describe)
    .filter((text): text is string => typeof text === 'string' && text.trim().length > 0)
    .map(text => `- ${text.trim().replace(/\s+/g, ' ')}`)

  return [
    `${who}Here is what happened in the conversation recently, oldest first:`,
    ...lines,
    '',
    'Is there something you now want to do later, of your own accord? For example a question you want to ask them, something you want to tell them, or a subject you want to come back to.',
    `Write at most ${maxIntentions} such intentions, one per line, each a short sentence in the first person that starts with "I want to".`,
    'Write only the intentions. If there is nothing you want, reply with: none',
  ].join('\n')
}

/**
 * Reads the intentions out of a model's reply. The reply has the same form
 * as a reflection: one item per line, or `none`.
 *
 * @example
 * parseIntentions('- I want to ask how the interview went.\nnone')
 * // => ['I want to ask how the interview went.']
 */
export function parseIntentions(reply: string, maxIntentions: number = createDefaultIntentionConfig().maxFormed): string[] {
  return parseReflection(reply, maxIntentions)
}

/** Lays down what she wants as intentions formed at `at`. */
export function formIntentions(whats: readonly string[], at: number): Intention[] {
  return whats.map((what, index) => ({ id: `intention_${at}_${index}`, what, at }))
}

/**
 * Adds newly formed intentions to the ones she holds. An intention she
 * already holds in the same words is formed again, so the new one replaces
 * it. Past `maxHeld`, the oldest go.
 */
export function holdIntentions(
  held: readonly Intention[],
  formed: readonly Intention[],
  config: Partial<IntentionConfig> = {},
): Intention[] {
  const { maxHeld } = { ...createDefaultIntentionConfig(), ...config }
  const again = new Set(formed.map(intention => intention.what.toLowerCase()))

  return [...held.filter(intention => !again.has(intention.what.toLowerCase())), ...formed]
    .sort((a, b) => a.at - b.at)
    .slice(-Math.max(0, maxHeld))
}

/**
 * How ready she is to act on an intention now, `0` to `1`.
 *
 * The product of ripening, `1 - exp(-age / ripenMs)`, and fading,
 * `exp(-age / lifeMs)`. It rises within minutes and falls over days.
 */
export function intentionSalience(
  intention: Intention,
  now: number,
  config: Partial<IntentionConfig> = {},
): number {
  const resolved = { ...createDefaultIntentionConfig(), ...config }
  const ageMs = now - intention.at

  if (!Number.isFinite(ageMs) || ageMs <= 0)
    return 0

  const ripe = resolved.ripenMs <= 0 ? 1 : 1 - Math.exp(-ageMs / resolved.ripenMs)
  const fresh = resolved.lifeMs <= 0 ? 0 : Math.exp(-ageMs / resolved.lifeMs)

  return ripe * fresh
}

/** Whether an intention is still worth holding: it has not faded below the floor. */
export function shouldRetainIntention(
  intention: Intention,
  now: number,
  config: Partial<IntentionConfig> = {},
): boolean {
  const resolved = { ...createDefaultIntentionConfig(), ...config }
  const ageMs = now - intention.at

  if (!(ageMs > 0))
    return true
  if (resolved.lifeMs <= 0)
    return false

  return Math.exp(-ageMs / resolved.lifeMs) >= resolved.retentionFloor
}

/**
 * Offers the intentions she holds as things she can act on in a lull.
 *
 * This is what closes the loop with `initiative`: how ready she is becomes
 * the salience of acting on it. Intentions formed this instant are left out.
 */
export function asInitiativeIntentions(
  intentions: readonly Intention[],
  now: number,
  config: Partial<IntentionConfig> = {},
): InitiativeIntention[] {
  const offered: InitiativeIntention[] = []

  for (const intention of intentions) {
    const salience = intentionSalience(intention, now, config)
    if (salience > 0)
      offered.push({ id: intention.id, what: intention.what, salience })
  }

  return offered
}
