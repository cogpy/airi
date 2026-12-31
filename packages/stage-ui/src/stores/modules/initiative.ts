import type { HeldOpinion, MoodBaseline, MoodShift, Opinion } from '@proj-airi/cognitive-airicog/affect'
import type { TopicAttention } from '@proj-airi/cognitive-airicog/attention'
import type { FloorBalance, FloorStance, InitiativeDecision, RaisedTopic, ReturnedPresence, UnansweredInitiative } from '@proj-airi/cognitive-airicog/initiative'
import type { Acquaintance, Anticipation, ArrivalTiming, Availability, CuedEpisode, Episode, Intention, Reminder, Routine, SubjectHabits } from '@proj-airi/cognitive-airicog/memory'
import type { Temperament, TemperamentSnapshot } from '@proj-airi/cognitive-airicog/ontogenesis'

import type { AiriExtension } from '../../types/airiCard'

import {
  arrivalTiming,
  asInitiativeCandidates,
  asInitiativeIntentions,
  asInitiativeMoodShift,
  asInitiativePlans,
  asInitiativeReminders,
  asUpcomingPlans,
  createAcquaintance,
  createAnticipation,
  createAvailability,
  createDefaultInitiativeConfig,
  createFloorBalance,
  createMoodBaseline,
  createOrchestrator,
  createReminder,
  createRoutine,
  createSubjectHabits,
  createTemperament,
  createTopicAttention,
  decideInitiative,
  departureTiming,
  dueMilestones,
  floorStance,
  formIntentions,
  heldOpinions,
  holdIntentions,
  markMilestone,
  markSentOff,
  mergeCandidates,
  missingSubjects,
  moodShift,
  nextUpcoming,
  noteArrival,
  noteAsked,
  noteConversationDay,
  noteDeparture,
  noteMoodRemarked,
  noteFeeling as noteOpinionFeeling,
  noteOutcome,
  noteSubject as noteSubjectHabit,
  noteTurn,
  noteUserValence,
  recall,
  recallForCue,
  receptiveness,
  rehearse,
  shouldRetain,
  shouldRetainAnticipation,
  shouldRetainIntention,
  shouldRetainReminder,
  subjectSurprise,
  topicAttentionEcanConfig,
  turnEffort,
} from '@proj-airi/cognitive-airicog'
import { useDocumentVisibility, useLocalStorage } from '@vueuse/core'
import { differenceInCalendarDays, getHours, getMinutes, subHours } from 'date-fns'
import { defineStore } from 'pinia'
import { array, number, object, optional, picklist, safeParse, string } from 'valibot'
import { computed, ref, watch } from 'vue'

/** The character whose state the store holds before a host names one. */
const DEFAULT_CHARACTER = 'default'

/**
 * How long after she speaks up an answer counts as a reply to her. Later, she
 * counts as ignored.
 */
const ANSWER_WINDOW_MS = 120_000

/** Shortest absence that counts as a return. A shorter gap is not an absence. */
const RETURN_MIN_AWAY_MS = 900_000

/** Most episodes kept for one character between sessions. The firmest ones stay. */
const MAX_KEPT_EPISODES = 200

/** Most plans held for one character. The oldest one goes first. */
const MAX_PLANS = 20

/** Most reminders held for one character. The oldest one goes first. */
const MAX_REMINDERS = 20

/**
 * Shortest absence that counts toward the routine. A shorter gap is a break
 * within a day, not the end of one, so it says nothing about when the user
 * usually comes and goes.
 */
const ROUTINE_MIN_AWAY_MS = 4 * 3_600_000

/** How long a memory that came back stays out of the next callbacks. */
const CALLBACK_REOFFER_MS = 30 * 60_000

const HOUR_MS = 3_600_000

/**
 * How far ahead a plan still counts as the next thing the user does. At a
 * good night, a plan within this time is worth a mention.
 */
const SEND_OFF_HORIZON_MS = 24 * HOUR_MS

/**
 * The local hour at which a day of conversation starts. A talk that runs
 * past midnight belongs to the evening before.
 */
const DAY_START_HOUR = 4

/** The day from which days of conversation are counted. Any fixed local day does. */
const DAY_EPOCH = new Date(2000, 0, 1)

/** Surprise, `0` to `1`, at or above which a subject counts as a surprise. */
const SURPRISE_THRESHOLD = 0.5

/** The local hour of `at`, `0` to `24`, with minutes as a fraction. */
function localHourOf(at: number): number {
  return getHours(at) + getMinutes(at) / 60
}

/** The day of conversation that `at` belongs to, as a count of local days. */
function localDayOf(at: number): number {
  return differenceInCalendarDays(subHours(at, DAY_START_HOUR), DAY_EPOCH)
}

/** How an unprompted remark of hers ended. */
export type InitiativeOutcome = 'answered' | 'ignored'

/** What she keeps of one character between sessions, on this device. */
interface MemorySnapshot {
  episodes: Episode[]
  lastReflectionAt?: number
  /** What she wants to do later. Only for a card with `intend`. */
  intentions?: Intention[]
}

/** The shape of a stored {@link MemorySnapshot}. Stored data can be from another version. */
const memorySnapshotSchema = object({
  episodes: array(object({
    id: string(),
    atomId: optional(string()),
    at: number(),
    salience: number(),
    valence: optional(number()),
    recalledAt: optional(array(number())),
    kind: optional(picklist(['experience', 'reflection'])),
    sources: optional(array(string())),
  })),
  lastReflectionAt: optional(number()),
  intentions: optional(array(object({ id: string(), what: string(), at: number() }))),
})

/** The shape of a stored {@link Routine}. */
const habitSchema = object({ x: number(), y: number(), weight: number() })
const routineSchema = object({ arrivals: habitSchema, departures: habitSchema })

/** The shape of the stored opinions of one character. */
const opinionsSchema = array(object({
  subject: string(),
  attitude: number(),
  exposure: number(),
  at: number(),
}))

/** The shape of the stored plans of one character. */
const plansSchema = array(object({
  id: string(),
  what: string(),
  dueAt: number(),
  notedAt: number(),
  sentOffAt: optional(number()),
}))

/** The shape of the stored {@link SubjectHabits} of one character. */
const subjectHabitsSchema = object({
  days: number(),
  lastDay: optional(number()),
  novelty: number(),
  subjects: array(object({
    subject: string(),
    weight: number(),
    lastDay: number(),
    askedDay: optional(number()),
  })),
})

