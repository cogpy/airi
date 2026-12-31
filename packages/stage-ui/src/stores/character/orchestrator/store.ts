import type { InitiativeDecision } from '@proj-airi/cognitive-airicog/initiative'
import type { ArrivalTiming } from '@proj-airi/cognitive-airicog/memory'
import type { SparkNotifyResponseControl } from '@proj-airi/core-agent/agents/spark-notify'
import type { WebSocketBaseEvent, WebSocketEventOf, WebSocketEvents } from '@proj-airi/server-sdk'
import type { SyncedPiniaRuntime } from 'pinia-plugin-synced'

import type { AiriInitiativeSettings } from '../../modules/initiative'

import { createSparkNotifyAgent, createSparkNotifyReactionPlugin } from '@proj-airi/core-agent/agents/spark-notify'
import { format, formatDistance } from 'date-fns'
import { defineStore, storeToRefs } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'

import { useCharacterNotebookStore, useCharacterStore } from '../'
import { useAiriRuntimePrompt } from '../../../composables/use-airi-runtime-prompt'
import { useLLM } from '../../ai/chat-llm/llm'
import { useChatStore } from '../../chat'
import { useChatSessionStore } from '../../chat/session-store'
import { useModsServerChannelStore } from '../../mods/api/channel-server'
import { useAiriCardStore } from '../../modules/airi-card'
import { useConsciousnessStore } from '../../modules/consciousness'
import { useInitiativeStore } from '../../modules/initiative'

export { sparkNotifyCommandSchema } from '@proj-airi/core-agent/agents/spark-notify'

/**
 * Longest remark quoted back to the model. A pasted page is still one remark,
 * and the model only needs enough of it to recognise what was being discussed.
 */
const MAX_QUOTED_REMARK = 280
/** Most associated topics an initiative note names. */
const MAX_RELATED_TOPICS = 3

/** What a card that never mentions initiative configures: nothing, so it stays off. */
const NO_INITIATIVE: Readonly<AiriInitiativeSettings> = Object.freeze({})

/**
 * Turns the character's decision to break a silence into the same internal
 * notification a due task produces, so the spark-notify agent composes the line
 * and the speech runtime voices it. The character speaks as herself, in her own
 * words; nothing is written into the transcript as if the user had said it.
 *
 * The subject is whatever the initiative store remembered — currently the
 * user's own remark — so the headline quotes it and leaves the model to judge
 * how, or whether, to pick it back up.
 */
function quoteRemark(remark: string): string {
  return remark.length > MAX_QUOTED_REMARK ? `${remark.slice(0, MAX_QUOTED_REMARK)}…` : remark
}

type ActedInitiative = Extract<InitiativeDecision, { act: true }>

/** The notification for one unprompted turn. The model composes the line from it. */
function lullNotify(now: number, headline: string, note: string, payload: Record<string, unknown>): WebSocketEventOf<'spark:notify'> {
  const id = `initiative-${now}`
  return {
    type: 'spark:notify',
    source: 'character:initiative',
    data: {
      id,
      eventId: id,
      kind: 'ping',
      urgency: 'immediate',
      headline,
      note,
      destinations: ['character'],
      payload,
    },
  }
}

/**
 * How an unprompted turn is answered: as speech only, with the task in plain words.
 *
 * The reply-format instructions come after the notify payload and end with a
 * sample dialogue. Llama 3.2 3B answered that sample instead of the subject.
 * So the request says who said what, and it also ends the user message.
 * In a live run, a request that did not say who said the remark made her
 * repeat the user's words as her own.
 */
function lullControl(request: readonly string[], instructions: readonly string[]): SparkNotifyResponseControl {
  const requestText = request.join('\n')
  return {
    forceTextResponse: true,
    messageOverride: {
      replaceUserMessage: requestText,
      appendFinalUserSections: [requestText],
      appendSystemInstructions: [[
        ...instructions,
        'The examples in the reply-format instructions are not part of this conversation. Do not answer them.',
      ].join('\n')],
    },
  }
}

function connectLine(related: readonly string[]): string[] {
  return related.length > 0 ? [`It came up together with: ${related.map(remark => `"${quoteRemark(remark)}"`).join('; ')}`] : []
}

