import type { Opinion } from './opinion'

import { describe, expect, it } from 'vitest'

import { createDefaultOpinionConfig, heldOpinions, noteFeeling, opinionConfidence } from './opinion'

function felt(subject: string, valences: number[]): Opinion[] {
  return valences.reduce<Opinion[]>((opinions, valence, index) => noteFeeling(opinions, subject, valence, index), [])
}

describe('noteFeeling', () => {
  it('moves the attitude part of the way toward each feeling', () => {
    const [once] = felt('minecraft', [1])
    const [twice] = felt('minecraft', [1, 1])

    expect(once!.attitude).toBeCloseTo(createDefaultOpinionConfig().learningRate)
    expect(twice!.attitude).toBeGreaterThan(once!.attitude)
    expect(twice!.exposure).toBe(2)
  })

  it('does not let one bad talk undo many good ones', () => {
    const [opinion] = felt('minecraft', [0.8, 0.8, 0.8, 0.8, 0.8, -0.8])

    expect(opinion!.attitude).toBeGreaterThan(0)
  })

  it('keeps subjects apart', () => {
    const opinions = noteFeeling(felt('minecraft', [1]), 'homework', -1, 5)

    expect(opinions.map(opinion => opinion.subject).sort()).toEqual(['homework', 'minecraft'])
  })

  it('ignores a blank subject and a non-finite valence', () => {
    expect(noteFeeling([], '  ', 1, 0)).toEqual([])
    expect(noteFeeling([], 'minecraft', Number.NaN, 0)).toEqual([])
  })

  it('drops the least met subjects beyond the limit', () => {
    let opinions = felt('kept', [1, 1, 1])
    for (let index = 0; index < 5; index++)
      opinions = noteFeeling(opinions, `passing ${index}`, 1, 10 + index, { maxOpinions: 3 })

    expect(opinions).toHaveLength(3)
    expect(opinions.some(opinion => opinion.subject === 'kept')).toBe(true)
  })
})

describe('heldOpinions', () => {
  it('holds no opinion of a subject met once', () => {
    expect(heldOpinions(felt('minecraft', [1]))).toEqual([])
  })

  it('holds a strong, repeated feeling, liked or disliked', () => {
    const opinions = [...felt('minecraft', [0.9, 0.9, 0.9, 0.9]), ...felt('homework', [-0.9, -0.9, -0.9, -0.9])]
    const held = heldOpinions(opinions)

    expect(held.map(opinion => opinion.subject).sort()).toEqual(['homework', 'minecraft'])
    expect(held.find(opinion => opinion.subject === 'homework')!.attitude).toBeLessThan(0)
  })

  it('holds no opinion of a subject she feels little about', () => {
    expect(heldOpinions(felt('weather', [0.1, 0.1, 0.1, 0.1, 0.1]))).toEqual([])
  })

  it('grows surer with exposure', () => {
    const [few] = felt('minecraft', [1])
    const [many] = felt('minecraft', [1, 1, 1, 1, 1])

    expect(opinionConfidence(many!)).toBeGreaterThan(opinionConfidence(few!))
  })
})