/** The shape of the stored reminders of one character. */
const remindersSchema = array(object({
  id: string(),
  what: string(),
  dueAt: number(),
  notedAt: number(),
}))

/** The shape of the stored {@link Availability} of one character. */
const availabilitySchema = object({ answered: array(number()), total: array(number()) })

/** The shape of the stored {@link Acquaintance} of one character. */
const acquaintanceSchema = object({
  firstDay: optional(number()),
  lastDay: optional(number()),
  days: number(),
  streak: number(),
  marked: array(string()),
})

/** The shape of the stored {@link MoodBaseline} of the user, for one character. */
const moodBaselineSchema = object({
  usual: number(),
  variance: number(),
  days: number(),
  lastDay: optional(number()),
  todaySum: number(),
  todayCount: number(),
  remarkedDay: optional(number()),
})

/** What she learned about speaking up, for display. */
export interface LearnedTemperament {
  /** Multiplier on the card threshold. Below `1` speaks more readily. */
  thresholdFactor: number
  /** Running rate at which she was answered, `0` to `1`. */
  answerRate: number
}

/** How a character card configures speaking up. */
export type AiriInitiativeSettings = NonNullable<AiriExtension['modules']['initiative']>

/**
 * The two moments the character needs to know about, named in its own terms
 * rather than the chat runtime's.
 *
 * Kept structural so the store can be driven by the real chat store, by a
 * different transport, or by a fake in a test, without importing any of them.
 * A host adapts its own hooks onto this:
 *
 * ```ts
 * initiative.bindToChat({
 *   onUserMessage: cb => chat.onBeforeMessageComposed(async message => cb(message)),
 *   onAssistantDone: cb => chat.onAssistantResponseEnd(async message => cb(message)),
 * })
 * ```
 */
export interface InitiativeChatBindings {
  /** Subscribes to the other party speaking. Returns an unsubscribe. */
  onUserMessage: (handler: (message: string) => void) => () => void
  /** Subscribes to the character finishing a reply. Returns an unsubscribe. */
  onAssistantDone: (handler: (message: string) => void) => () => void
}

export interface BindToChatOptions {
  /**
   * Names the subject of a message, so what was said can be remembered as
   * having a subject at all rather than as loose text.
   *
   * Deliberately injected rather than guessed here: identifying a subject needs
   * the model or the AtomSpace, and keyword matching would quietly fill memory
   * with junk topics. Without it the store still tracks when things happened —
   * enough to know a lull has begun, not enough to have something to raise.
   *
   * May be asynchronous, since naming a subject usually means asking a model.
   * The episode is dated when the message arrived rather than when the answer
   * came back, so a slow extractor does not make an old remark look recent.
   */
  deriveTopic?: (message: string) => string | undefined | Promise<string | undefined>
  /** Attention to record for remembered messages. @default 0.6 */
  salience?: number
}

/**
 * Runs the character's own turn-taking: notices when the conversation has gone
 * quiet, decides whether to break the silence, and remembers what it has been
 * told so that later lulls have something to be about.
 *
 * The judgement lives in `@proj-airi/cognitive-airicog`; this store owns the
 * mutable session state those pure functions read, and the clock that drives them.
 */