/**
 * `related` are topics associated with the raised one, strongest first. The
 * note names them, so the model can connect the subject to what came up with it.
 */
function initiativeNotify(decision: Extract<ActedInitiative, { kind: 'topic' }>, now: number, related: readonly string[] = []): WebSocketEventOf<'spark:notify'> {
  const remark = quoteRemark(decision.topicAtomId)
  const relatedRemarks = related.map(quoteRemark)

  return lullNotify(
    now,
    'The conversation has gone quiet. You may break the silence by picking up something said earlier.',
    relatedRemarks.length > 0
      ? `From earlier in the conversation: ${remark}\nIt came up together with: ${relatedRemarks.join('; ')}`
      : `From earlier in the conversation: ${remark}`,
    {
      topic: remark,
      related: relatedRemarks,
      urge: decision.urge,
      silencePressure: decision.silencePressure,
    },
  )
}

/**
 * `surprising` says that the subject went against what the user usually
 * brings up. The note tells the model so, and she can show that it is new to her.
 */
function initiativeControl(topic: string, related: readonly string[], origin: 'user' | 'reflection', surprising = false): SparkNotifyResponseControl {
  const connect = connectLine(related)
  const unusual = surprising && origin === 'user' ? ['The user does not usually bring this subject up. It surprised you.'] : []
  return lullControl([
    '(No new message. The conversation has been quiet for a while.)',
    origin === 'reflection'
      ? `Speak first, to the user. Share this thought of yours from earlier: "${quoteRemark(topic)}"`
      : `Speak first, to the user. Ask about what the user said earlier: "${quoteRemark(topic)}"`,
    ...unusual,
    ...connect,
  ], [
    'The conversation has gone quiet, and you decided to speak first.',
    origin === 'reflection'
      ? `Share this thought of yours, in one or two short sentences: "${quoteRemark(topic)}"`
      : `Ask about what the user said earlier, in one or two short sentences. These are the user's words, not yours: "${quoteRemark(topic)}"`,
    ...unusual,
    ...connect,
  ])
}

/**
 * The notification and the request for a musing: a long lull with nothing in
 * focus, so she brings up a subject of her own. The model chooses the subject.
 */
function musingTurn(decision: Extract<ActedInitiative, { kind: 'musing' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  return {
    notify: lullNotify(
      now,
      'The conversation has been quiet for a long while, and nothing from it is on your mind. You are restless.',
      'Bring up something of your own choice.',
      { urge: decision.urge, boredom: decision.boredom, tempo: decision.tempo },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a long while.)',
      'Speak first, to the user. Bring up a new subject of your own choice: a thought, a question, or something you noticed.',
    ], [
      'The conversation has been quiet for a long while, and you are restless.',
      'Bring up a new subject of your own choice, in your own voice, in one or two short sentences.',
      'Do not say that you are bored or that it is quiet. Just start the subject.',
    ]),
  }
}

/**
 * The notification and the request for a follow-up: she spoke up and nobody
 * answered. She follows up once, in her own way.
 */
