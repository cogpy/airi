/**
 * AiriCog Initiative
 *
 * Every other entry point in this package answers "given this input, what
 * follows?". Initiative answers the question nothing else does: with no input
 * at all, is now the moment to speak, and about what?
 *
 * A character that only ever answers is a chatbot. One that raises a subject
 * during a lull reads as present. The gap between those two is a decision made
 * against internal state — how long the silence has run, what the attention
 * economy currently holds in focus, and what was already said recently enough
 * that repeating it would be noticed.
 */

import type { ECAN } from '../attention/ecan'

/**
 * A subject the character could raise, scored by how much attention it holds.
 */
export interface InitiativeCandidate {
  /** The atom this subject stands for. */
  atomId: string
  /** Attention currently on the atom, `0` to `1`. Values outside are clamped. */
  salience: number
}

/**
 * A subject already raised, and when. Used to keep the character off a loop.
 */
export interface RaisedTopic {
  atomId: string
  /** Epoch milliseconds at which it was raised. */
  at: number
}

/**
 * The character's own subject, raised unprompted, that nobody has answered yet.
 */
export interface UnansweredInitiative {
  /** Epoch milliseconds at which she raised it. */
  at: number
  /** The subject she raised. Omitted when it was a musing of her own choosing. */
  atomId?: string
  /** Whether she already followed it up once. She follows up at most once. */
  followedUp: boolean
}

/**
 * The other party came back after being away.
 */
export interface ReturnedPresence {
  /** Epoch milliseconds at which they came back. */
  at: number
  /** How long they were away, in milliseconds. */
  awayMs: number
}

/**
 * Something the other party said was coming up, and that is over by now.
 * Typically from `asInitiativePlans` of the memory module.
 */
export interface InitiativePlan {
  /** Identifies the plan, so the caller can drop it after she asks. */
  id: string
  /** What was coming up, in a few words. */
  what: string
  /** How apt asking is now, `0` to `1`. Values outside are clamped. */
  salience: number
}

/**
 * Where local time stands against the hour the other party usually leaves.
 * Typically from `departureTiming` of the memory module.
 */
export interface Lateness {
  /** Milliseconds after the usual departure. Negative before it. */
  pastUsualMs: number
  /** How sure the character is of the habit, `0` to `1`. Values outside are clamped. */
  confidence: number
}

/**
 * Something the other party said was coming up, and that has not started yet.
 * Typically from `asUpcomingPlans` of the memory module.
 */
export interface UpcomingPlan {
  /** Identifies the plan, so the caller can mark it after she mentions it. */
  id: string
  /** What is coming up, in a few words. */
  what: string
  /** How apt mentioning it is now, `0` to `1`. Values outside are clamped. */
  salience: number
  /** Milliseconds until it starts. */
  dueInMs: number
}

/**
 * Something she decided she wants to do, ask, or tell.
 * Typically from `asInitiativeIntentions` of the memory module.
 */
export interface InitiativeIntention {
  /** Identifies the intention, so the caller can drop it after she acts on it. */
  id: string
  /** What she wants to do, in her own words. */
  what: string
  /** How ready she is to act on it now, `0` to `1`. Values outside are clamped. */
  salience: number
}

/**
 * A subject the other party usually brings up, and has not brought up yet.
 * Typically from `missingSubjects` of the memory module.
 */
export interface ExpectedSubject {
  /** The subject, as a name she can say. */
  subject: string
  /** How much she expects it by now, `0` to `1`. Values outside are clamped. */
  expectation: number
}

/**
 * Something the other party asked to be reminded of, and whose time has come.
 * Typically from `asInitiativeReminders` of the memory module.
 */
export interface InitiativeReminder {
  /** Identifies the reminder, so the caller can drop it after she gives it. */
  id: string
  /** What to remind them of, in a few words. */
  what: string
  /** How apt giving it still is, `0` to `1`. Values outside are clamped. */
  salience: number
  /** Milliseconds since its time. `0` when it is on time. */
  lateMs: number
}

/**
 * A milestone of the acquaintance with the other party, reached today.
 * Typically from `dueMilestones` of the memory module.
 */
