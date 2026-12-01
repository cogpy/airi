import { describe, expect, it } from 'vitest'

import { arrivalTiming, createRoutine, departureTiming, habitOf, hourDifference, noteArrival, noteDeparture } from './routine'

function arrivalsAt(...hours: number[]) {
  return hours.reduce((routine, hour) => noteArrival(routine, hour), createRoutine())
}

function departuresAt(...hours: number[]) {
  return hours.reduce((routine, hour) => noteDeparture(routine, hour), createRoutine())
}

describe('hourDifference', () => {
  it('measures the short way round the clock', () => {
    expect(hourDifference(23.5, 0.5)).toBeCloseTo(1)
    expect(hourDifference(0.5, 23.5)).toBeCloseTo(-1)
    expect(hourDifference(9, 17)).toBeCloseTo(8)
    expect(hourDifference(6, 18)).toBeCloseTo(12)
  })
})

describe('habitOf', () => {
  it('knows no habit before any observation', () => {
    expect(habitOf(createRoutine().arrivals)).toBeUndefined()
  })

  it('finds the usual hour across midnight', () => {
    const habit = habitOf(departuresAt(23.5, 0.5, 23.5, 0.5).departures)

    expect(Math.abs(hourDifference(habit!.hour, 0))).toBeLessThan(0.3)
  })

  it('grows surer with consistent observations', () => {
    const few = habitOf(arrivalsAt(19, 19).arrivals)!.confidence
    const many = habitOf(arrivalsAt(19, 19, 19, 19, 19, 19).arrivals)!.confidence

    expect(many).toBeGreaterThan(few)
  })

  it('stays unsure of scattered observations', () => {
    const scattered = habitOf(arrivalsAt(1, 7, 13, 19, 4, 10, 16, 22).arrivals)!

    expect(scattered.confidence).toBeLessThan(0.2)
  })

  it('follows a changed routine', () => {
    const habit = habitOf(arrivalsAt(9, 9, 9, 9, 9, 20, 20, 20, 20, 20, 20, 20, 20).arrivals)!

    expect(Math.abs(hourDifference(habit.hour, 20))).toBeLessThan(1.5)
  })

  it('ignores an hour that is not a time of day', () => {
    expect(noteArrival(createRoutine(), Number.NaN)).toEqual(createRoutine())
    expect(noteArrival(createRoutine(), 24)).toEqual(createRoutine())
    expect(noteDeparture(createRoutine(), -1)).toEqual(createRoutine())
  })
})

describe('arrivalTiming', () => {
  const evenings = arrivalsAt(19, 19.5, 19, 18.5, 19, 19)

  it('reports nothing while the habit is unsure', () => {
    expect(arrivalTiming(arrivalsAt(19), 9)).toBeUndefined()
  })

  it('tells an early, a usual, and a late arrival apart', () => {
    expect(arrivalTiming(evenings, 15)).toMatchObject({ kind: 'early' })
    expect(arrivalTiming(evenings, 19.5)).toMatchObject({ kind: 'usual' })
    expect(arrivalTiming(evenings, 23)).toMatchObject({ kind: 'late' })
  })

  it('gives the offset from the usual hour', () => {
    const timing = arrivalTiming(evenings, 22)!

    expect(timing.offsetHours).toBeCloseTo(22 - timing.usualHour)
  })
})

describe('departureTiming', () => {
  it('measures the time past the usual departure', () => {
    const timing = departureTiming(departuresAt(23, 23, 23, 23, 23, 23), 0.5)!

    expect(timing.pastHours).toBeCloseTo(1.5)
  })

  it('reports nothing while the habit is unsure', () => {
    expect(departureTiming(departuresAt(23), 0.5)).toBeUndefined()
  })
})
