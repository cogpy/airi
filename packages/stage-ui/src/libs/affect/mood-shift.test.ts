import type { MoodShift } from '@proj-airi/cognitive-airicog/affect'

import { describe, expect, it } from 'vitest'

import { MOOD_SHIFT_CONTEXT_SOURCE_ID, moodShiftContextMessage } from './mood-shift'

function shiftOf(overrides: Partial<MoodShift>): MoodShift {
  return { direction: 'none', strength: 0, today: 0.2, usual: 0.2, evidence: 0.8, ...overrides }
}

describe('moodShiftContextMessage', () => {
  it('needs no note when no shift is noticed', () => {
    expect(moodShiftContextMessage(shiftOf({}), 0)).toBeUndefined()
  })

  it('says that the user seems lower than usual, as a reading and not as their words', () => {
    const message = moodShiftContextMessage(shiftOf({ direction: 'lower', strength: 0.7, today: -0.4 }), 0)

    expect(message?.text).toContain('feel lower in mood')
    expect(message?.text).toContain('not something they said')
    expect(message?.text).toContain('Do not tell them how they feel.')
  })

  it('says that the user seems brighter than usual', () => {
    const message = moodShiftContextMessage(shiftOf({ direction: 'higher', strength: 0.7, today: 0.7 }), 0)

    expect(message?.text).toContain('feel brighter in mood')
  })

  it('replaces its own copy in the context store', () => {
    const message = moodShiftContextMessage(shiftOf({ direction: 'lower', strength: 0.7 }), 5)

    expect(message?.metadata?.source).toEqual({ id: MOOD_SHIFT_CONTEXT_SOURCE_ID })
    expect(message?.strategy).toBe('replace-self')
    expect(message?.createdAt).toBe(5)
  })
})