export interface InitiativeMilestone {
  /** Identifies the milestone, so the caller can mark it after she mentions it. */
  id: string
  /**
   * - `streak`: `count` days in a row with a conversation.
   * - `days`: `count` days with a conversation in all.
   * - `since`: `count` days since the first conversation.
   */
  kind: 'streak' | 'days' | 'since'
  count: number
}

/**
 * How the mood of the other party today differs from their usual one.
 * Typically from `asInitiativeMoodShift` of the affect module.
 */
export interface InitiativeMoodShift {
  /** Whether they seem lower or higher than usual. */
  direction: 'lower' | 'higher'
  /** How marked the difference is, `0` to `1`. Values outside are clamped. */
  strength: number
}

/**
 * A draw for the chance mode of {@link decideInitiative}.
 *
 * Supplied by the caller, like the clock, so the decision stays pure: a test
 * passes a fixed `random`, and a runtime passes `Math.random()`.
 */
export interface InitiativeChance {
  /** A uniform draw on `[0, 1)`. */
  random: number
  /** Time since the previous poll, in milliseconds. The chance to speak grows with it. */
  elapsedMs: number
}

/**
 * Everything the decision reads. Supplied by the caller rather than sampled
 * here, so the same state always yields the same decision.
 */
export interface InitiativeState {
  /** Epoch milliseconds. */
  now: number
  /** When the other party last said or did something. */
  lastInteractionAt: number
  /** When the character last spoke unprompted. Omit if it never has. */
  lastInitiativeAt?: number
  /** Subjects available to raise, typically from {@link candidatesFromFocus}. */
  candidates: InitiativeCandidate[]
  /** Recently raised subjects, in any order. */
  recentlyRaised?: RaisedTopic[]
  /**
   * Arousal of her current mood, `0` (calm) to `1` (excited). Omit to ignore
   * mood. Arousal sets her tempo: excited, a silence presses on her sooner.
   */
  arousal?: number
  /**
   * When she last mused on a subject of her own choosing. Omit if never. Give
   * `musing: true` too, or musing stays off.
   */
  lastMusingAt?: number
  /** Whether she may muse on a subject of her own choosing when a lull runs long. */
  musing?: boolean
  /**
   * Her last unprompted remark, while nobody has answered it. Enables a follow-up.
   * The caller clears it when someone answers. Her own reply finishing is not an answer.
   */
  unanswered?: UnansweredInitiative
  /**
   * The other party just came back. Enables a greeting. The caller clears it
   * when she speaks or when the other party does.
   */
  returned?: ReturnedPresence
  /**
   * Plans of the other party that are over by now. Enables a check-in on how
   * one went. The caller drops a plan after she asks.
   */
  plans?: readonly InitiativePlan[]
  /**
   * Things she can suggest doing together now, by name. Enables a suggestion
   * when a lull runs long. Empty or omitted turns it off.
   */
  activities?: readonly string[]
  /** When she last suggested an activity. Omit if never. */
  lastActivityAt?: number
  /**
   * Where local time stands against the usual departure of the other party.
   * Enables a remark on the late hour. Omit while the habit is unknown.
   */
  lateness?: Lateness
  /** When she last remarked on the late hour. Omit if never. */
  lastLateNightAt?: number
  /**
   * Plans of the other party that have not started yet. Enables a send-off
   * shortly before one starts. The caller marks a plan after she mentions it.
   */
  upcoming?: readonly UpcomingPlan[]
  /**
   * Things she decided she wants to do. Enables acting on one in a lull. The
   * caller drops an intention after she acts on it.
   */
  intentions?: readonly InitiativeIntention[]
  /**
   * Subjects the other party usually brings up and has not yet. Enables
   * asking about one. The caller notes the subject as asked after she does.
   */
  expected?: readonly ExpectedSubject[]
  /**
   * Reminders the other party asked for, whose time has come. Enables giving
   * one after a short pause. The caller drops a reminder after she gives it.
   */
  reminders?: readonly InitiativeReminder[]
  /**
   * Milestones of the acquaintance reached today. Enables mentioning the
   * first one. The caller marks a milestone after she mentions it.
   */
  milestones?: readonly InitiativeMilestone[]
  /**
   * The mood of the other party differs from their usual one. Enables a
   * remark on it. The caller omits it after she remarked, for that day.
   */
  moodShift?: InitiativeMoodShift
  /**
   * A multiplier on her tempo from outside her mood, for example from who
   * carries the conversation. Above `1`, a silence presses on her sooner.
   * Omit to leave timing to her mood. Clamped to `0.25` to `4`.
   */
  pace?: number
  /**
   * A draw for the chance mode. Omit for the threshold mode, where she speaks
   * as soon as the urge reaches the threshold.
   */
  chance?: InitiativeChance
}