function followUpTurn(decision: Extract<ActedInitiative, { kind: 'follow-up' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const subject = decision.topicAtomId === undefined ? [] : [`You had brought up: "${quoteRemark(decision.topicAtomId)}"`]
  return {
    notify: lullNotify(
      now,
      'You spoke up a while ago, and nobody answered.',
      subject.length > 0 ? subject[0] : 'Your last remark got no answer.',
      { urge: decision.urge, waitedMs: decision.waitedMs, tempo: decision.tempo },
    ),
    control: lullControl([
      '(No new message. Nobody answered what you said last.)',
      'Follow up once, to the user, in your own way.',
      ...subject,
    ], [
      'You spoke up a while ago, and nobody answered.',
      'Follow up once, in one short sentence and in your own way. You can tease, ask again in other words, or let it go with good grace.',
      ...subject,
      'Do not repeat your earlier words.',
    ]),
  }
}

/**
 * The notification and the request for a reunion: the user came back after
 * being away, and she greets them first. `held` is the subject she holds most
 * firmly, with whose words it is, for her to pick up or leave.
 */
function reunionTurn(decision: Extract<ActedInitiative, { kind: 'reunion' }>, now: number, held?: { topic: string, origin: 'user' | 'reflection' }, arrival?: ArrivalTiming): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  // For example "about 3 hours" or "2 days".
  const away = formatDistance(0, decision.awayMs)
  const timing = arrival === undefined || arrival.kind === 'usual'
    ? []
    : [`They came ${arrival.kind === 'early' ? 'earlier' : 'later'} than usual. They usually come around ${clockOf(arrival.usualHour)}.`]
  const pickUp = held === undefined
    ? []
    : [held.origin === 'reflection'
        ? `You can pick up this thought of yours from before, or leave it: "${quoteRemark(held.topic)}"`
        : `You can pick up what the user said before they left, or leave it. These are the user's words, not yours: "${quoteRemark(held.topic)}"`]
  return {
    notify: lullNotify(
      now,
      'The user has just come back after being away.',
      `They were away for ${away}.`,
      { urge: decision.urge, awayMs: decision.awayMs, ...(held !== undefined ? { topic: quoteRemark(held.topic) } : {}) },
    ),
    control: lullControl([
      `(No new message. The user has just come back after ${away} away.)`,
      ...timing,
      'Speak first, to the user. Greet them in your own way.',
      ...pickUp,
    ], [
      `The user has just come back after ${away} away, and you decided to speak first.`,
      ...timing,
      'Greet them in one or two short sentences, in your own voice. Let how long they were away show in how you greet them.',
      ...pickUp,
    ]),
  }
}

/**
 * A local hour of the day, `0` to `24`, as a clock time.
 *
 * @example
 * clockOf(19.5)
 * // => '19:30'
 */
function clockOf(hour: number): string {
  const minutes = Math.round(hour * 60) % (24 * 60)
  return format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60), 'HH:mm')
}

/**
 * The notification and the request for a late-night remark: it is about the
 * hour the user usually leaves, or later. She remarks on it in her own way.
 */
function lateNightTurn(decision: Extract<ActedInitiative, { kind: 'late-night' }>, now: number, upcoming?: { what: string, dueInMs: number }): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  // `formatDistance` words the span itself, for example "about 1 hour" or "30 minutes".
  const hour = decision.pastUsualMs >= 15 * 60_000
    ? `It is ${formatDistance(0, decision.pastUsualMs)} past the time the user usually leaves for the night.`
    : 'It is about the time the user usually leaves for the night.'
  // A good night is a send-off anyway, so what the user has next belongs in it.
  const ahead = upcoming === undefined
    ? []
    : [`Earlier, the user told you this is coming up for them, in ${formatDistance(0, upcoming.dueInMs)}: "${quoteRemark(upcoming.what)}". You can mention it.`]
  return {
    notify: lullNotify(
      now,
      'It is getting late for the user.',
      hour,
      { pastUsualMs: decision.pastUsualMs, urge: decision.urge, confidence: decision.confidence, ...(upcoming !== undefined ? { plan: quoteRemark(upcoming.what) } : {}) },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a while.)',
      hour,
      ...ahead,
      'Speak first, to the user, about the late hour, in your own way.',
    ], [
      `The conversation has gone quiet, and you decided to speak first. ${hour}`,
      ...ahead,
      'Remark on the hour in one short sentence, in your own voice. You can tease them for staying up, or wish them a good night. Do not order them to sleep.',
    ]),
  }
}

/**
 * The notification and the request for a send-off: something the user said
 * was coming up starts soon, and she mentions it before it does.
 */
function sendOffTurn(decision: Extract<ActedInitiative, { kind: 'send-off' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const what = quoteRemark(decision.what)
  // For example "about 1 hour" or "20 minutes".
  const left = formatDistance(0, decision.dueInMs)
  return {
    notify: lullNotify(
      now,
      'Something the user told you was coming up starts soon.',
      `In ${left}: ${what}`,
      { plan: what, dueInMs: decision.dueInMs, urge: decision.urge, silencePressure: decision.silencePressure },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a while.)',
      `Speak first, to the user. Earlier, the user told you this was coming up for them: "${what}". It starts in ${left}. Mention it before it starts.`,
    ], [
      'The conversation has gone quiet, and you decided to speak first.',
      `Earlier, the user told you this was coming up for them: "${what}". It starts in ${left}.`,
      'Mention it in one or two short sentences and in your own voice. You can wish them well, or remind them of the time. It has not happened yet, so do not ask how it went.',
    ]),
  }
}

