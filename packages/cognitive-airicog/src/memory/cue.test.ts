import type { Episode } from './episodic'

import { describe, expect, it } from 'vitest'

import { cueRelevance, cueTerms, recallForCue } from './cue'

const NOW = 100_000_000
const DAY = 86_400_000

function said(atomId: string, ageMs: number, overrides: Partial<Episode> = {}): Episode {
  return { id: atomId, atomId, at: NOW - ageMs, salience: 0.8, ...overrides }
}

describe('cueTerms', () => {
  it('keeps the words that can tie two texts together', () => {
    expect(cueTerms('My cat learned to open doors!')).toEqual(new Set(['cat', 'learned', 'open', 'doors']))
  })

  it('splits text without spaces into character pairs', () => {
    expect(cueTerms('我的猫')).toEqual(new Set(['我的', '的猫']))
  })

  it('folds case and width', () => {
    expect(cueTerms('ＭＩＮＥＣＲＡＦＴ')).toEqual(new Set(['minecraft']))
  })

  it('finds nothing in a greeting', () => {
    expect(cueTerms('hi, how are you?').size).toBe(0)
  })

  it('handles a long run of one letter in linear time', () => {
    const started = performance.now()

    expect(cueTerms('a'.repeat(50_000)).size).toBe(1)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('cueRelevance', () => {
  it('is 1 for the same terms and 0 for none shared', () => {
    expect(cueRelevance(new Set(['cat', 'door']), new Set(['cat', 'door']))).toBe(1)
    expect(cueRelevance(new Set(['cat']), new Set(['dog']))).toBe(0)
    expect(cueRelevance(new Set(), new Set(['dog']))).toBe(0)
  })
})

describe('recallForCue', () => {
  it('brings back an older memory that shares a subject', () => {
    const recalled = recallForCue([said('my cat learned to open doors', DAY), said('the job interview', DAY)], 'my cat is asleep on the sofa', NOW)

    expect(recalled.map(entry => entry.episode.atomId)).toEqual(['my cat learned to open doors'])
  })

  it('brings back nothing when nothing is related', () => {
    expect(recallForCue([said('my cat learned to open doors', DAY)], 'the weather is cold', NOW)).toEqual([])
  })

  it('leaves out the current thread', () => {
    expect(recallForCue([said('my cat learned to open doors', 60_000)], 'my cat is asleep', NOW)).toEqual([])
  })

  it('leaves out what she no longer holds', () => {
    expect(recallForCue([said('my cat learned to open doors', 400 * DAY, { salience: 0.1 })], 'my cat is asleep', NOW)).toEqual([])
  })

  it('ranks the more relevant memory first', () => {
    const recalled = recallForCue([said('cat tree', DAY, { id: 'loose' }), said('cat food brand', DAY, { id: 'close' })], 'which cat food brand', NOW)

    expect(recalled.map(entry => entry.episode.id)).toEqual(['close', 'loose'])
  })

  it('ranks the firmer of two equally relevant memories first', () => {
    const recalled = recallForCue([said('cat food', DAY, { id: 'faint', salience: 0.3 }), said('cat food', DAY, { id: 'firm', salience: 0.9 })], 'cat food', NOW)

    expect(recalled.map(entry => entry.episode.id)).toEqual(['firm', 'faint'])
  })

  it('brings back no more than the limit', () => {
    const recalled = recallForCue([said('cat one', DAY), said('cat two', DAY), said('cat three', DAY)], 'cat', NOW, { limit: 2 })

    expect(recalled).toHaveLength(2)
  })
})
