import { describe, expect, it } from 'vitest'

import { describeOpinionsForPrompt } from './opinion-prompt'

describe('describeOpinionsForPrompt', () => {
  it('says nothing without an opinion', () => {
    expect(describeOpinionsForPrompt([])).toBeUndefined()
  })

  it('words each attitude by its strength and sign', () => {
    const line = describeOpinionsForPrompt([
      { subject: 'minecraft', attitude: 0.7, confidence: 0.8 },
      { subject: 'speedruns', attitude: 0.3, confidence: 0.8 },
      { subject: 'homework', attitude: -0.7, confidence: 0.8 },
      { subject: 'rain', attitude: -0.3, confidence: 0.8 },
    ])

    expect(line).toContain('you love "minecraft", you like "speedruns", you dislike "homework", you are not fond of "rain"')
    expect(line).toContain('Do not list them.')
  })
})