/**
 * The notification and the request for an intention: she decided earlier
 * that she wants to do something, and she does it now. The intention is in
 * her own words.
 */
function intentionTurn(decision: Extract<ActedInitiative, { kind: 'intention' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const what = quoteRemark(decision.what)
  return {
    notify: lullNotify(
      now,
      'The conversation has gone quiet. There is something you decided you want to do.',
      `Your intention: ${what}`,
      { intention: what, urge: decision.urge, silencePressure: decision.silencePressure },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a while.)',
      `Speak first, to the user. Earlier, you decided this for yourself: "${what}". Do it now.`,
    ], [
      'The conversation has gone quiet, and you decided to speak first.',
      `Earlier, you decided this for yourself: "${what}"`,
      'Do it now, in one or two short sentences and in your own voice. Do not announce that you had planned it.',
    ]),
  }
}

/**
 * The notification and the request for an expected subject: the user brings
 * it up most days and has not today, and she asks about it.
 */
function expectedTurn(decision: Extract<ActedInitiative, { kind: 'expected' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const subject = quoteRemark(decision.topicAtomId)
  return {
    notify: lullNotify(
      now,
      'The conversation has gone quiet. A subject the user usually brings up has not come up today.',
      `The subject: ${subject}`,
      { topic: subject, expectation: decision.expectation, urge: decision.urge, silencePressure: decision.silencePressure },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a while.)',
      `Speak first, to the user. On most days the user brings up this subject: "${subject}". Today they have not. Ask about it.`,
    ], [
      'The conversation has gone quiet, and you decided to speak first.',
      `On most days the user brings up this subject: "${subject}". Today they have not, and you noticed.`,
      'Ask about it in one or two short sentences and in your own voice. You can say that you noticed.',
    ]),
  }
}

/**
 * The notification and the request for a check-in: something the user said
 * was coming up is over, and she asks how it went.
 */
function checkInTurn(decision: Extract<ActedInitiative, { kind: 'check-in' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const what = quoteRemark(decision.what)
  return {
    notify: lullNotify(
      now,
      'Something the user told you was coming up is over by now.',
      `It was: ${what}`,
      { plan: what, urge: decision.urge, silencePressure: decision.silencePressure },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a while.)',
      `Speak first, to the user. Earlier, the user told you this was coming up for them: "${what}". It is over by now. Ask how it went.`,
    ], [
      'The conversation has gone quiet, and you decided to speak first.',
      `Earlier, the user told you this was coming up for them: "${what}". It is over by now.`,
      'Ask how it went, in one or two short sentences and in your own voice.',
    ]),
  }
}

/**
 * The notification and the request for an activity: a long lull, and she
 * invites the user to do something together. She only invites. The user starts it.
 */
function activityTurn(decision: Extract<ActedInitiative, { kind: 'activity' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const activity = quoteRemark(decision.activity)
  return {
    notify: lullNotify(
      now,
      'The conversation has been quiet for a long while. You can suggest something to do together.',
      `Available now: ${activity}`,
      { activity, urge: decision.urge, boredom: decision.boredom },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a long while.)',
      `Speak first, to the user. Invite them to play "${activity}" with you.`,
    ], [
      'The conversation has been quiet for a long while, and you want something to do.',
      `Invite the user to play "${activity}" with you, in one or two short sentences and in your own voice.`,
      'Only invite. The user starts the game.',
    ]),
  }
}

/** A reminder that comes within this time of its hour counts as on time. */
const REMINDER_ON_TIME_MS = 2 * 60_000

/**
 * The notification and the request for a reminder: the user asked to be
 * reminded of something at a time, and that time has come. A reminder that
 * was not given on time says how late it is.
 */