export interface InitiativeConfig {
  /**
   * Silence at which pressure to speak reaches ~63% of its ceiling.
   *
   * @default 45000
   */
  silenceScaleMs: number
  /**
   * Shortest gap allowed between two unprompted turns. Below this the
   * character stays quiet whatever the urge, so a lull cannot become a monologue.
   *
   * @default 20000
   */
  refractoryMs: number
  /**
   * Age at which a raised subject recovers ~63% of its novelty.
   *
   * Defaults to half an hour: a subject is heavily damped for the first ten
   * minutes or so and freely available again after an hour, which is about how
   * soon returning to something reads as natural rather than as a loop.
   *
   * @default 1800000
   */
  noveltyRecoveryMs: number
  /**
   * Urge at or above which the character speaks. Raise it for a reticent
   * character, lower it for a talkative one.
   *
   * @default 0.25
   */
  threshold: number
  /**
   * How strongly arousal speeds or slows her sense of silence. Tempo is
   * `2 ^ (arousalGain * (arousal - restingArousal))`. The default doubles her
   * tempo at full arousal from rest and slows it to about 0.74 when fully calm.
   *
   * @default 1 / 0.7
   */
  arousalGain: number
  /**
   * Arousal at which the tempo is 1, so a resting mood leaves timing unchanged.
   * Matches the resting arousal of the affect module.
   *
   * @default 0.3
   */
  restingArousal: number
  /**
   * Lull at which boredom reaches ~63% of its ceiling. Longer than
   * `silenceScaleMs`: she first looks for something said earlier, and only a
   * long lull makes her bring up a subject of her own.
   *
   * @default 180000
   */
  boredomScaleMs: number
  /**
   * Ceiling of the urge to muse, `0` to `1`. Below the threshold, she never
   * muses. Raise it for a character who fills silences with her own thoughts.
   *
   * @default 0.6
   */
  musingWeight: number
  /**
   * Wait after an unanswered remark before a follow-up starts to press.
   *
   * @default 30000
   */
  followUpDelayMs: number
  /**
   * Time after the delay at which the urge to follow up reaches ~63% of its ceiling.
   *
   * @default 30000
   */
  followUpScaleMs: number
  /**
   * Absence at which the urge to greet a return reaches ~63% of its ceiling.
   * A short absence gives a weak urge, so stepping out for a minute earns no greeting.
   *
   * @default 1800000
   */
  reunionScaleMs: number
  /**
   * Time after the return at which the urge to greet falls to ~37%. A
   * greeting is apt only right after the return.
   *
   * @default 60000
   */
  reunionWindowMs: number
  /**
   * Ceiling of the urge to suggest an activity, `0` to `1`. Below the
   * threshold, she never suggests one. Keep it under `musingWeight` and she
   * first talks, then suggests something to do.
   *
   * @default 0.5
   */
  activityWeight: number
  /**
   * How long before the usual departure the late hour starts to press.
   *
   * @default 1800000
   */
  lateNightLeadMs: number
  /**
   * Time after the lead at which the urge about the late hour reaches ~63%.
   *
   * @default 2700000
   */
  lateNightScaleMs: number
  /**
   * Longest time after the usual departure that still counts as late. Later
   * than that is the next day, not a late night.
   *
   * @default 14400000
   */
  lateNightSpanMs: number
  /**
   * Time after a remark on the late hour at which she recovers ~63% of the
   * urge to make another. Long, so she says it about once a night.
   *
   * @default 21600000
   */
  lateNightRecoveryMs: number
  /**
   * Silence at which the pressure to give a reminder reaches ~63% of its
   * ceiling. Short: a reminder waits for a pause, not for a lull.
   *
   * @default 8000
   */
  reminderSilenceScaleMs: number
  /**
   * Ceiling of the urge to mention a milestone, `0` to `1`. Below the
   * threshold, she never mentions one.
   *
   * @default 0.7
   */
  milestoneWeight: number
  /**
   * Chance mode: mean wait for her to speak while the urge holds exactly at
   * the threshold. A higher urge shortens the wait, and a lower one lengthens it.
   *
   * @default 20000
   */
  meanWaitAtThresholdMs: number
  /**
   * Chance mode: how sharply the urge sets the rate. The rate is
   * `(urge / threshold) ^ hazardExponent / meanWaitAtThresholdMs`.
   *
   * @default 2
   */
  hazardExponent: number
  /**
   * Chance mode: fraction of the threshold below which she never speaks, so a
   * barely started silence cannot fire by luck.
   *
   * @default 0.5
   */
  hazardFloor: number
}

