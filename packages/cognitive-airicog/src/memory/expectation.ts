/**
 * AiriCog Expectation
 *
 * Routine learns when the other party comes and goes. This module learns
 * what they talk about, and so what the character expects to hear.
 *
 * A subject has a share: the weighted fraction of the days with a
 * conversation on which it came up. A day is whatever integer the caller
 * counts days with. Older days weigh less, so a habit that stopped fades.
 *
 * Two things follow from an expectation:
 * - Surprise. A subject that comes up against the expectation is surprising.
 *   How surprising depends on the person: someone who brings a new subject
 *   each time surprises nobody with one more.
 * - Absence. A subject that comes up most days, and has not today, is
 *   missing. The character can ask about it.
 *
 * Like the rest of the memory module, it does no storage and reads no clock.
 */

import type { ExpectedSubject } from '../initiative/initiative'

/** How often one subject comes up. */
export interface SubjectHabit {
  /** The subject, as a name the character can say. */
  subject: string
  /** Weighted number of days on which it came up. */
  weight: number
  /** The last day on which it came up. */
  lastDay: number
  /** The last day on which the character asked about it because it was missing. Omit if never. */
  askedDay?: number
}

/** What the other party usually talks about. */
export interface SubjectHabits {
  /** Weighted number of days with a conversation. */
  days: number
  /** The last day with a conversation. Omit before the first one. */
  lastDay?: number
  /**
   * Running share of subjects that were new when they came up, `0` to `1`.
   * Starts at `1`: at first every subject is new, so none is a surprise.
   */
  novelty: number
  subjects: SubjectHabit[]
}

export interface ExpectationConfig {
  /**
   * Share of every weight kept when a new day with a conversation starts.
   * At the default, a habit that stopped loses half its weight in about a week.
   *
   * @default 0.9
   */
  retention: number
  /**
   * Weighted days at which the character knows the habits ~63% well. Before
   * that, little is expected and little is a surprise.
   *
   * @default 4
   */
  evidenceScale: number
  /**
   * Share of the running novelty kept at each subject. Lower it and the
   * character adapts faster to a change in how varied the subjects are.
   *
   * @default 0.9
   */
  noveltyRetention: number
  /**
   * Share times evidence below which a subject is not expected, `0` to `1`.
   * At the default, only a subject of most days is expected.
   *
   * @default 0.4
   */
  minExpectation: number
  /**
   * Subjects of today at which a missing subject counts ~63%. With nothing
   * said yet today, nothing is missing yet.
   *
   * @default 2
   */
  settleScale: number
  /**
   * Most subjects kept. The ones that came up least, and longest ago, go first.
   *
   * @default 60
   */
  maxSubjects: number
  /**
   * Longest subject kept, in characters. A longer one is a remark, not a name.
   *
   * @default 80
   */
  maxSubjectLength: number
}

export function createDefaultExpectationConfig(): ExpectationConfig {
  return {
    retention: 0.9,
    evidenceScale: 4,
    noveltyRetention: 0.9,
    minExpectation: 0.4,
    settleScale: 2,
    maxSubjects: 60,
    maxSubjectLength: 80,
  }
}

export function createSubjectHabits(): SubjectHabits {
  return { days: 0, novelty: 1, subjects: [] }
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value))
    return 0

  return Math.min(1, Math.max(0, value))
}

/**
 * Whether `day` is the day the habits last saw. A day before it counts too:
 * a clock that ran backwards does not start a new day.
 */
function isCurrentDay(habits: SubjectHabits, day: number): habits is SubjectHabits & { lastDay: number } {
  return habits.lastDay !== undefined && day <= habits.lastDay
}

/** The weighted days before today. Today's own day is not evidence about today. */
function pastDaysOf(habits: SubjectHabits, day: number): number {
  return Math.max(0, isCurrentDay(habits, day) ? habits.days - 1 : habits.days)
}

function evidenceOf(pastDays: number, config: ExpectationConfig): number {
  if (pastDays <= 0)
    return 0
  if (config.evidenceScale <= 0)
    return 1

  return 1 - Math.exp(-pastDays / config.evidenceScale)
}

/**
 * Records that `subject` came up on `day`. Returns the new habits.
 *
 * The first subject of a new day ages every weight by `retention` and counts
 * the day. A subject counts once a day, however often it comes up. A blank
 * or overlong subject, or a day that is not a number, changes nothing.
 */