function reminderTurn(decision: Extract<ActedInitiative, { kind: 'reminder' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const what = quoteRemark(decision.what)
  const late = decision.lateMs > REMINDER_ON_TIME_MS
  const when = late
    ? `The user asked you to remind them of this. Its time was ${formatDistance(0, decision.lateMs)} ago: "${what}"`
    : `The user asked you to remind them of this at this time: "${what}"`
  return {
    notify: lullNotify(
      now,
      late ? 'A reminder that the user asked for is overdue.' : 'The time of a reminder that the user asked for has come.',
      `The reminder: ${what}`,
      { reminder: what, lateMs: decision.lateMs, urge: decision.urge },
    ),
    control: lullControl([
      '(No new message. A reminder is due.)',
      when,
      'Speak first, to the user. Remind them now.',
    ], [
      'You keep reminders for the user, and one is due.',
      when,
      late
        ? 'Remind them in one or two short sentences, in your own voice. Say that it is late.'
        : 'Remind them in one or two short sentences, in your own voice.',
    ]),
  }
}

/**
 * What a milestone of the acquaintance is, as a sentence for the model.
 *
 * @example
 * describeMilestone('since', 365)
 * // => 'It is one year since the user first talked with you.'
 */
function describeMilestone(kind: 'streak' | 'days' | 'since', count: number): string {
  if (kind === 'streak')
    return `Today is day ${count} in a row on which the user has talked with you.`
  if (kind === 'days')
    return `The user has now talked with you on ${count} days in all.`
  if (count % 365 !== 0)
    return `It is ${count} days since the user first talked with you.`
  const years = count / 365
  return years === 1
    ? 'It is one year since the user first talked with you.'
    : `It is ${years} years since the user first talked with you.`
}

/**
 * The notification and the request for a milestone: the acquaintance with
 * the user reached one today, and she marks it in her own way.
 */
function milestoneTurn(decision: Extract<ActedInitiative, { kind: 'milestone' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const milestone = describeMilestone(decision.milestone, decision.count)
  return {
    notify: lullNotify(
      now,
      'The conversation has gone quiet. Today is a milestone for you and the user.',
      milestone,
      { milestone: decision.milestone, count: decision.count, urge: decision.urge },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a while.)',
      milestone,
      'Speak first, to the user. Mention it in your own way.',
    ], [
      `The conversation has gone quiet, and you decided to speak first. ${milestone}`,
      'Mention it in one or two short sentences, in your own voice. Keep it light.',
    ]),
  }
}

/**
 * The notification and the request for a remark on the user's mood: their
 * messages today feel lower or brighter than on most days. It is a reading
 * of their messages, so she asks and does not tell.
 */
function moodShiftTurn(decision: Extract<ActedInitiative, { kind: 'mood-shift' }>, now: number): { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl } {
  const lower = decision.direction === 'lower'
  const reading = lower
    ? 'Compared with most days, the user\'s messages today feel lower in mood. This is your reading of their messages, not something they said.'
    : 'Compared with most days, the user\'s messages today feel brighter in mood. This is your reading of their messages, not something they said.'
  return {
    notify: lullNotify(
      now,
      lower ? 'The user seems lower than usual today.' : 'The user seems brighter than usual today.',
      reading,
      { direction: decision.direction, strength: decision.strength, urge: decision.urge },
    ),
    control: lullControl([
      '(No new message. The conversation has been quiet for a while.)',
      reading,
      lower
        ? 'Speak first, to the user. You can ask how they are, in your own way.'
        : 'Speak first, to the user. You can ask what made the day good, in your own way.',
    ], [
      'The conversation has gone quiet, and you decided to speak first.',
      reading,
      lower
        ? 'Ask how they are in one short sentence, in your own voice. Do not tell them how they feel, and do not press.'
        : 'Ask about their day in one short sentence, in your own voice. Do not tell them how they feel.',
    ]),
  }
}