/**
 * Why the character stayed quiet.
 *
 * - `refractory` — it spoke unprompted too recently.
 * - `no-candidates` — nothing was in focus to raise, and no other kind of act was possible.
 * - `below-threshold` — something was available, but not pressing enough.
 * - `not-yet` — chance mode only: pressing enough, but this draw did not fire.
 */
export type InitiativeHold = 'refractory' | 'no-candidates' | 'below-threshold' | 'not-yet'

/**
 * The decision, carrying the terms that produced it so a caller can log or
 * display why the character spoke rather than only that it did.
 */
export type InitiativeDecision
  = | { act: false, reason: InitiativeHold, urge: number }
    | {
      act: true
      /** She picks up a subject that came up earlier. */
      kind: 'topic'
      /** The subject to raise. */
      topicAtomId: string
      urge: number
      silencePressure: number
      salience: number
      novelty: number
      /** Her tempo from arousal. `1` without a mood. */
      tempo: number
    }
    | {
      act: true
      /** A long lull bored her, and she brings up a subject of her own choosing. */
      kind: 'musing'
      topicAtomId?: undefined
      urge: number
      boredom: number
      novelty: number
      tempo: number
    }
    | {
      act: true
      /** Nobody answered her last remark, and she follows it up once. */
      kind: 'follow-up'
      /** The subject she raised, when it had one. */
      topicAtomId?: string
      urge: number
      /** How long her remark has gone unanswered. */
      waitedMs: number
      tempo: number
    }
    | {
      act: true
      /** The other party came back, and she greets them first. */
      kind: 'reunion'
      /** The subject she holds most firmly, to pick up if she wants. Omitted when she holds none. */
      topicAtomId?: string
      urge: number
      /** How long they were away. */
      awayMs: number
      /** How recent the return is, `1` at the return and falling after it. */
      freshness: number
      tempo: number
    }
    | {
      act: true
      /** A plan of the other party is over, and she asks how it went. */
      kind: 'check-in'
      topicAtomId?: undefined
      /** The plan she asks about. */
      planId: string
      /** What the plan was, in a few words. */
      what: string
      urge: number
      silencePressure: number
      salience: number
      tempo: number
    }
    | {
      act: true
      /** A long lull bored her, and she suggests something to do together. */
      kind: 'activity'
      topicAtomId?: undefined
      /** The activity she suggests, by name. */
      activity: string
      urge: number
      boredom: number
      novelty: number
      tempo: number
    }
    | {
      act: true
      /** It is about the hour the other party usually leaves, or later. She remarks on it. */
      kind: 'late-night'
      topicAtomId?: undefined
      /** Milliseconds after the usual departure. Negative before it. */
      pastUsualMs: number
      urge: number
      silencePressure: number
      confidence: number
      tempo: number
    }
    | {
      act: true
      /** A plan of the other party starts soon, and she mentions it before it does. */
      kind: 'send-off'
      topicAtomId?: undefined
      /** The plan she mentions. */
      planId: string
      /** What the plan is, in a few words. */
      what: string
      /** Milliseconds until it starts. */
      dueInMs: number
      urge: number
      silencePressure: number
      salience: number
      tempo: number
    }
    | {
      act: true
      /** She acts on something she decided she wants to do. */
      kind: 'intention'
      topicAtomId?: undefined
      /** The intention she acts on. */
      intentionId: string
      /** What she wants to do, in her own words. */
      what: string
      urge: number
      silencePressure: number
      salience: number
      tempo: number
    }
    | {
      act: true
      /** The other party usually brings up a subject and has not yet. She asks about it. */
      kind: 'expected'
      /** The subject she asks about. */
      topicAtomId: string
      urge: number
      silencePressure: number
      expectation: number
      novelty: number
      tempo: number
    }
    | {
      act: true
      /** The time of a reminder the other party asked for has come, and she gives it. */
      kind: 'reminder'
      topicAtomId?: undefined
      /** The reminder she gives. */
      reminderId: string
      /** What to remind them of, in a few words. */
      what: string
      /** Milliseconds since its time. */
      lateMs: number
      urge: number
      /** How far the pause has run, `0` to `1`. A reminder needs only a short one. */
      promptness: number
      salience: number
      tempo: number
    }
    | {
      act: true
      /** The acquaintance reached a milestone today, and she mentions it. */
      kind: 'milestone'
      topicAtomId?: undefined
      /** The milestone she mentions. */
      milestoneId: string
      milestone: 'streak' | 'days' | 'since'
      count: number
      urge: number
      silencePressure: number
      tempo: number
    }
    | {
      act: true
      /** The other party seems lower or higher than usual, and she remarks on it. */
      kind: 'mood-shift'
      topicAtomId?: undefined
      direction: 'lower' | 'higher'
      urge: number
      silencePressure: number
      strength: number
      tempo: number
    }

