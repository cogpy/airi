import type { Availability } from './availability'

import { describe, expect, it } from 'vitest'

import { createAvailability, createDefaultAvailabilityConfig, noteOutcome, receptiveness } from './availability'

/** An availability after `count` outcomes at `hour`, each `answered` or not. */
function outcomes(hour: number, answered: boolean, count: number, from: Availability = createAvailability()): Availability {
  let availability = from
  for (let index = 0; index < count; index += 1)
    availability = noteOutcome(availability, hour, answered)
  return availability
}

/** Ignored at 14:00 and answered at 21:00, five times each. */
function workdayAndEvening(): Availability {
  return outcomes(21, true, 5, outcomes(14, false, 5))
}

describe('noteOutcome', () => {
  it('counts an outcome in the slot of its hour', () => {
    const availability = noteOutcome(noteOutcome(createAvailability(), 14.5, true), 14.9, false)

    expect(availability.total[14]).toBeCloseTo(1 + createDefaultAvailabilityConfig().retention)
    expect(availability.answered[14]).toBeCloseTo(createDefaultAvailabilityConfig().retention)
    expect(availability.total.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(availability.total[14]!)
  })

  it('wraps an hour outside the day, and ignores one that is not a number', () => {
    const availability = createAvailability()

    expect(noteOutcome(availability, 25, true).total[1]).toBe(1)
    expect(noteOutcome(availability, -1, true).total[23]).toBe(1)
    expect(noteOutcome(availability, Number.NaN, true)).toBe(availability)
  })

  it('repairs a stored list that is too short or holds bad entries', () => {
    const broken = { answered: [1, Number.NaN], total: [2] } as Availability
    const repaired = noteOutcome(broken, 5, true)

    expect(repaired.total).toHaveLength(24)
    expect(repaired.answered).toHaveLength(24)
    expect(repaired.answered[1]).toBe(0)
  })
})

describe('receptiveness', () => {
  it('changes nothing before any outcome', () => {
    expect(receptiveness(createAvailability(), 14)).toEqual({ factor: 1, rate: 0.5, overall: 0.5, confidence: 0 })
  })

  it('raises the threshold at an hour when they rarely answer', () => {
    const reading = receptiveness(workdayAndEvening(), 14)

    expect(reading.overall).toBeCloseTo(0.5)
    expect(reading.rate).toBeLessThan(0.2)
    expect(reading.factor).toBeGreaterThan(1.3)
  })

  it('lowers the threshold at an hour when they usually answer', () => {
    const reading = receptiveness(workdayAndEvening(), 21)

    expect(reading.rate).toBeGreaterThan(0.8)
    expect(reading.factor).toBeLessThan(0.8)
  })

  it('reads the hours next to a known hour part of the way', () => {
    const availability = workdayAndEvening()
    const at = receptiveness(availability, 14)
    const next = receptiveness(availability, 15)
    const far = receptiveness(availability, 3)

    expect(next.factor).toBeGreaterThan(1)
    expect(next.factor).toBeLessThan(at.factor)
    expect(far).toMatchObject({ factor: 1, confidence: 0 })
  })

  it('reads midnight next to 23:00', () => {
    const availability = outcomes(12, true, 5, outcomes(23, false, 5))

    expect(receptiveness(availability, 0).factor).toBeGreaterThan(1)
  })

  it('stays near the overall rate after one outcome', () => {
    const availability = outcomes(14, false, 1, outcomes(21, true, 5))

    expect(receptiveness(availability, 14).factor).toBeLessThan(1.4)
  })

  it('says nothing about how talkative she is in general', () => {
    // Ignored at every hour alike: no hour is worse than the others.
    let availability = createAvailability()
    for (let hour = 0; hour < 24; hour += 1)
      availability = outcomes(hour, false, 3, availability)

    expect(receptiveness(availability, 14).factor).toBeCloseTo(1)
  })

  it('keeps the factor within its bounds', () => {
    const { minFactor, maxFactor } = createDefaultAvailabilityConfig()
    const extreme = outcomes(21, true, 200, outcomes(14, false, 200))

    expect(receptiveness(extreme, 14, { gain: 50 }).factor).toBe(maxFactor)
    expect(receptiveness(extreme, 21, { gain: 50 }).factor).toBe(minFactor)
  })

  it('follows a changed schedule', () => {
    // Ignored at 14:00 for a long time, then answered there of late.
    const before = outcomes(21, true, 20, outcomes(14, false, 20))
    const changed = outcomes(14, true, 40, before)

    expect(receptiveness(before, 14).factor).toBeGreaterThan(1.3)
    expect(receptiveness(changed, 14).factor).toBeLessThan(1.05)
  })

  it('changes nothing for an hour that is not a number', () => {
    expect(receptiveness(workdayAndEvening(), Number.NaN).factor).toBe(1)
  })
})