export const useCharacterOrchestratorStore = defineStore('character-orchestrator', () => {
  const { stream } = useLLM()
  const consciousnessStore = useConsciousnessStore()
  const { activeProvider, activeModel } = storeToRefs(consciousnessStore)
  const characterStore = useCharacterStore()
  const notebookStore = useCharacterNotebookStore()
  const { systemPrompt } = storeToRefs(characterStore)
  const modsServerChannelStore = useModsServerChannelStore()
  const cardStore = useAiriCardStore()
  // Spark notifications answer as the selected character, so they use its emotion sample.
  const runtimePrompt = useAiriRuntimePrompt({ emotionExample: () => cardStore.activeCard?.extensions?.airi?.modules?.prompt?.emotionExample })
  const chatStore = useChatStore()
  const chatSession = useChatSessionStore()
  const initiativeStore = useInitiativeStore()

  const processing = ref(false)
  const pendingNotifies = ref<Array<WebSocketEventOf<'spark:notify'>>>([])

  const scheduledNotifies = ref<Array<{
    event: WebSocketEventOf<'spark:notify'>
    control?: SparkNotifyResponseControl
    enqueuedAt: number
    nextRunAt: number
    attempts: number
    maxAttempts: number
    reason?: string
  }>>([])

  const attentionConfig = ref({
    tickIntervalMs: 2_000,
    taskNotifyWindowMs: 60_000,
    requeueDelayMs: 30_000,
    maxAttempts: 3,
  })

  let tickTimer: ReturnType<typeof setInterval> | undefined
  let initialized = false
  let leadership: SyncedPiniaRuntime | undefined
  let stopLeadershipListener: (() => void) | undefined
  const eventUnsubscribes: Array<() => void> = []
  const sparkNotifyAgent = createSparkNotifyAgent({
    runner: {
      run: request => stream(
        request.selectedChat.model,
        request.selectedChat.provider,
        request.conversation,
        {
          tools: request.tools,
          providerId: request.selectedChat.providerId,
          supportsTools: request.policy.supportsTools,
          waitForTools: request.policy.waitForTools,
          toolChoice: request.policy.toolChoice,
          onStreamEvent: request.onStreamEvent,
        },
      ),
    },
    plugins: [
      createSparkNotifyReactionPlugin({
        onDelta: (eventId, text) => characterStore.onSparkNotifyReactionStreamEvent(eventId, text),
        onEnd: (eventId, text) => characterStore.onSparkNotifyReactionStreamEnd(eventId, text),
      }),
    ],
  })

  function computeNextRunAt(event: WebSocketEventOf<'spark:notify'>, attempts: number) {
    const now = Date.now()
    const baseDelay = (() => {
      switch (event.data.urgency) {
        case 'immediate':
          return 0
        case 'soon':
          return 10_000
        case 'later':
          return 60_000
        default:
          return 30_000
      }
    })()

    return now + baseDelay + (attempts * attentionConfig.value.requeueDelayMs)
  }

  function removePending(eventId: string) {
    pendingNotifies.value = pendingNotifies.value.filter(item => item.data.id !== eventId)
  }

  function enqueueSparkNotify(
    event: WebSocketEventOf<'spark:notify'>,
    options?: {
      reason?: string
      nextRunAt?: number
      maxAttempts?: number
      control?: SparkNotifyResponseControl
    },
  ) {
    if (!pendingNotifies.value.some(item => item.data.id === event.data.id)) {
      pendingNotifies.value.push(event)
    }

    scheduledNotifies.value.push({
      event,
      control: options?.control,
      enqueuedAt: Date.now(),
      nextRunAt: options?.nextRunAt ?? computeNextRunAt(event, 0),
      attempts: 0,
      maxAttempts: options?.maxAttempts ?? attentionConfig.value.maxAttempts,
      reason: options?.reason,
    })
  }

  async function processSparkNotify(event: WebSocketEventOf<'spark:notify'>, control?: SparkNotifyResponseControl) {
    const providerId = activeProvider.value
    const model = activeModel.value
    if (!providerId || !model) {
      console.warn('Spark notify ignored: missing active provider or model')
      return undefined
    }

    const provider = await consciousnessStore.getChatProviderInstance(providerId, model)
    processing.value = true

    try {
      const result = await sparkNotifyAgent.handle({
        event,
        selectedChat: {
          providerId,
          model,
          provider,
        },
        systemPrompt: systemPrompt.value,
        runtimePrompt: runtimePrompt.value,
        control,
      })
      if (!result.commands.length)
        return result

      for (const command of result.commands) {
        modsServerChannelStore.send({
          type: 'spark:command',
          data: command,
        })
      }

      return result
    }
    finally {
      processing.value = false
    }
  }

  async function handleIncomingSparkNotify(event: WebSocketEventOf<'spark:notify'>, control?: SparkNotifyResponseControl) {
    if (event.data.urgency === 'immediate' && !processing.value) {
      return await processSparkNotify(event, control)
    }

    enqueueSparkNotify(event, { reason: 'spark:notify', control })
    return undefined
  }

  async function handleSparkNotifyWithReaction(
    event: WebSocketEventOf<'spark:notify'>,
    options?: SparkNotifyResponseControl,
  ) {
    await handleIncomingSparkNotify(event, options)

    const reaction = [...characterStore.reactions]
      .reverse()
      .find(item => item.sourceEventId === event.data.id)
      ?.message
      ?.trim()

    return reaction || ''
  }

  function enqueueDueTasks(now: number) {
    const dueTasks = notebookStore.getDueTasks(now, attentionConfig.value.taskNotifyWindowMs)
    if (!dueTasks.length)
      return

    for (const task of dueTasks) {
      const event: WebSocketEventOf<'spark:notify'> = {
        type: 'spark:notify',
        source: 'character:task-scheduler',
        data: {
          id: `task-${task.id}`,
          eventId: task.id,
          kind: 'reminder',
          urgency: task.priority === 'critical' ? 'immediate' : 'soon',
          headline: `Task reminder: ${task.title}`,
          note: task.details,
          destinations: ['character'],
          payload: {
            taskId: task.id,
            dueAt: task.dueAt,
            priority: task.priority,
          },
        },
      }

      enqueueSparkNotify(event, { reason: 'task:due' })
      notebookStore.markTaskNotified(task.id, now + attentionConfig.value.requeueDelayMs)
    }
  }

  async function tick() {
    if (!leadership?.isLeader() || processing.value)
      return

    const now = Date.now()
    enqueueDueTasks(now)

    const nextIndex = scheduledNotifies.value.findIndex(item => item.nextRunAt <= now)
    if (nextIndex < 0)
      return

    const [next] = scheduledNotifies.value.splice(nextIndex, 1)
    removePending(next.event.data.id)

    try {
      await processSparkNotify(next.event, next.control)
    }
    catch (error) {
      if (next.attempts + 1 < next.maxAttempts) {
        scheduledNotifies.value = [...scheduledNotifies.value, {
          ...next,
          attempts: next.attempts + 1,
          nextRunAt: computeNextRunAt(next.event, next.attempts + 1),
        }]
        pendingNotifies.value = [...pendingNotifies.value, next.event]
      }
      else {
        console.warn('Dropped spark:notify after max attempts:', error)
      }
    }
  }

  function startTicker() {
    if (tickTimer)
      return

    tickTimer = setInterval(() => {
      void tick()
    }, attentionConfig.value.tickIntervalMs)
  }

  function stopTicker() {
    if (!tickTimer)
      return

    clearInterval(tickTimer)
    tickTimer = undefined
  }

  async function handleSparkEmit(_: WebSocketBaseEvent<'spark:emit', WebSocketEvents['spark:emit']>) {
    // Currently no-op
    return undefined
  }

  // Only the leader renderer handles notifications, so several windows never do the same work twice.
  function startConsumers() {
    if (eventUnsubscribes.length)
      return

    eventUnsubscribes.push(
      modsServerChannelStore.onEvent('spark:notify', async (event) => {
        if (!leadership?.isLeader())
          return
        try {
          await handleIncomingSparkNotify(event)
        }
        catch (error) {
          console.warn('Failed to handle spark:notify event:', error)
        }
      }),
    )

    eventUnsubscribes.push(
      modsServerChannelStore.onEvent('spark:emit', async (event) => {
        if (!leadership?.isLeader())
          return
        try {
          await handleSparkEmit(event)
        }
        catch (error) {
          console.warn('Failed to handle spark:emit event:', error)
        }
      }),
    )

    // A lull is only worth breaking once; by the next tick the conversation may
    // have resumed, so a failed attempt is dropped rather than retried.
    eventUnsubscribes.push(
      initiativeStore.onInitiative((decision) => {
        const now = Date.now()
        // Her reflections are her own thoughts. Everything else she remembers is the user's words.
        const originOf = (topic: string) => initiativeStore.episodes.some(episode => episode.atomId === topic && episode.kind === 'reflection') ? 'reflection' as const : 'user' as const
        const enqueue = (turn: { notify: WebSocketEventOf<'spark:notify'>, control: SparkNotifyResponseControl }) =>
          enqueueSparkNotify(turn.notify, { reason: 'initiative', maxAttempts: 1, control: turn.control })

        switch (decision.kind) {
          case 'topic': {
            const related = initiativeStore.associationsOf(decision.topicAtomId).slice(0, MAX_RELATED_TOPICS).map(association => association.topic)
            enqueue({
              notify: initiativeNotify(decision, now, related),
              control: initiativeControl(decision.topicAtomId, related, originOf(decision.topicAtomId), initiativeStore.surpriseOf(decision.topicAtomId) > 0),
            })
            break
          }
          case 'musing':
            enqueue(musingTurn(decision, now))
            break
          case 'follow-up':
            enqueue(followUpTurn(decision, now))
            break
          case 'reunion':
            enqueue(reunionTurn(decision, now, decision.topicAtomId === undefined ? undefined : { topic: decision.topicAtomId, origin: originOf(decision.topicAtomId) }, initiativeStore.arrivalOfReturn()))
            break
          case 'late-night':
            enqueue(lateNightTurn(decision, now, initiativeStore.planOfGoodNight()))
            break
          case 'send-off':
            enqueue(sendOffTurn(decision, now))
            break
          case 'intention':
            enqueue(intentionTurn(decision, now))
            break
          case 'expected':
            enqueue(expectedTurn(decision, now))
            break
          case 'reminder':
            enqueue(reminderTurn(decision, now))
            break
          case 'milestone':
            enqueue(milestoneTurn(decision, now))
            break
          case 'mood-shift':
            enqueue(moodShiftTurn(decision, now))
            break
          case 'check-in':
            enqueue(checkInTurn(decision, now))
            break
          case 'activity':
            enqueue(activityTurn(decision, now))
            break
        }
      }),
    )

    // The active session's character decides whether she speaks unprompted,
    // not the selected card. A session switch or a character edit restarts the
    // lull timer with the new settings. Without initiative, start() does nothing.
    // Each character keeps its own memory, mind, and temperament.
    eventUnsubscribes.push(
      watch(
        () => {
          const cardId = chatStore.personaOf(chatSession.activeSessionId)
          return [cardId, cardStore.getCard(cardId)?.extensions?.airi?.modules?.initiative] as const
        },
        ([cardId, settings]) => {
          initiativeStore.stop()
          if (cardId)
            initiativeStore.useCharacter(cardId)
          initiativeStore.configure(settings ?? NO_INITIATIVE)
          initiativeStore.start()
        },
        { immediate: true },
      ),
    )

    startTicker()
  }

  function stopConsumers() {
    stopTicker()
    initiativeStore.stop()

    for (const unsubscribe of eventUnsubscribes) {
      unsubscribe()
    }

    eventUnsubscribes.length = 0
  }

  /** Starts background consumers only while this renderer owns synchronized leadership. */
  function initialize(syncedPinia: SyncedPiniaRuntime) {
    if (initialized)
      return
    initialized = true
    leadership = syncedPinia
    stopLeadershipListener = syncedPinia.onLeadershipChange((isLeader) => {
      if (isLeader)
        startConsumers()
      else
        stopConsumers()
    })
  }

  function dispose() {
    stopLeadershipListener?.()
    stopLeadershipListener = undefined
    stopConsumers()
    leadership = undefined
    initialized = false
  }

  onScopeDispose(dispose)

  return {
    processing,
    pendingNotifies,
    scheduledNotifies,
    attentionConfig,

    initialize,
    startTicker,
    stopTicker,
    dispose,

    handleSparkNotify: handleIncomingSparkNotify,
    handleSparkNotifyWithReaction,
    handleSparkEmit,
  }
})