type InitiativeAct = Extract<InitiativeDecision, { act: true }>

export function createDefaultInitiativeConfig(): InitiativeConfig {
  return {
    silenceScaleMs: 45_000,
    refractoryMs: 20_000,
    noveltyRecoveryMs: 1_800_000,
    threshold: 0.25,
    arousalGain: 1 / 0.7,
    restingArousal: 0.3,
    boredomScaleMs: 180_000,
    musingWeight: 0.6,
    followUpDelayMs: 30_000,
    followUpScaleMs: 30_000,
    reunionScaleMs: 1_800_000,
    reunionWindowMs: 60_000,
    activityWeight: 0.5,
    lateNightLeadMs: 1_800_000,
    lateNightScaleMs: 2_700_000,
    lateNightSpanMs: 14_400_000,
    lateNightRecoveryMs: 21_600_000,
    reminderSilenceScaleMs: 8000,
    milestoneWeight: 0.7,
    meanWaitAtThresholdMs: 20_000,
    hazardExponent: 2,
    hazardFloor: 0.5,
  }
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value))
    return 0

  return Math.min(1, Math.max(0, value))
}

/**
 * Saturating growth on `[0, 1)`: fast at first, never quite reaching 1.
 *
 * Both pressure and novelty recover this way — each is a quantity that should
 * climb steeply once it starts and then flatten, rather than crossing a step.
 */
function saturate(elapsedMs: number, scaleMs: number): number {
  if (elapsedMs <= 0)
    return 0
  if (scaleMs <= 0)
    return 1

  return 1 - Math.exp(-elapsedMs / scaleMs)
}

/**
 * How fresh a subject is: 1 if never raised, climbing back from 0 once it was.
 *
 * Only the most recent mention counts — raising something twice long ago should
 * not hold it back now.
 */
function noveltyOf(atomId: string, state: InitiativeState, config: InitiativeConfig): number {
  let lastRaisedAt: number | undefined

  for (const raised of state.recentlyRaised ?? []) {
    if (raised.atomId !== atomId)
      continue
    if (lastRaisedAt === undefined || raised.at > lastRaisedAt)
      lastRaisedAt = raised.at
  }

  if (lastRaisedAt === undefined)
    return 1

  return saturate(state.now - lastRaisedAt, config.noveltyRecoveryMs)
}

/** The candidate with the highest salience, or `undefined` when there is none. */
function firmestCandidate(candidates: readonly InitiativeCandidate[]): string | undefined {
  let best: InitiativeCandidate | undefined
  for (const candidate of candidates) {
    if (best === undefined || clampUnit(candidate.salience) > clampUnit(best.salience))
      best = candidate
  }
  return best?.atomId
}

