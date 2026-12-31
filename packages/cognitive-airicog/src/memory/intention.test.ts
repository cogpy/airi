import type { Episode } from './episodic'
import type { Intention } from './intention'

import { describe, expect, it } from 'vitest'

import { decideInitiative } from '../initiative/initiative'
import { asInitiativeIntentions, createDefaultIntentionConfig, formIntentions, holdIntentions, intentionPrompt, intentionSalience, parseIntentions, shouldRetainIntention } from './intention'

const MINUTE = 60_000
const DAY = 86_400_000
const NOW = 10_000_000_000

function formedAt(at: number, what = 'I want to ask about their sister.'): Intention {
  return { id: `intention_${at}_0`, what, at }
}

describe('intentionPrompt', () => {
  const sources: Episode[] = [
    { id: 'e1', atomId: 'my sister moved to Lisbon', at: 1, salience: 0.6 },
    { id: 'e2', at: 2, salience: 0.6 },
  ]

  it('quotes what happened and asks for her own wishes', () => {
    const prompt = intentionPrompt(sources, episode => episode.atomId, { characterName: 'Airi', maxIntentions: 1 })

    expect(prompt).toContain('You are Airi.')
    expect(prompt).toContain('- my sister moved to Lisbon')
    expect(prompt).toContain('at most 1 such intentions')
    expect(prompt).toContain('reply with: none')
  })

  it('leaves out an episode with nothing to describe', () => {
    const prompt = intentionPrompt(sources, episode => episode.atomId)

    expect(prompt.split('\n').filter(line => line.startsWith('- '))).toHaveLength(1)
  })
})

describe('parseIntentions', () => {
  it('reads one intention per line', () => {
    expect(parseIntentions('1. I want to ask about their sister.\n- "I want to show them a song."'))
      .toEqual(['I want to ask about their sister.', 'I want to show them a song.'])
  })

  it('reads none as no intention', () => {
    expect(parseIntentions('none')).toEqual([])
  })

  it('keeps at most the number asked for', () => {
    expect(parseIntentions('I want to a.\nI want to b.\nI want to c.')).toHaveLength(createDefaultIntentionConfig().maxFormed)
  })

  it('reads a long run of quotes in linear time', () => {
    expect(parseIntentions(`${'"'.repeat(50_000)}I want to ask.${'"'.repeat(50_000)}`)).toEqual(['I want to ask.'])
  })
})

describe('holdIntentions', () => {
  it('adds what she formed to what she holds', () => {
    const held = holdIntentions([formedAt(1, 'I want to ask about their sister.')], formIntentions(['I want to show them a song.'], 2))

    expect(held.map(intention => intention.what)).toEqual(['I want to ask about their sister.', 'I want to show them a song.'])
  })

  it('replaces an intention formed again in the same words', () => {
    const held = holdIntentions([formedAt(1)], formIntentions(['i want to ask about their sister.'], 2))

    expect(held).toEqual([{ id: 'intention_2_0', what: 'i want to ask about their sister.', at: 2 }])
  })

  it('drops the oldest past the limit', () => {
    const held = holdIntentions([formedAt(1, 'a'), formedAt(2, 'b')], formIntentions(['c'], 3), { maxHeld: 2 })

    expect(held.map(intention => intention.what)).toEqual(['b', 'c'])
  })
})

describe('intentionSalience', () => {
  it('is zero at the moment she forms it', () => {
    expect(intentionSalience(formedAt(NOW), NOW)).toBe(0)
  })

  it('ripens within minutes', () => {
    expect(intentionSalience(formedAt(NOW - MINUTE), NOW)).toBeLessThan(0.15)
    expect(intentionSalience(formedAt(NOW - 30 * MINUTE), NOW)).toBeGreaterThan(0.9)
  })

  it('fades over days', () => {
    expect(intentionSalience(formedAt(NOW - 3 * DAY), NOW)).toBeCloseTo(Math.exp(-1), 2)
    expect(intentionSalience(formedAt(NOW - 14 * DAY), NOW)).toBeLessThan(0.02)
  })

  it('reads a time that is not a number as not ready', () => {
    expect(intentionSalience(formedAt(Number.NaN), NOW)).toBe(0)
  })
})

describe('shouldRetainIntention', () => {
  it('keeps a fresh intention and drops a faded one', () => {
    expect(shouldRetainIntention(formedAt(NOW), NOW)).toBe(true)
    expect(shouldRetainIntention(formedAt(NOW - DAY), NOW)).toBe(true)
    expect(shouldRetainIntention(formedAt(NOW - 14 * DAY), NOW)).toBe(false)
  })
})

describe('asInitiativeIntentions', () => {
  it('feeds acting on an intention once it has ripened and the conversation is quiet', () => {
    const [intention] = formIntentions(['I want to ask about their sister.'], NOW)
    const quiet = (now: number) => decideInitiative({
      now,
      lastInteractionAt: now - 600_000,
      candidates: [],
      intentions: asInitiativeIntentions([intention!], now),
    })

    expect(quiet(NOW).act).toBe(false)
    expect(quiet(NOW + MINUTE).act).toBe(false)
    expect(quiet(NOW + 20 * MINUTE)).toMatchObject({ act: true, kind: 'intention', intentionId: intention!.id, what: 'I want to ask about their sister.' })
  })
})
