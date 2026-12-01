import { describe, expect, it } from 'vitest'

import { Emotion } from '../../constants/emotions'
import { contagionEvent, parseUserMood, userMoodConversation } from './user-mood'

describe('userMoodConversation', () => {
  it('offers feelings only, and passes the remark', () => {
    const [instructions, remark] = userMoodConversation('my exam went badly').turns

    expect(JSON.stringify(instructions)).toContain('happy, sad, angry, awkward, curious, surprised, neutral')
    expect(JSON.stringify(instructions)).not.toContain('question')
    expect(JSON.stringify(remark)).toContain('my exam went badly')
  })
})

describe('parseUserMood', () => {
  it('reads an offered word, with quotes, case, and punctuation', () => {
    expect(parseUserMood('Sad.')).toBe(Emotion.Sad)
    expect(parseUserMood('"surprised"\nbecause...')).toBe(Emotion.Surprise)
    expect(parseUserMood('**happy**')).toBe(Emotion.Happy)
  })

  it('reads nothing from a word that is not offered', () => {
    expect(parseUserMood('melancholic')).toBeUndefined()
    expect(parseUserMood('question')).toBeUndefined()
    expect(parseUserMood('')).toBeUndefined()
  })

  it('handles a long run of quotes in linear time', () => {
    const started = performance.now()

    expect(parseUserMood('"'.repeat(50_000))).toBeUndefined()
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('contagionEvent', () => {
  it('takes on a share of the feeling', () => {
    const event = contagionEvent({ valence: -0.7, arousal: 0.25 }, 0.5)

    expect(event.valence).toBeCloseTo(-0.35)
    expect(event.arousal).toBeCloseTo(0.275)
  })

  it('takes on nothing at strength zero', () => {
    expect(contagionEvent({ valence: 0.8, arousal: 0.9 }, 0)).toEqual({ valence: 0, arousal: 0.3 })
  })
})