/**
 * Her tempo from arousal: how fast a silence presses on her.
 *
 * Exponential in arousal, so equal steps of arousal scale time by equal
 * factors, and a resting mood gives exactly 1.
 */
export function initiativeTempo(arousal: number | undefined, config: Partial<InitiativeConfig> = {}): number {
  if (arousal === undefined || !Number.isFinite(arousal))
    return 1
  const resolved: InitiativeConfig = { ...createDefaultInitiativeConfig(), ...config }
  return 2 ** (resolved.arousalGain * (clampUnit(arousal) - resolved.restingArousal))
}

/** The pace a caller supplies, kept within a factor of four either way. `1` when omitted or invalid. */
function paceOf(pace: number | undefined): number {
  if (pace === undefined || !Number.isFinite(pace) || pace <= 0)
    return 1
  return Math.min(4, Math.max(0.25, pace))
}

/**
 * The best act available, before the threshold or the chance draw decides.
 *
 * Each kind is a product of terms on `[0, 1]`, like the topic urge:
 * - topic: silence pressure × salience × novelty.
 * - musing: boredom × `musingWeight` × novelty of musing.
 * - follow-up: pressure after the unanswered wait. The remark itself is the
 *   subject, so it needs no salience term.
 * - reunion: length of the absence × freshness of the return. It does not
 *   read the silence, because an absence is a silence by definition.
 * - check-in: silence pressure × how apt asking about the plan is.
 * - activity: boredom × `activityWeight` × novelty of suggesting one.
 * - late-night: silence pressure × lateness × confidence in the habit ×
 *   novelty of remarking on it.
 * - send-off: silence pressure × how apt mentioning the plan is.
 * - intention: silence pressure × how ready she is to act on it.
 * - expected: silence pressure × how much she expects the subject × novelty
 *   of the subject.
 * - reminder: promptness × how apt the reminder still is. Promptness is the
 *   silence on a short scale, because a reminder is due at its time.
 * - milestone: silence pressure × `milestoneWeight`.
 * - mood-shift: silence pressure × how marked the shift is.
 */