export const useInitiativeStore = defineStore('initiative', () => {
  const episodes = ref<Episode[]>([])
  /**
   * When she last reflected, or `undefined` if never this session. Runtime
   * state only, like `episodes`: both start empty in a new session.
   */
  const lastReflectionAt = ref<number>()
  const recentlyRaised = ref<RaisedTopic[]>([])
  const lastInteractionAt = ref(Date.now())
  const lastInitiativeAt = ref<number | undefined>(undefined)

  const running = ref(false)
  const handlers = new Set<(decision: Extract<InitiativeDecision, { act: true }>) => void>()

  let timer: ReturnType<typeof setInterval> | undefined

  /**
   * One cognitive agent for each character: its AtomSpace and attention
   * economy hold what is on that character's mind. Topics that come up
   * together become associated, so mentioning one brings the other to mind.
   * Runtime state, like `episodes`. Not reactive: it is read only when she
   * decides whether to speak.
   */
  const orchestrator = createOrchestrator({ enableGC: false })
  const minds = new Map<string, TopicAttention>()
  const activeCharacterId = ref(DEFAULT_CHARACTER)

  function mindOf(characterId: string): TopicAttention {
    let found = minds.get(characterId)
    if (!found) {
      found = createTopicAttention({}, orchestrator.getOrCreateAgent(characterId, topicAttentionEcanConfig()))
      minds.set(characterId, found)
    }
    return found
  }

  let mind = mindOf(DEFAULT_CHARACTER)

  /** Runtime state of the characters that are not active. */
  const parked = new Map<string, {
    episodes: Episode[]
    lastReflectionAt: number | undefined
    recentlyRaised: RaisedTopic[]
    lastInitiativeAt: number | undefined
    lastMusingAt?: number
  }>()

  /**
   * What each character learned about speaking up, kept on this device. Only
   * a card with `adapt` reads or changes it.
   */
  const temperamentSnapshots = useLocalStorage<Record<string, TemperamentSnapshot>>('settings/initiative/temperaments', {})
  const temperaments = new Map<string, Temperament>()
  /** When she last spoke up, while no answer or silence has settled it. */
  let awaitingAnswerSince: number | undefined
  /** What she said that nobody answered yet, for a follow-up. The user speaking clears it. */
  let unanswered: UnansweredInitiative | undefined
  /** When she last brought up a subject of her own choice. */
  let lastMusingAt: number | undefined
  /** When `poll` last ran, so a spontaneous chance covers only the time since. */
  let lastPollAt: number | undefined
  /** Where her current arousal comes from, when a host supplies one. */
  let moodSource: (() => number | undefined) | undefined
  /** Where the things she can suggest doing come from, when a host supplies one. */
  let activitySource: (() => readonly string[]) | undefined
  /** When she last suggested an activity. */
  let lastActivityAt: number | undefined
  /** The user came back and she has not greeted them yet. Her speaking or the user's clears it. */
  let returned: ReturnedPresence | undefined
  const outcomeHandlers = new Set<(outcome: InitiativeOutcome) => void>()
  /** How the last return compared with the usual arrival, for the greeting. */
  let lastArrival: ArrivalTiming | undefined
  /** When she last remarked on the late hour. */
  let lastLateNightAt: number | undefined
  /** The plan of the user that her last remark on the late hour can mention. */
  let goodNightPlan: { what: string, dueInMs: number } | undefined
  /** When each memory last came back as a callback, by episode id. */
  const offeredAt = new Map<string, number>()
  /** The characters configured at least once since the app started. */
  const sessionStarted = new Set<string>()
  /** What each character wants to do later. A card with `keepMemory` keeps it between sessions. */
  const intentionsByCharacter = new Map<string, Intention[]>()
  /** Who carries the conversation with each character, since the user last came back. */
  const balances = new Map<string, FloorBalance>()
  /** The subjects that surprised each character in this session, with how much. */
  const surprises = new Map<string, Map<string, number>>()

  /**
   * What each character keeps between sessions, on this device. Only a card
   * with `keepMemory` reads or changes it.
   */
  const memorySnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/memories', {})
  /** When the user last spoke to each character, or came back to it. For `greetOnReturn`. */
  const lastSeen = useLocalStorage<Record<string, number>>('settings/initiative/last-seen', {})
  /**
   * The plans the user told each character about, kept on this device. A
   * plan is useless unless it survives a restart, so a card with `anticipate`
   * always keeps them.
   */
  const planSnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/plans', {})
  /** When the user usually comes and goes, for each character. Only a card with `learnRoutine` reads or changes it. */
  const routineSnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/routines', {})
  /** What each character has come to feel about subjects. Only a card with `opinions` changes it. */
  const opinionSnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/opinions', {})
  /** Which subjects the user usually brings up, for each character. Only a card with `expectSubjects` changes it. */
  const subjectHabitSnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/subject-habits', {})
  /**
   * What the user asked each character to remind them of, kept on this
   * device. A reminder is useless unless it survives a restart, so a card
   * with `remind` always keeps them.
   */
  const reminderSnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/reminders', {})
  /** At which hours the user answers each character. Only a card with `learnAvailability` changes it. */
  const availabilitySnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/availability', {})
  /** How long the user and each character have known each other. Only a card with `milestones` changes it. */
  const acquaintanceSnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/acquaintance', {})
  /** The usual mood of the user with each character. Only a card with `noticeMood` changes it. */
  const userMoodSnapshots = useLocalStorage<Record<string, unknown>>('settings/initiative/user-mood', {})

  /**
   * How the active character card configures speaking up, with the module's own
   * defaults where the card is silent.
   *
   * Read through a getter the host supplies rather than by reaching for the card
   * store, so this store stays testable and the card remains the single place a
   * character's behaviour is declared.
   */
  const cardSettings = ref<AiriInitiativeSettings>({})

  function configure(settings: AiriInitiativeSettings): void {
    cardSettings.value = settings
    restoreMemory()

    // The first time a character is configured in a session can be a return:
    // the app started, or the user came back to this character. A later
    // call is a settings change, not a return.
    const characterId = activeCharacterId.value
    if (sessionStarted.has(characterId))
      return
    sessionStarted.add(characterId)
    const seenAt = lastSeen.value[characterId]
    if (seenAt !== undefined)
      noteReturn(Date.now() - seenAt)
  }

  /**
   * Brings back what the active character kept, for a card with `keepMemory`.
   * Another card leaves the kept memory unread. `dropKeptMemory` deletes it.
   */
  function restoreMemory(): void {
    const characterId = activeCharacterId.value
    if (!cardSettings.value.keepMemory)
      return

    const stored = safeParse(memorySnapshotSchema, memorySnapshots.value[characterId])
    if (!stored.success)
      return

    const known = new Set(episodes.value.map(episode => episode.id))
    const restored = stored.output.episodes.filter(episode => !known.has(episode.id))
    if (restored.length > 0)
      episodes.value = [...restored, ...episodes.value]
    lastReflectionAt.value ??= stored.output.lastReflectionAt

    const held = intentionsOf(characterId)
    const heldIds = new Set(held.map(intention => intention.id))
    const keptIntentions = (stored.output.intentions ?? []).filter(intention => !heldIds.has(intention.id))
    if (keptIntentions.length > 0)
      intentionsByCharacter.set(characterId, holdIntentions(keptIntentions, held))
  }

  /** Keeps the active character's memory, for a card with `keepMemory`. */
  function keepMemory(now: number = Date.now()): void {
    if (!cardSettings.value.keepMemory)
      return

    const snapshot: MemorySnapshot = {
      episodes: recall(episodes.value, now)
        .slice(0, MAX_KEPT_EPISODES)
        .map(recalled => recalled.episode)
        .sort((a, b) => a.at - b.at),
      ...(lastReflectionAt.value !== undefined ? { lastReflectionAt: lastReflectionAt.value } : {}),
      ...(intentionsOf().length > 0 ? { intentions: [...intentionsOf()] } : {}),
    }
    memorySnapshots.value = { ...memorySnapshots.value, [activeCharacterId.value]: snapshot }
  }

  /**
   * Deletes what `characterId` kept between sessions. For the moment a user
   * turns `keepMemory` off. What she holds in this session stays until it fades.
   */
  function dropKeptMemory(characterId: string): void {
    if (!(characterId in memorySnapshots.value))
      return
    memorySnapshots.value = Object.fromEntries(Object.entries(memorySnapshots.value).filter(([id]) => id !== characterId))
  }

  function markSeen(at: number): void {
    lastSeen.value = { ...lastSeen.value, [activeCharacterId.value]: at }
  }

  /** When the user usually comes and goes, as `characterId` learned it. */
  function routineOf(characterId?: string): Routine {
    const stored = safeParse(routineSchema, routineSnapshots.value[characterId ?? activeCharacterId.value])
    return stored.success ? stored.output : createRoutine()
  }

  /**
   * Records that the user came back after `awayMs`. A gap under fifteen
   * minutes is not an absence.
   *
   * - A card with `learnRoutine` learns from an absence of four hours or more:
   *   the user left at `now - awayMs` and came back at `now`. It first
   *   compares the arrival with the usual one, for the greeting.
   * - A card with `greetOnReturn` can then greet them first.
   */
  function noteReturn(awayMs: number, now: number = Date.now()): void {
    if (!(awayMs >= RETURN_MIN_AWAY_MS))
      return

    lastArrival = undefined
    if (cardSettings.value.learnRoutine && awayMs >= ROUTINE_MIN_AWAY_MS) {
      const routine = routineOf()
      lastArrival = arrivalTiming(routine, localHourOf(now))
      const learned = noteArrival(noteDeparture(routine, localHourOf(now - awayMs)), localHourOf(now))
      routineSnapshots.value = { ...routineSnapshots.value, [activeCharacterId.value]: learned }
    }

    markSeen(now)
    // Who carried the conversation before the absence says nothing about now.
    balances.delete(activeCharacterId.value)
    if (cardSettings.value.greetOnReturn)
      returned = { at: now, awayMs }
  }

  /**
   * How the last return compared with the usual arrival, or `undefined` when
   * the routine is not known well enough, or the user has not left and come back.
   */
  function arrivalOfReturn(): ArrivalTiming | undefined {
    return lastArrival
  }

  /** What `characterId` has come to feel about subjects, as stored. */
  function storedOpinionsOf(characterId: string): Opinion[] {
    const stored = safeParse(opinionsSchema, opinionSnapshots.value[characterId])
    return stored.success ? stored.output : []
  }

  /**
   * Records that `characterId` felt `valence`, `-1` to `1`, while `subject`
   * was being talked about. Without an id, the active character.
   */
  function noteFeeling(entry: { subject: string, valence: number, characterId?: string }, at: number = Date.now()): void {
    const characterId = entry.characterId ?? activeCharacterId.value
    opinionSnapshots.value = { ...opinionSnapshots.value, [characterId]: noteOpinionFeeling(storedOpinionsOf(characterId), entry.subject, entry.valence, at) }
  }

  /** The opinions that `characterId` holds, strongest first. Without an id, the active character's. */
  function opinionsOf(characterId?: string): HeldOpinion[] {
    return heldOpinions(storedOpinionsOf(characterId ?? activeCharacterId.value))
  }

  /**
   * The older memories of `characterId` that `cue` brings back, most apt first.
   * Without an id, the active character's.
   *
   * A memory that comes back is rehearsed, because the subject came up again.
   * It then stays out of the callbacks for half an hour, so she does not bring
   * the same memory back on each message.
   */
  function recallFor(cue: string, characterId?: string, now: number = Date.now()): CuedEpisode[] {
    const memory = memoryOf(characterId)
    const recalled = recallForCue(memory.episodes, cue, now)
      .filter(entry => (offeredAt.get(entry.episode.id) ?? Number.NEGATIVE_INFINITY) <= now - CALLBACK_REOFFER_MS)

    for (const { episode } of recalled) {
      offeredAt.set(episode.id, now)
      const index = memory.episodes.findIndex(held => held.id === episode.id)
      if (index >= 0)
        memory.episodes[index] = rehearse(memory.episodes[index]!, now)
    }
    if (recalled.length > 0 && (characterId === undefined || characterId === activeCharacterId.value))
      keepMemory(now)

    return recalled
  }

  /** Which subjects the user usually brings up with `characterId`, as stored. Without an id, the active character. */
  function subjectHabitsOf(characterId?: string): SubjectHabits {
    const stored = safeParse(subjectHabitsSchema, subjectHabitSnapshots.value[characterId ?? activeCharacterId.value])
    return stored.success ? stored.output : createSubjectHabits()
  }

  /**
   * Records that the user brought up `subject` with `characterId`, and
   * returns how surprising that was, `0` to `1`. Without an id, the active
   * character. A subject counts once for each day of conversation.
   */
  function noteSubject(entry: { subject: string, characterId?: string }, at: number = Date.now()): number {
    const characterId = entry.characterId ?? activeCharacterId.value
    const habits = subjectHabitsOf(characterId)
    const day = localDayOf(at)
    const { surprise } = subjectSurprise(habits, entry.subject, day)
    subjectHabitSnapshots.value = { ...subjectHabitSnapshots.value, [characterId]: noteSubjectHabit(habits, entry.subject, day) }

    if (surprise >= SURPRISE_THRESHOLD) {
      const known = surprises.get(characterId) ?? new Map<string, number>()
      known.set(entry.subject.trim(), surprise)
      surprises.set(characterId, known)
    }
    return surprise
  }

  /**
   * How much `subject` surprised `characterId` in this session, `0` to `1`.
   * `0` for a subject that was no surprise. Without an id, the active character.
   */
  function surpriseOf(subject: string, characterId?: string): number {
    return surprises.get(characterId ?? activeCharacterId.value)?.get(subject.trim()) ?? 0
  }

  /** What `characterId` wants to do later, oldest first. Without an id, the active character. */
  function intentionsOf(characterId?: string): readonly Intention[] {
    return intentionsByCharacter.get(characterId ?? activeCharacterId.value) ?? []
  }

  /**
   * Keeps what `characterId` decided she wants to do, formed at `at`. An
   * intention in the same words as one she holds replaces it.
   */
  function recordIntentions(whats: readonly string[], at: number, characterId?: string): void {
    if (whats.length === 0)
      return
    const id = characterId ?? activeCharacterId.value
    intentionsByCharacter.set(id, holdIntentions(intentionsOf(id), formIntentions(whats, at)))
    if (id === activeCharacterId.value)
      keepMemory(at)
  }

  /**
   * Records one turn of the conversation with `characterId` by its text, and
   * returns who carries the conversation now. Without an id, the active character.
   */
  function noteTurnEffort(turn: { speaker: 'other' | 'self', text: string, characterId?: string }): FloorStance {
    const id = turn.characterId ?? activeCharacterId.value
    const balance = noteTurn(balances.get(id) ?? createFloorBalance(), { speaker: turn.speaker, effort: turnEffort(turn.text) })
    balances.set(id, balance)
    return floorStance(balance)
  }

  /** Who carries the conversation with `characterId` now. Without an id, the active character. */
  function stanceOf(characterId?: string): FloorStance {
    return floorStance(balances.get(characterId ?? activeCharacterId.value) ?? createFloorBalance())
  }

  /**
   * The next plan of the user that starts within a day, for a moment that is
   * a send-off anyway, such as a good night. Only for a card with
   * `anticipate` and `lookForward`. The plan is marked as mentioned, because
   * she mentions it now. `undefined` when there is none.
   */
  function takeUpcomingPlan(now: number): { what: string, dueInMs: number } | undefined {
    if (!cardSettings.value.anticipate || !cardSettings.value.lookForward)
      return undefined
    const next = nextUpcoming(plansOf(), now, SEND_OFF_HORIZON_MS)
    if (!next)
      return undefined
    setPlans(activeCharacterId.value, plansOf().map(plan => plan.id === next.id ? markSentOff(plan, now) : plan))
    return { what: next.what, dueInMs: next.dueAt - now }
  }

  /** What the user asked `characterId` to remind them of. Without an id, the active character. */
  function remindersOf(characterId?: string): readonly Reminder[] {
    const stored = safeParse(remindersSchema, reminderSnapshots.value[characterId ?? activeCharacterId.value])
    return stored.success ? stored.output : []
  }

  function setReminders(characterId: string, reminders: readonly Reminder[]): void {
    reminderSnapshots.value = { ...reminderSnapshots.value, [characterId]: [...reminders] }
  }

  /**
   * Keeps something the user asked to be reminded of, `minutesFromNow` after
   * `at`. A reminder with the same description replaces the earlier one, so a
   * correction of its time takes effect. A result that is not a usable
   * reminder is skipped.
   */
  function noteReminder(found: { what: string, minutesFromNow: number, characterId?: string }, at: number = Date.now()): void {
    const characterId = found.characterId ?? activeCharacterId.value
    const current = remindersOf(characterId)
    const reminder = createReminder({ id: `reminder_${at}_${current.length}`, what: found.what, minutesFromNow: found.minutesFromNow }, at)
    if (!reminder)
      return

    const same = reminder.what.toLowerCase()
    setReminders(characterId, [...current.filter(existing => existing.what.toLowerCase() !== same), reminder].slice(-MAX_REMINDERS))
  }

  /** At which hours the user answers `characterId`, as stored. Without an id, the active character. */
  function availabilityOf(characterId?: string): Availability {
    const stored = safeParse(availabilitySchema, availabilitySnapshots.value[characterId ?? activeCharacterId.value])
    return stored.success ? stored.output : createAvailability()
  }

  /** How long the user and `characterId` have known each other, as stored. Without an id, the active character. */
  function acquaintanceOf(characterId?: string): Acquaintance {
    const stored = safeParse(acquaintanceSchema, acquaintanceSnapshots.value[characterId ?? activeCharacterId.value])
    return stored.success ? stored.output : createAcquaintance()
  }

  /** The usual mood of the user with `characterId`, as stored. Without an id, the active character. */
  function userMoodOf(characterId?: string): MoodBaseline {
    const stored = safeParse(moodBaselineSchema, userMoodSnapshots.value[characterId ?? activeCharacterId.value])
    return stored.success ? stored.output : createMoodBaseline()
  }

  /**
   * Records the feeling of one user message to `characterId`, as a `valence`
   * from `-1` to `1`, and returns how the mood of the user today differs from
   * their usual one. Without an id, the active character.
   */
  function noteUserMood(entry: { valence: number, characterId?: string }, at: number = Date.now()): MoodShift {
    const characterId = entry.characterId ?? activeCharacterId.value
    const day = localDayOf(at)
    const baseline = noteUserValence(userMoodOf(characterId), entry.valence, day)
    userMoodSnapshots.value = { ...userMoodSnapshots.value, [characterId]: baseline }
    return moodShift(baseline, day)
  }

  /**
   * The plan of the user that her last remark on the late hour can mention:
   * the next one that starts within a day. `undefined` when there is none,
   * or for a card without `anticipate` and `lookForward`.
   */
  function planOfGoodNight(): { what: string, dueInMs: number } | undefined {
    return goodNightPlan
  }

  /** The plans of `characterId`, or of the active character without an id. */
  function plansOf(characterId?: string): readonly Anticipation[] {
    const stored = safeParse(plansSchema, planSnapshots.value[characterId ?? activeCharacterId.value])
    return stored.success ? stored.output : []
  }

  function setPlans(characterId: string, plans: readonly Anticipation[]): void {
    planSnapshots.value = { ...planSnapshots.value, [characterId]: [...plans] }
  }

  /**
   * Keeps something the user said is coming up, `hoursFromNow` after `at`.
   * A plan with the same description replaces the earlier one, so a
   * correction of its time takes effect. A result that is not a usable plan
   * is skipped.
   */
  function notePlan(found: { what: string, hoursFromNow: number, characterId?: string }, at: number = Date.now()): void {
    const characterId = found.characterId ?? activeCharacterId.value
    const current = plansOf(characterId)
    const plan = createAnticipation({ id: `plan_${at}_${current.length}`, what: found.what, hoursFromNow: found.hoursFromNow }, at)
    if (!plan)
      return

    const same = plan.what.toLowerCase()
    setPlans(characterId, [...current.filter(existing => existing.what.toLowerCase() !== same), plan].slice(-MAX_PLANS))
  }

  /**
   * Makes `characterId` the character whose memory, mind, and temperament the
   * store uses. The previous character's state is kept and comes back when it
   * is active again. An answer still awaited is dropped.
   */
  function useCharacter(characterId: string): void {
    if (characterId === activeCharacterId.value)
      return

    keepMemory()
    parked.set(activeCharacterId.value, {
      episodes: episodes.value,
      lastReflectionAt: lastReflectionAt.value,
      recentlyRaised: recentlyRaised.value,
      lastInitiativeAt: lastInitiativeAt.value,
      lastMusingAt,
    })
    const next = parked.get(characterId)
    parked.delete(characterId)
    episodes.value = next?.episodes ?? []
    lastReflectionAt.value = next?.lastReflectionAt
    recentlyRaised.value = next?.recentlyRaised ?? []
    lastInitiativeAt.value = next?.lastInitiativeAt
    lastMusingAt = next?.lastMusingAt
    awaitingAnswerSince = undefined
    unanswered = undefined
    returned = undefined
    lastArrival = undefined
    lastLateNightAt = undefined
    goodNightPlan = undefined
    lastActivityAt = undefined
    activeCharacterId.value = characterId
    mind = mindOf(characterId)
  }

  function activeTemperament(): Temperament | undefined {
    if (!cardSettings.value.adapt)
      return undefined
    const characterId = activeCharacterId.value
    let found = temperaments.get(characterId)
    if (!found) {
      found = createTemperament(temperamentSnapshots.value[characterId])
      temperaments.set(characterId, found)
    }
    return found
  }

  function settleAnswer(answered: boolean): void {
    const spokeAt = awaitingAnswerSince
    awaitingAnswerSince = undefined
    // The hour at which she spoke up, and whether the user answered, is what
    // a card with `learnAvailability` learns the busy hours from.
    if (cardSettings.value.learnAvailability && spokeAt !== undefined)
      availabilitySnapshots.value = { ...availabilitySnapshots.value, [activeCharacterId.value]: noteOutcome(availabilityOf(), localHourOf(spokeAt), answered) }
    for (const handler of outcomeHandlers)
      handler(answered ? 'answered' : 'ignored')
    const temperament = activeTemperament()
    if (!temperament)
      return
    temperament.recordOutcome(answered)
    temperamentSnapshots.value = { ...temperamentSnapshots.value, [activeCharacterId.value]: temperament.snapshot() }
  }

  /**
   * Records that the user spoke. Within two minutes of her speaking up, it
   * counts as an answer to her.
   */
  function noteUserTurn(at: number = Date.now(), characterId?: string): void {
    // A turn in another character's session does not answer this one.
    if (characterId !== undefined && characterId !== activeCharacterId.value)
      return
    unanswered = undefined
    // The user spoke first, so a greeting is moot.
    returned = undefined
    markSeen(at)
    if (cardSettings.value.milestones) {
      const known = acquaintanceOf()
      const counted = noteConversationDay(known, localDayOf(at))
      if (counted !== known)
        acquaintanceSnapshots.value = { ...acquaintanceSnapshots.value, [activeCharacterId.value]: counted }
    }
    if (awaitingAnswerSince !== undefined && at >= awaitingAnswerSince)
      settleAnswer(at - awaitingAnswerSince <= ANSWER_WINDOW_MS)
  }

  /** What `characterId` learned about speaking up, or `undefined` before any outcome. */
  function learnedTemperamentOf(characterId: string): LearnedTemperament | undefined {
    const snapshot = temperamentSnapshots.value[characterId]
    if (!snapshot)
      return undefined
    const temperament = createTemperament(snapshot)
    return { thresholdFactor: temperament.thresholdFactor(), answerRate: temperament.answerRate() }
  }

  const learnedTemperament = computed(() => learnedTemperamentOf(activeCharacterId.value))

  /**
   * Whether the character is allowed to speak during a lull at all.
   *
   * Off unless a card turns it on, matching how artistry gates its autonomy:
   * this changes what the character does unprompted, so it is a decision the
   * card makes, never a default.
   */
  function isEnabled(): boolean {
    return cardSettings.value.enabled ?? false
  }

  /**
   * Records that the conversation is live. Resets the silence the character is
   * measuring, so it never speaks over someone.
   */
  function noteInteraction(now: number = Date.now()): void {
    lastInteractionAt.value = now
  }

  /**
   * Remembers something as being about a subject without counting it as
   * interaction. For subjects named after the fact: `at` is when the remark
   * was made, and replaying it as interaction would move the lull's start back.
   */
  /**
   * The episodes and reflection time of `characterId`, active or not. Without
   * an id, the active character's.
   */
  function memoryOf(characterId?: string): { episodes: Episode[], lastReflectionAt: number | undefined, setLastReflectionAt: (at: number) => void } {
    if (characterId === undefined || characterId === activeCharacterId.value) {
      return {
        episodes: episodes.value,
        lastReflectionAt: lastReflectionAt.value,
        setLastReflectionAt: (at) => {
          lastReflectionAt.value = at
        },
      }
    }
    let state = parked.get(characterId)
    if (!state) {
      state = { episodes: [], lastReflectionAt: undefined, recentlyRaised: [], lastInitiativeAt: undefined }
      parked.set(characterId, state)
    }
    const parkedState = state
    return {
      episodes: parkedState.episodes,
      lastReflectionAt: parkedState.lastReflectionAt,
      setLastReflectionAt: (at) => {
        parkedState.lastReflectionAt = at
      },
    }
  }

  /** The episodes of `characterId`, or of the active character without an id. */
  function episodesOf(characterId?: string): readonly Episode[] {
    return memoryOf(characterId).episodes
  }

  /** When `characterId` last reflected, or the active character without an id. */
  function lastReflectionAtOf(characterId?: string): number | undefined {
    return memoryOf(characterId).lastReflectionAt
  }

  /**
   * `characterId` names the character whose session the remark came from. A
   * remark from another character's session goes to that character's memory
   * and mind, not the active one's.
   */
  function recordEpisode(
    entry: { topic: string, salience?: number, valence?: number, characterId?: string },
    at: number,
  ): void {
    const salience = entry.salience ?? 0.6
    const memory = memoryOf(entry.characterId)
    memory.episodes.push({
      id: `ep_${at}_${memory.episodes.length}`,
      atomId: entry.topic,
      at,
      salience,
      valence: entry.valence,
    })
    mindOf(entry.characterId ?? activeCharacterId.value).notice(entry.topic, salience, at)
    if (entry.characterId === undefined || entry.characterId === activeCharacterId.value)
      keepMemory(at)
  }

  /**
   * Keeps the insights of one reflection and marks it done at `at`. Called
   * with no insights when the reflection found nothing or failed, so the
   * refractory gap still applies and a failing model is not asked again at
   * once.
   */
  function recordReflection(insights: readonly Episode[], at: number, characterId?: string): void {
    const memory = memoryOf(characterId)
    memory.episodes.push(...insights)
    const characterMind = mindOf(characterId ?? activeCharacterId.value)
    for (const insight of insights) {
      if (insight.atomId !== undefined)
        characterMind.notice(insight.atomId, insight.salience, insight.at)
    }
    memory.setLastReflectionAt(at)
    if (characterId === undefined || characterId === activeCharacterId.value)
      keepMemory(at)
  }

  function remember(
    entry: { topic: string, salience?: number, valence?: number, characterId?: string },
    now: number = Date.now(),
  ): void {
    noteInteraction(now)
    recordEpisode(entry, now)
  }

  /**
   * Asks whether now is the moment to speak, and records the consequences if so.
   *
   * Raising a subject is noted so the character does not circle back to it, but
   * deliberately does not rehearse the memory. Rehearsal models a memory being
   * reinforced by use, and the character bringing something up unprompted — with
   * no reply yet — is not yet evidence it mattered. Counting it would make every
   * self-raised subject stronger than the ones it beat, so the same topic would
   * win again as soon as its novelty recovered, and the character would circle a
   * single subject. Reinforcement comes from the conversation instead: if this
   * lands, the reply is remembered as a new episode.
   */
  function poll(now: number = Date.now(), random: number = Math.random()): InitiativeDecision {
    if (awaitingAnswerSince !== undefined && now - awaitingAnswerSince > ANSWER_WINDOW_MS)
      settleAnswer(false)

    const { refractorySeconds, moodTempo, muse, spontaneous, followUp, greetOnReturn, anticipate, suggestActivities, learnRoutine, lookForward, expectSubjects, leadOrFollow, intend, learnAvailability, milestones: markMilestones, noticeMood, remind } = cardSettings.value
    const departure = learnRoutine ? departureTiming(routineOf(), localHourOf(now)) : undefined
    const plans = anticipate ? asInitiativePlans(plansOf(), now) : []
    const upcoming = anticipate && lookForward ? asUpcomingPlans(plansOf(), now) : []
    const intentions = intend ? asInitiativeIntentions(intentionsOf(), now) : []
    const expected = expectSubjects ? missingSubjects(subjectHabitsOf(), localDayOf(now)) : []
    const pace = leadOrFollow ? stanceOf().pace : 1
    const reminders = remind ? asInitiativeReminders(remindersOf(), now) : []
    const milestones = markMilestones ? dueMilestones(acquaintanceOf(), localDayOf(now)) : []
    const userMoodShift = noticeMood ? asInitiativeMoodShift(userMoodOf(), localDayOf(now)) : undefined
    const activities = suggestActivities ? activitySource?.() ?? [] : []
    const elapsedMs = lastPollAt === undefined ? 0 : now - lastPollAt
    lastPollAt = now
    // At an hour when the user rarely answers, she speaks up less readily.
    const factor = (activeTemperament()?.thresholdFactor() ?? 1)
      * (learnAvailability ? receptiveness(availabilityOf(), localHourOf(now)).factor : 1)
    const threshold = cardSettings.value.threshold === undefined && factor === 1
      ? undefined
      : Math.min(1, (cardSettings.value.threshold ?? createDefaultInitiativeConfig().threshold) * factor)

    const decision = decideInitiative({
      now,
      lastInteractionAt: lastInteractionAt.value,
      lastInitiativeAt: lastInitiativeAt.value,
      candidates: mergeCandidates(asInitiativeCandidates(episodes.value, now), mind.candidates()),
      recentlyRaised: recentlyRaised.value,
      ...(moodTempo ? { arousal: moodSource?.() } : {}),
      ...(muse ? { musing: true, lastMusingAt } : {}),
      ...(followUp ? { unanswered } : {}),
      ...(greetOnReturn && returned ? { returned } : {}),
      ...(plans.length > 0 ? { plans } : {}),
      ...(activities.length > 0 ? { activities, lastActivityAt } : {}),
      ...(departure ? { lateness: { pastUsualMs: departure.pastHours * HOUR_MS, confidence: departure.confidence }, lastLateNightAt } : {}),
      ...(upcoming.length > 0 ? { upcoming } : {}),
      ...(intentions.length > 0 ? { intentions } : {}),
      ...(expected.length > 0 ? { expected } : {}),
      ...(pace !== 1 ? { pace } : {}),
      ...(reminders.length > 0 ? { reminders } : {}),
      ...(milestones.length > 0 ? { milestones } : {}),
      ...(userMoodShift ? { moodShift: userMoodShift } : {}),
      ...(spontaneous ? { chance: { random, elapsedMs } } : {}),
    }, {
      ...(threshold !== undefined ? { threshold } : {}),
      ...(refractorySeconds !== undefined ? { refractoryMs: refractorySeconds * 1000 } : {}),
    })

    if (!decision.act)
      return decision

    lastInitiativeAt.value = now
    // She has spoken, so a greeting is moot.
    returned = undefined
    switch (decision.kind) {
      case 'follow-up':
        // A follow-up continues the remark it follows. The answer window and
        // the remark it waits on stay as they were.
        if (unanswered)
          unanswered = { ...unanswered, followedUp: true }
        break
      case 'reunion':
        // The user can have opened the app and left. An unanswered greeting
        // is not a remark she was ignored on, so nothing waits on it.
        unanswered = undefined
        break
      case 'late-night':
        // The user can have gone to bed. Like a greeting, nothing waits on it.
        lastLateNightAt = now
        unanswered = undefined
        // A good night is a send-off anyway, so what the user has next belongs in it.
        goodNightPlan = takeUpcomingPlan(now)
        break
      case 'topic':
        awaitingAnswerSince = now
        recentlyRaised.value.push({ atomId: decision.topicAtomId, at: now })
        unanswered = { at: now, atomId: decision.topicAtomId, followedUp: false }
        break
      case 'musing':
        awaitingAnswerSince = now
        lastMusingAt = now
        unanswered = { at: now, followedUp: false }
        break
      case 'check-in':
        awaitingAnswerSince = now
        // She asks about a plan once.
        setPlans(activeCharacterId.value, plansOf().filter(plan => plan.id !== decision.planId))
        unanswered = { at: now, followedUp: false }
        break
      case 'activity':
        awaitingAnswerSince = now
        lastActivityAt = now
        unanswered = { at: now, followedUp: false }
        break
      case 'send-off':
        // The user can be about to leave for it. Like a greeting, nothing
        // waits on it. The plan stays, so she can ask how it went afterwards.
        setPlans(activeCharacterId.value, plansOf().map(plan => plan.id === decision.planId ? markSentOff(plan, now) : plan))
        unanswered = undefined
        break
      case 'intention':
        awaitingAnswerSince = now
        // She acts on an intention once.
        intentionsByCharacter.set(activeCharacterId.value, intentionsOf().filter(intention => intention.id !== decision.intentionId))
        keepMemory(now)
        unanswered = { at: now, followedUp: false }
        break
      case 'expected':
        awaitingAnswerSince = now
        recentlyRaised.value.push({ atomId: decision.topicAtomId, at: now })
        // She asks about one missing subject a day.
        subjectHabitSnapshots.value = { ...subjectHabitSnapshots.value, [activeCharacterId.value]: noteAsked(subjectHabitsOf(), decision.topicAtomId, localDayOf(now)) }
        unanswered = { at: now, atomId: decision.topicAtomId, followedUp: false }
        break
      case 'reminder':
        // She gives a reminder once. It asks for nothing, so nothing waits on it.
        setReminders(activeCharacterId.value, remindersOf().filter(reminder => reminder.id !== decision.reminderId))
        unanswered = undefined
        break
      case 'milestone':
        awaitingAnswerSince = now
        // She mentions a milestone once.
        acquaintanceSnapshots.value = { ...acquaintanceSnapshots.value, [activeCharacterId.value]: markMilestone(acquaintanceOf(), decision.milestoneId) }
        unanswered = { at: now, followedUp: false }
        break
      case 'mood-shift':
        awaitingAnswerSince = now
        // She remarks on it once a day, and she does not press: no follow-up.
        userMoodSnapshots.value = { ...userMoodSnapshots.value, [activeCharacterId.value]: noteMoodRemarked(userMoodOf(), localDayOf(now)) }
        unanswered = undefined
        break
    }

    for (const handler of handlers)
      handler(decision)

    return decision
  }

  /**
   * Drops what has faded past holding, so a long session does not accumulate
   * every passing remark forever.
   */
  function forget(now: number = Date.now()): void {
    const held = episodes.value.filter(episode => shouldRetain(episode, now))
    if (held.length !== episodes.value.length) {
      episodes.value = held
      keepMemory(now)
    }
    mind.prune(new Set(episodes.value.flatMap(episode => episode.atomId === undefined ? [] : [episode.atomId])))

    const plans = plansOf()
    const kept = plans.filter(plan => shouldRetainAnticipation(plan, now))
    if (kept.length !== plans.length)
      setPlans(activeCharacterId.value, kept)

    const reminders = remindersOf()
    const due = reminders.filter(reminder => shouldRetainReminder(reminder, now))
    if (due.length !== reminders.length)
      setReminders(activeCharacterId.value, due)

    const intentions = intentionsOf()
    const wanted = intentions.filter(intention => shouldRetainIntention(intention, now))
    if (wanted.length !== intentions.length) {
      intentionsByCharacter.set(activeCharacterId.value, wanted)
      keepMemory(now)
    }
  }

  /**
   * Gives the store a reader for her current arousal, `0` to `1`. A card with
   * `moodTempo` reads it on each poll to set her tempo.
   */
  function useMoodSource(source: () => number | undefined): void {
    moodSource = source
  }

  /**
   * Gives the store a reader for the things she can suggest doing now, by
   * name. A card with `suggestActivities` reads it on each poll. An empty
   * list means nothing can be suggested now, for example during a game.
   */
  function useActivitySource(source: () => readonly string[]): void {
    activitySource = source
  }

  /**
   * Called when an unprompted remark of hers is settled: the user answered
   * it, or two minutes passed without an answer. Returns an unsubscribe.
   */
  function onOutcome(handler: (outcome: InitiativeOutcome) => void): () => void {
    outcomeHandlers.add(handler)

    return () => outcomeHandlers.delete(handler)
  }

  // The page going out of view and coming back is one way the user returns.
  // The other is the app starting, which `configure` reads from `lastSeen`.
  const visibility = useDocumentVisibility()
  let hiddenAt: number | undefined
  watch(visibility, (state) => {
    if (state === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    if (hiddenAt !== undefined) {
      noteReturn(Date.now() - hiddenAt)
      hiddenAt = undefined
    }
  })

  /** Topics associated with `topic` on her mind, strongest first. */
  function associationsOf(topic: string) {
    return mind.associations(topic)
  }

  /**
   * Called when the character decides to speak unprompted. The handler owns
   * saying it — this store never speaks, so a host can route the subject
   * through whatever composes the character's voice.
   */
  function onInitiative(
    handler: (decision: Extract<InitiativeDecision, { act: true }>) => void,
  ): () => void {
    handlers.add(handler)

    return () => handlers.delete(handler)
  }

  /**
   * Starts checking for a lull. The interval is only how often the question is
   * asked; the refractory gap in the decision is what limits how often the
   * character actually speaks.
   *
   * Does nothing while the card leaves initiative off, so a host may call this
   * unconditionally on startup and let the character decide whether it applies.
   */
  function start(intervalMs: number = 5000): void {
    if (running.value || !isEnabled())
      return

    running.value = true
    timer = setInterval(() => {
      mind.step()
      poll()
      forget()
    }, intervalMs)
  }

  function stop(): void {
    if (timer !== undefined)
      clearInterval(timer)

    timer = undefined
    running.value = false
  }

  /**
   * Watches a conversation: every message resets the silence, and messages
   * whose subject can be named are remembered.
   */
  function bindToChat(bindings: InitiativeChatBindings, options: BindToChatOptions = {}): () => void {
    const observe = (message: string) => {
      // The conversation is live whatever the subject turns out to be, and
      // whether naming it takes a round trip or never resolves at all.
      const at = Date.now()
      noteInteraction(at)

      const derived = options.deriveTopic?.(message)

      if (derived === undefined)
        return

      if (typeof derived === 'string') {
        recordEpisode({ topic: derived, salience: options.salience }, at)
        return
      }

      // A subject that cannot be named is not an error worth surfacing to the
      // conversation; the character simply has one less thing to bring up.
      void derived
        .then((topic) => {
          if (topic !== undefined)
            recordEpisode({ topic, salience: options.salience }, at)
        })
        .catch(() => {})
    }

    const unsubscribes = [
      bindings.onUserMessage((message) => {
        noteUserTurn()
        observe(message)
      }),
      bindings.onAssistantDone(observe),
    ]

    return () => {
      for (const unsubscribe of unsubscribes)
        unsubscribe()
    }
  }

  return {
    episodes,
    lastReflectionAt,
    recentlyRaised,
    lastInteractionAt,
    lastInitiativeAt,
    running,
    activeCharacterId,
    learnedTemperament,

    configure,
    useCharacter,
    noteUserTurn,
    learnedTemperamentOf,
    episodesOf,
    lastReflectionAtOf,
    isEnabled,
    noteInteraction,
    recordEpisode,
    recordReflection,
    remember,
    poll,
    forget,
    associationsOf,
    useMoodSource,
    useActivitySource,
    onOutcome,
    noteReturn,
    arrivalOfReturn,
    routineOf,
    noteFeeling,
    opinionsOf,
    recallFor,
    notePlan,
    plansOf,
    planOfGoodNight,
    noteSubject,
    surpriseOf,
    subjectHabitsOf,
    recordIntentions,
    intentionsOf,
    noteTurnEffort,
    stanceOf,
    noteReminder,
    remindersOf,
    availabilityOf,
    acquaintanceOf,
    noteUserMood,
    userMoodOf,
    dropKeptMemory,
    onInitiative,
    start,
    stop,
    bindToChat,
  }
})