export function noteSubject(
  habits: SubjectHabits,
  subject: string,
  day: number,
  config: Partial<ExpectationConfig> = {},
): SubjectHabits {
  const resolved = { ...createDefaultExpectationConfig(), ...config }
  const name = subject.trim()
  if (!name || name.length > resolved.maxSubjectLength || !Number.isFinite(day))
    return habits

  const sameDay = isCurrentDay(habits, day)
  const currentDay = sameDay ? habits.lastDay : day
  const keep = sameDay ? 1 : clampUnit(resolved.retention)
  let known = false
  let saidToday = false

  const subjects = habits.subjects.map((habit) => {
    const aged = { ...habit, weight: habit.weight * keep }
    if (habit.subject !== name)
      return aged
    known = true
    if (sameDay && habit.lastDay === currentDay) {
      saidToday = true
      return aged
    }
    return { ...aged, weight: aged.weight + 1, lastDay: currentDay }
  })
  if (!known)
    subjects.push({ subject: name, weight: 1, lastDay: currentDay })

  const noveltyKeep = clampUnit(resolved.noveltyRetention)
  const novelty = saidToday
    ? habits.novelty
    : clampUnit(habits.novelty * noveltyKeep + (known ? 0 : 1) * (1 - noveltyKeep))

  const kept = subjects.length <= resolved.maxSubjects
    ? subjects
    : subjects
        .sort((a, b) => b.weight - a.weight || b.lastDay - a.lastDay)
        .slice(0, Math.max(0, resolved.maxSubjects))

  return {
    days: sameDay ? habits.days : habits.days * keep + 1,
    lastDay: currentDay,
    novelty,
    subjects: kept,
  }
}

/** How surprising a subject is, with the terms that produced it. */
export interface SubjectSurprise {
  /** `0` (expected) to `1` (against everything the character knows). */
  surprise: number
  /** How likely the subject was to come up today, `0` to `1`. */
  probability: number
  /** How well the character knows the habits, `0` to `1`. */
  evidence: number
  /** Whether the subject came up before. */
  known: boolean
}

/**
 * How surprising it is that `subject` comes up on `day`. Ask before
 * {@link noteSubject} records it.
 *
 * Surprise is `(1 - probability) * evidence`. For a subject that came up
 * before, the probability is its share of past days. For a new subject, it
 * is the running share of subjects that were new. A subject that already
 * came up today is no surprise.
 */
export function subjectSurprise(
  habits: SubjectHabits,
  subject: string,
  day: number,
  config: Partial<ExpectationConfig> = {},
): SubjectSurprise {
  const resolved = { ...createDefaultExpectationConfig(), ...config }
  const name = subject.trim()
  const habit = habits.subjects.find(candidate => candidate.subject === name)
  const pastDays = pastDaysOf(habits, day)
  const evidence = evidenceOf(pastDays, resolved)

  if (habit && isCurrentDay(habits, day) && habit.lastDay === habits.lastDay)
    return { surprise: 0, probability: 1, evidence, known: true }

  const probability = habit
    ? (pastDays > 0 ? clampUnit(habit.weight / pastDays) : 0)
    : clampUnit(habits.novelty)

  return { surprise: (1 - probability) * evidence, probability, evidence, known: habit !== undefined }
}

/**
 * The subjects the other party usually brings up and has not on `day`, most
 * expected first.
 *
 * A subject is expected when its share of past days times the evidence
 * reaches `minExpectation`. Its expectation then grows with the number of
 * other subjects said today: at the start of a conversation nothing is
 * missing yet. Once the character asked about one missing subject today,
 * nothing more is missing that day: she notices an absence, she does not
 * go through a list.
 */
export function missingSubjects(
  habits: SubjectHabits,
  day: number,
  config: Partial<ExpectationConfig> = {},
): ExpectedSubject[] {
  const resolved = { ...createDefaultExpectationConfig(), ...config }
  if (!isCurrentDay(habits, day))
    return []

  const pastDays = pastDaysOf(habits, day)
  const evidence = evidenceOf(pastDays, resolved)
  if (evidence <= 0)
    return []
  if (habits.subjects.some(habit => habit.askedDay !== undefined && habit.askedDay >= habits.lastDay))
    return []

  const saidToday = habits.subjects.filter(habit => habit.lastDay === habits.lastDay).length
  const settled = resolved.settleScale <= 0 ? (saidToday > 0 ? 1 : 0) : 1 - Math.exp(-saidToday / resolved.settleScale)
  const missing: ExpectedSubject[] = []

  for (const habit of habits.subjects) {
    if (habit.lastDay === habits.lastDay)
      continue
    const strength = clampUnit(habit.weight / pastDays) * evidence
    if (strength >= resolved.minExpectation)
      missing.push({ subject: habit.subject, expectation: strength * settled })
  }

  return missing.sort((a, b) => b.expectation - a.expectation)
}

/**
 * Records that the character asked about `subject` on `day` because it was
 * missing. She asks about one missing subject a day.
 */
export function noteAsked(habits: SubjectHabits, subject: string, day: number): SubjectHabits {
  const name = subject.trim()
  return {
    ...habits,
    subjects: habits.subjects.map(habit => habit.subject === name ? { ...habit, askedDay: day } : habit),
  }
}
