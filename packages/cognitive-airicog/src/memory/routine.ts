/**
 * AiriCog Routine
 *
 * Anticipation of the other party, not of their plans: when they usually come
 * and when they usually leave. A character who knows that can notice an early
 * arrival, a late night, or the hour at which the other party usually goes.
 *
 * Times of day are angles on a 24-hour circle, so 23:30 and 00:30 are one hour
 * apart and their mean is midnight. Each habit is a circular mean with
 * forgetting: recent days count more, and a changed routine takes over within
 * about `1 / (1 - retention)` observations.
 *
 * Like the rest of the memory module, it does no storage and reads no clock.
 * The caller gives the local hour of each arrival and departure.
 */

/** Sums of one habit on the 24-hour circle. */
export interface HabitStat {
  /** Weighted sum of the cosines of the observed hours. */
  x: number
  /** Weighted sum of the sines of the observed hours. */
  y: number
  /** Weighted number of observations. */
  weight: number
}

/** When the other party usually comes and goes. */
export interface Routine {
  arrivals: HabitStat
  departures: HabitStat
}

export interface RoutineConfig {
  /**
   * Weight that each earlier observation keeps when a new one arrives.
   * Lower it for a character who adapts fast to a changed routine.
   *
   * @default 0.85
   */
  retention: number
  /**
   * Weighted observations at which the evidence for a habit reaches ~63%.
   *
   * @default 3
   */
  evidenceScale: number
  /**
   * Confidence below which a habit is not reported, `0` to `1`.
   *
   * @default 0.5
   */
  minConfidence: number
  /**
   * Distance from the usual hour, in hours, that still counts as usual.
   *
   * @default 1.5
   */
  toleranceHours: number
}

export function createDefaultRoutineConfig(): RoutineConfig {
  return {
    retention: 0.85,
    evidenceScale: 3,
    minConfidence: 0.5,
    toleranceHours: 1.5,
  }
}

/** A routine with no observations. */
export function createRoutine(): Routine {
  return {
    arrivals: { x: 0, y: 0, weight: 0 },
    departures: { x: 0, y: 0, weight: 0 },
  }
}

const HOURS_PER_DAY = 24

function angleOf(hour: number): number {
  return (hour / HOURS_PER_DAY) * 2 * Math.PI
}

function isHour(hour: number): boolean {
  return Number.isFinite(hour) && hour >= 0 && hour < HOURS_PER_DAY
}

function observe(stat: HabitStat, hour: number, retention: number): HabitStat {
  const keep = Math.min(1, Math.max(0, retention))
  const angle = angleOf(hour)
  return {
    x: stat.x * keep + Math.cos(angle),
    y: stat.y * keep + Math.sin(angle),
    weight: stat.weight * keep + 1,
  }
}

/**
 * Records that the other party arrived at local `hour`, `0` to `24`. An hour
 * outside that range is ignored.
 */
export function noteArrival(routine: Routine, hour: number, config: Partial<RoutineConfig> = {}): Routine {
  if (!isHour(hour))
    return routine
  const { retention } = { ...createDefaultRoutineConfig(), ...config }
  return { ...routine, arrivals: observe(routine.arrivals, hour, retention) }
}

/**
 * Records that the other party left at local `hour`, `0` to `24`. An hour
 * outside that range is ignored.
 */
export function noteDeparture(routine: Routine, hour: number, config: Partial<RoutineConfig> = {}): Routine {
  if (!isHour(hour))
    return routine
  const { retention } = { ...createDefaultRoutineConfig(), ...config }
  return { ...routine, departures: observe(routine.departures, hour, retention) }
}

/** A habit as an hour of the day, with how sure the character is of it. */
export interface Habit {
  /** The usual local hour, `0` to `24`. */
  hour: number
  /**
   * `0` to `1`. The product of how consistent the observations are and how
   * many there are. Scattered or few observations give a low value.
   */
  confidence: number
}

/**
 * The usual hour of a habit, or `undefined` before any observation.
 *
 * @example
 * habitOf(noteArrival(noteArrival(createRoutine(), 19), 20).arrivals)
 * // => { hour: ~19.5, confidence: ~0.46 }
 */
export function habitOf(stat: HabitStat, config: Partial<RoutineConfig> = {}): Habit | undefined {
  const { evidenceScale } = { ...createDefaultRoutineConfig(), ...config }
  if (!(stat.weight > 0))
    return undefined

  const length = Math.hypot(stat.x, stat.y)
  const consistency = Math.min(1, length / stat.weight)
  const evidence = evidenceScale <= 0 ? 1 : 1 - Math.exp(-stat.weight / evidenceScale)
  const angle = Math.atan2(stat.y, stat.x)
  const hour = ((angle / (2 * Math.PI)) * HOURS_PER_DAY + HOURS_PER_DAY) % HOURS_PER_DAY

  return { hour, confidence: consistency * evidence }
}

/**
 * Signed distance from `from` to `to` on the 24-hour circle, in hours, from
 * `-12` to `12`. Positive when `to` is later.
 *
 * @example
 * hourDifference(23.5, 0.5)
 * // => 1
 */
export function hourDifference(from: number, to: number): number {
  const difference = ((to - from) % HOURS_PER_DAY + HOURS_PER_DAY) % HOURS_PER_DAY
  return difference > HOURS_PER_DAY / 2 ? difference - HOURS_PER_DAY : difference
}

/** How an arrival compares with the usual one. */
export interface ArrivalTiming {
  /** `early` or `late` beyond `toleranceHours`, otherwise `usual`. */
  kind: 'early' | 'usual' | 'late'
  /** Hours after the usual arrival. Negative when early. */
  offsetHours: number
  /** The usual arrival hour. */
  usualHour: number
  confidence: number
}

/**
 * How an arrival at local `hour` compares with the usual one, or `undefined`
 * while the habit is not sure enough to report.
 */
export function arrivalTiming(routine: Routine, hour: number, config: Partial<RoutineConfig> = {}): ArrivalTiming | undefined {
  const resolved = { ...createDefaultRoutineConfig(), ...config }
  const habit = habitOf(routine.arrivals, resolved)
  if (!habit || !isHour(hour) || habit.confidence < resolved.minConfidence)
    return undefined

  const offsetHours = hourDifference(habit.hour, hour)
  const kind = Math.abs(offsetHours) <= resolved.toleranceHours ? 'usual' : offsetHours < 0 ? 'early' : 'late'
  return { kind, offsetHours, usualHour: habit.hour, confidence: habit.confidence }
}

/** Where local time stands against the usual departure. */
export interface DepartureTiming {
  /** Hours after the usual departure. Negative before it. */
  pastHours: number
  /** The usual departure hour. */
  usualHour: number
  confidence: number
}

/**
 * Where local `hour` stands against the usual departure, or `undefined` while
 * the habit is not sure enough to report.
 */
export function departureTiming(routine: Routine, hour: number, config: Partial<RoutineConfig> = {}): DepartureTiming | undefined {
  const resolved = { ...createDefaultRoutineConfig(), ...config }
  const habit = habitOf(routine.departures, resolved)
  if (!habit || !isHour(hour) || habit.confidence < resolved.minConfidence)
    return undefined

  return { pastHours: hourDifference(habit.hour, hour), usualHour: habit.hour, confidence: habit.confidence }
}
