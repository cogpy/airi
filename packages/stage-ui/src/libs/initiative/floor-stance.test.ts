import type { FloorStance } from '@proj-airi/cognitive-airicog/initiative'

import { describe, expect, it } from 'vitest'

import { FLOOR_STANCE_CONTEXT_SOURCE_ID, floorStanceContextMessage, spokenText } from './floor-stance'

function stanceOf(overrides: Partial<FloorStance>): FloorStance {
  return { stance: 'balanced', theirEffort: 0.4, herEffort: 0.4, share: 0.5, confidence: 0.8, pace: 1, ...overrides }
}

describe('floorStanceContextMessage', () => {
  it('needs no note for a balanced conversation', () => {
    expect(floorStanceContextMessage(stanceOf({}), 0)).toBeUndefined()
  })

  it('says that the conversation rests on her when the user answers briefly', () => {
    const message = floorStanceContextMessage(stanceOf({ stance: 'lead', theirEffort: 0.05, share: 0.6 }), 0)

    expect(message?.text).toContain('the user has answered briefly')
    expect(message?.text).toContain('bring in something of your own')
  })

  it('points to a question when she has said most of what was said', () => {
    const message = floorStanceContextMessage(stanceOf({ stance: 'lead', theirEffort: 0.05, herEffort: 0.9, share: 0.95 }), 0)

    expect(message?.text).toContain('a question to them')
    expect(message?.text).not.toContain('bring in something of your own')
  })

  it('says that the user drives when they do', () => {
    const message = floorStanceContextMessage(stanceOf({ stance: 'follow', theirEffort: 0.9 }), 0)

    expect(message?.text).toContain('Stay with what they bring.')
  })

  it('replaces its own copy in the context store', () => {
    const message = floorStanceContextMessage(stanceOf({ stance: 'follow' }), 5)

    expect(message?.metadata?.source).toEqual({ id: FLOOR_STANCE_CONTEXT_SOURCE_ID })
    expect(message?.strategy).toBe('replace-self')
    expect(message?.createdAt).toBe(5)
  })
})

describe('spokenText', () => {
  it('leaves out the markers she writes for her expression', () => {
    expect(spokenText('<|ACT:{"emotion":"happy"}|> Hi there!<|DELAY:1|>')).toBe(' Hi there!')
  })

  it('keeps a reply without markers as it is', () => {
    expect(spokenText('Hi there!')).toBe('Hi there!')
  })

  it('keeps a marker that never closes', () => {
    expect(spokenText('Hi <| there')).toBe('Hi <| there')
  })

  it('reads a long run of openings in linear time', () => {
    const openings = '<|'.repeat(100_000)

    expect(spokenText(openings)).toBe(openings)
  })
})