function bestAct(state: InitiativeState, config: InitiativeConfig, tempo: number): InitiativeAct | undefined {
  const silenceMs = Math.max(0, state.now - state.lastInteractionAt) * tempo
  const silencePressure = saturate(silenceMs, config.silenceScaleMs)
  let best: InitiativeAct | undefined

  const consider = (act: InitiativeAct) => {
    // Strictly greater keeps the first of equally urgent acts, so a caller
    // that hands over an ordered focus keeps that order's intent.
    if (best === undefined || act.urge > best.urge)
      best = act
  }

  for (const candidate of state.candidates) {
    const salience = clampUnit(candidate.salience)
    const novelty = noveltyOf(candidate.atomId, state, config)
    consider({ act: true, kind: 'topic', topicAtomId: candidate.atomId, urge: silencePressure * salience * novelty, silencePressure, salience, novelty, tempo })
  }

  if (state.musing) {
    const boredom = saturate(silenceMs, config.boredomScaleMs)
    const novelty = state.lastMusingAt === undefined ? 1 : saturate(state.now - state.lastMusingAt, config.noveltyRecoveryMs)
    consider({ act: true, kind: 'musing', urge: boredom * clampUnit(config.musingWeight) * novelty, boredom, novelty, tempo })
  }

  const unanswered = state.unanswered
  if (unanswered && !unanswered.followedUp) {
    const waitedMs = Math.max(0, state.now - unanswered.at)
    const urge = saturate((waitedMs - config.followUpDelayMs) * tempo, config.followUpScaleMs)
    consider({ act: true, kind: 'follow-up', ...(unanswered.atomId !== undefined ? { topicAtomId: unanswered.atomId } : {}), urge, waitedMs, tempo })
  }

  const returned = state.returned
  if (returned) {
    const awayMs = Number.isFinite(returned.awayMs) ? Math.max(0, returned.awayMs) : 0
    const sinceReturnMs = Math.max(0, state.now - returned.at)
    const freshness = config.reunionWindowMs <= 0 ? (sinceReturnMs === 0 ? 1 : 0) : Math.exp(-sinceReturnMs / config.reunionWindowMs)
    const held = firmestCandidate(state.candidates)
    consider({ act: true, kind: 'reunion', ...(held !== undefined ? { topicAtomId: held } : {}), urge: saturate(awayMs, config.reunionScaleMs) * freshness, awayMs, freshness, tempo })
  }

  for (const plan of state.plans ?? []) {
    const salience = clampUnit(plan.salience)
    consider({ act: true, kind: 'check-in', planId: plan.id, what: plan.what, urge: silencePressure * salience, silencePressure, salience, tempo })
  }

  const activity = state.activities?.[0]
  if (activity !== undefined) {
    const boredom = saturate(silenceMs, config.boredomScaleMs)
    const novelty = state.lastActivityAt === undefined ? 1 : saturate(state.now - state.lastActivityAt, config.noveltyRecoveryMs)
    consider({ act: true, kind: 'activity', activity, urge: boredom * clampUnit(config.activityWeight) * novelty, boredom, novelty, tempo })
  }

  const lateness = state.lateness
  if (lateness && Number.isFinite(lateness.pastUsualMs) && lateness.pastUsualMs <= config.lateNightSpanMs) {
    const confidence = clampUnit(lateness.confidence)
    const late = saturate(lateness.pastUsualMs + config.lateNightLeadMs, config.lateNightScaleMs)
    const novelty = state.lastLateNightAt === undefined ? 1 : saturate(state.now - state.lastLateNightAt, config.lateNightRecoveryMs)
    consider({ act: true, kind: 'late-night', pastUsualMs: lateness.pastUsualMs, urge: silencePressure * late * confidence * novelty, silencePressure, confidence, tempo })
  }

  for (const plan of state.upcoming ?? []) {
    const salience = clampUnit(plan.salience)
    consider({ act: true, kind: 'send-off', planId: plan.id, what: plan.what, dueInMs: plan.dueInMs, urge: silencePressure * salience, silencePressure, salience, tempo })
  }

  for (const intention of state.intentions ?? []) {
    const salience = clampUnit(intention.salience)
    consider({ act: true, kind: 'intention', intentionId: intention.id, what: intention.what, urge: silencePressure * salience, silencePressure, salience, tempo })
  }

  for (const expected of state.expected ?? []) {
    const expectation = clampUnit(expected.expectation)
    const novelty = noveltyOf(expected.subject, state, config)
    consider({ act: true, kind: 'expected', topicAtomId: expected.subject, urge: silencePressure * expectation * novelty, silencePressure, expectation, novelty, tempo })
  }

  for (const reminder of state.reminders ?? []) {
    const salience = clampUnit(reminder.salience)
    const promptness = saturate(silenceMs, config.reminderSilenceScaleMs)
    const lateMs = Number.isFinite(reminder.lateMs) ? Math.max(0, reminder.lateMs) : 0
    consider({ act: true, kind: 'reminder', reminderId: reminder.id, what: reminder.what, lateMs, urge: promptness * salience, promptness, salience, tempo })
  }

  const milestone = state.milestones?.[0]
  if (milestone !== undefined)
    consider({ act: true, kind: 'milestone', milestoneId: milestone.id, milestone: milestone.kind, count: milestone.count, urge: silencePressure * clampUnit(config.milestoneWeight), silencePressure, tempo })

  const moodShift = state.moodShift
  if (moodShift) {
    const strength = clampUnit(moodShift.strength)
    consider({ act: true, kind: 'mood-shift', direction: moodShift.direction, urge: silencePressure * strength, silencePressure, strength, tempo })
  }

  return best
}

/**
 * Chance mode: whether this draw fires.
 *
 * Speaking is a Poisson process whose rate grows with the urge: the rate at
 * the threshold gives a mean wait of `meanWaitAtThresholdMs`, and the rate
 * scales with `(urge / threshold) ^ hazardExponent`. Over a poll of `elapsedMs`,
 * the chance to fire is `1 - exp(-rate * elapsedMs)`. She speaks at unplanned
 * moments, yet a pressing urge still makes her speak soon.
 */
