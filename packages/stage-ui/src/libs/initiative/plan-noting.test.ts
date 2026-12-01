import { describe, expect, it } from 'vitest'

import { parsePlanNote, planNotingConversation } from './plan-noting'

describe('planNotingConversation', () => {
  it('gives the model the remark and the local time', () => {
    const conversation = planNotingConversation('I have an interview tomorrow', new Date(2026, 0, 5, 9, 30).getTime())
    const [instructions, remark] = conversation.turns

    expect(JSON.stringify(instructions)).toContain('Monday, 5 January 2026, 09:30')
    expect(JSON.stringify(remark)).toContain('I have an interview tomorrow')
  })
})

describe('parsePlanNote', () => {
  it('reads hours and the plan', () => {
    expect(parsePlanNote('20 | job interview')).toEqual({ what: 'job interview', hoursFromNow: 20 })
  })

  it('accepts quotes, a unit, and a trailing period', () => {
    expect(parsePlanNote('`36.5 hours | "Trip to Kyoto."`\n')).toEqual({ what: 'trip to kyoto', hoursFromNow: 36.5 })
  })

  it('reads only the first line', () => {
    expect(parsePlanNote('4 | dentist\nI hope it goes well!')).toEqual({ what: 'dentist', hoursFromNow: 4 })
  })

  it('finds no plan in a refusal or a reply in another form', () => {
    expect(parsePlanNote('none')).toBeUndefined()
    expect(parsePlanNote('None.')).toBeUndefined()
    expect(parsePlanNote('They have an interview tomorrow.')).toBeUndefined()
    expect(parsePlanNote('soon | job interview')).toBeUndefined()
    expect(parsePlanNote('20 | ')).toBeUndefined()
    expect(parsePlanNote('20 | none')).toBeUndefined()
  })

  it('finds no plan when the time is not ahead', () => {
    expect(parsePlanNote('0 | job interview')).toBeUndefined()
    expect(parsePlanNote('-3 | job interview')).toBeUndefined()
  })

  it('handles a long run of quotes in linear time', () => {
    const started = performance.now()

    expect(parsePlanNote(`5 | ${'"'.repeat(50_000)}`)).toBeUndefined()
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