function fires(urge: number, chance: InitiativeChance, config: InitiativeConfig): boolean {
  if (config.threshold <= 0)
    return true
  const ratio = urge / config.threshold
  if (ratio < config.hazardFloor)
    return false
  const rate = ratio ** config.hazardExponent / Math.max(1, config.meanWaitAtThresholdMs)
  const probability = 1 - Math.exp(-rate * Math.max(0, chance.elapsedMs))
  return chance.random < probability
}

/**
 * Decides whether to speak unprompted, and on what.
 *
 * Thirteen kinds of act compete, and the most urgent one wins:
 * - `topic` picks up a subject that came up earlier. Its urge is the product
 *   of how long the silence has run, how much attention the subject holds,
 *   and how fresh it is. A product rather than a sum, because each term is a
 *   veto: a subject just discussed, one nothing attends to, or a silence that
 *   has barely started should each on its own keep her quiet.
 * - `musing` brings up a subject of her own choosing after a long lull. Only with `musing: true`.
 * - `follow-up` follows up her own unanswered remark, once.
 * - `reunion` greets the other party right after they come back. Only with `returned`.
 * - `check-in` asks how a plan of the other party went. Only with `plans`.
 * - `activity` suggests something to do together after a long lull. Only with `activities`.
 * - `late-night` remarks on the late hour. Only with `lateness`.
 * - `send-off` mentions a plan of the other party shortly before it starts. Only with `upcoming`.
 * - `intention` acts on something she decided she wants to do. Only with `intentions`.
 * - `expected` asks about a subject the other party usually brings up. Only with `expected`.
 * - `reminder` gives a reminder the other party asked for, at its time. Only with `reminders`.
 * - `milestone` mentions a milestone of the acquaintance. Only with `milestones`.
 * - `mood-shift` remarks that the other party seems lower or higher than usual. Only with `moodShift`.
 *
 * Arousal scales how fast every silence presses on her, and `pace` scales it further. Without a `chance`
 * draw, she speaks when the urge reaches the threshold. With one, the urge
 * sets a rate, and the draw decides whether she speaks now.
 */
export function decideInitiative(
  state: InitiativeState,
  config: Partial<InitiativeConfig> = {},
): InitiativeDecision {
  const resolved: InitiativeConfig = { ...createDefaultInitiativeConfig(), ...config }

  // The refractory gap is absolute: it precedes scoring so that a burst of
  // salience cannot talk the character over its own last unprompted turn.
  if (state.lastInitiativeAt !== undefined
    && state.now - state.lastInitiativeAt < resolved.refractoryMs) {
    return { act: false, reason: 'refractory', urge: 0 }
  }

  const best = bestAct(state, resolved, initiativeTempo(state.arousal, resolved) * paceOf(state.pace))
  if (best === undefined)
    return { act: false, reason: 'no-candidates', urge: 0 }

  if (state.chance) {
    if (best.urge < resolved.threshold * resolved.hazardFloor)
      return { act: false, reason: 'below-threshold', urge: best.urge }
    return fires(best.urge, state.chance, resolved) ? best : { act: false, reason: 'not-yet', urge: best.urge }
  }

  if (best.urge < resolved.threshold)
    return { act: false, reason: 'below-threshold', urge: best.urge }

  return best
}

/**
 * Joins candidates from several sources, such as episodic memory and the
 * attention focus. A subject that appears more than once keeps its highest
 * salience, so one source can raise a subject but never lower it.
 */
export function mergeCandidates(...sources: readonly (readonly InitiativeCandidate[])[]): InitiativeCandidate[] {
  const merged = new Map<string, number>()
  for (const source of sources) {
    for (const { atomId, salience } of source)
      merged.set(atomId, Math.max(merged.get(atomId) ?? -Infinity, salience))
  }
  return [...merged].map(([atomId, salience]) => ({ atomId, salience }))
}

/**
 * Reads the attention economy's current focus as initiative candidates.
 *
 * Short-term importance is already the economy's answer to "what matters now",
 * so it is taken as salience directly. Kept separate from
 * {@link decideInitiative} so the decision stays pure and testable without an
 * AtomSpace.
 */
export function candidatesFromFocus(ecan: ECAN): InitiativeCandidate[] {
  return ecan.getAttentionalFocus().map(atom => ({
    atomId: atom.id,
    salience: atom.attentionValue.sti,
  }))
}
