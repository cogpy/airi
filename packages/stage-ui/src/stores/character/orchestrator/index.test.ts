import type { Conversation } from '@proj-airi/core-agent'
import type { WebSocketEventOf } from '@proj-airi/server-sdk'
/* eslint-disable style/indent-binary-ops */
/* eslint-disable style/operator-linebreak */
import type { Pinia, Store, StoreDefinition } from 'pinia'
import type { SyncedPiniaRuntime } from 'pinia-plugin-synced'
import type { Mock } from 'vitest'
import type { UnwrapRef } from 'vue'
import type z from 'zod'

import type { StreamEvent } from '../../ai/chat-llm/llm'
import type { AiriCard } from '../../modules'

import { renderConversationPreview } from '@proj-airi/core-agent'
import { tool } from '@xsai/tool'
import { nanoid } from 'nanoid'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { sparkNotifyCommandSchema, useCharacterOrchestratorStore } from '.'
import { useCharacterStore } from '..'
import { useLLM } from '../../ai/chat-llm/llm'
import { useChatSessionStore } from '../../chat/session-store'
import { useModsServerChannelStore } from '../../mods/api/channel-server'
import { useAiriCardStore, useConsciousnessStore } from '../../modules'
import { useInitiativeStore } from '../../modules/initiative'
import { useProviderStore } from '../../providers/provider'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    locale: ref('en'),
    t: (key: string) => key,
    te: () => true,
  }),
}))

function mockedStore<TStoreDef extends (pinia?: Pinia) => unknown>(
  useStore: TStoreDef,
  pinia?: Pinia,
): TStoreDef extends StoreDefinition<
  infer Id,
  infer State,
  infer Getters,
  infer Actions
>
  ? Store<
    Id,
    State,
    Record<string, never>,
    {
      [K in keyof Actions]: Actions[K] extends (...args: any[]) => any
        ? // 👇 depends on your testing framework
        Mock<Actions[K]>
        : Actions[K]
    }
  > & {
    [K in keyof Getters]: UnwrapRef<Getters[K]>
  }
  : ReturnType<TStoreDef> {
  return useStore(pinia) as any
}

function getObjectSchema(schema?: Record<string, any>) {
  if (!schema)
    return undefined

  if (schema.type === 'object')
    return schema

  const candidates = [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]
  return candidates.find((candidate: Record<string, any>) => candidate?.type === 'object')
}

function getArraySchema(schema?: Record<string, any>) {
  if (!schema)
    return undefined

  if (schema.type === 'array')
    return schema

  const candidates = [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]
  return candidates.find((candidate: Record<string, any>) => candidate?.type === 'array')
}

describe('sparkNotifyCommandSchema', () => {
  it('emits strict objects in the json schema', async () => {
    const sparkTool = await tool({
      name: 'builtIn_sparkCommand',
      description: 'test',
      parameters: sparkNotifyCommandSchema,
      execute: async () => undefined,
    })

    const schema = sparkTool.function.parameters as Record<string, any>
    const commandsSchema = getArraySchema(schema.properties?.commands)
    const commandItemSchema = getObjectSchema(commandsSchema?.items)
    const guidanceSchema = getObjectSchema(commandItemSchema?.properties?.guidance)
    const personaSchema = getArraySchema(guidanceSchema?.properties?.persona)
    const personaItemSchema = getObjectSchema(personaSchema?.items)
    const optionsSchema = getArraySchema(guidanceSchema?.properties?.options)
    const optionsItemSchema = getObjectSchema(optionsSchema?.items)

    expect(schema.additionalProperties).toBe(false)
    expect(commandItemSchema?.additionalProperties).toBe(false)
    expect(guidanceSchema?.additionalProperties).toBe(false)
    expect(personaItemSchema?.additionalProperties).toBe(false)
    expect(optionsItemSchema?.additionalProperties).toBe(false)
  })
})

describe('store character-orchestrator', () => {
  const sendSparkCommandMock = vi.fn()
  let pinia: ReturnType<typeof createPinia>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)

    sendSparkCommandMock.mockReset()
    mockedStore(useModsServerChannelStore, pinia).send = sendSparkCommandMock

    const mockGetChatProviderInstance = vi.fn()
    mockedStore(useProviderStore, pinia).getChatProviderInstance = mockGetChatProviderInstance
    mockedStore(useProviderStore, pinia).getChatProviderInstance.mockResolvedValue({ generation: (model: string) => ({ protocol: 'chat-completions', config: { model, apiKey: 'test', baseURL: 'https://example.com/v1/' } }) })

    const consciousnessStore = useConsciousnessStore(pinia)
    consciousnessStore.activeProvider = 'mock-provider'
    consciousnessStore.activeModel = 'mock-model'

    const airiCardStore = useAiriCardStore(pinia)
    // @ts-expect-error - testing purpose
    airiCardStore.systemPrompt = 'You are a brave adventurer in Minecraft.'
    // @ts-expect-error - testing purpose
    airiCardStore.activeCard = {
      name: 'Hero',
      version: '1.0',
      extensions: {
        airi: {
          avatarModels: [],
          agents: {},
          modules: {
            consciousness: {
              provider: 'mock-provider',
              model: 'mock-model',
            },
            vision: {
              provider: 'mock-vision-provider',
              model: 'mock-vision-model',
            },
            speech: {
              provider: 'mock-speech-provider',
              model: 'mock-speech-model',
              voice_id: 'alloy',
            },
          },
        },
      },
    } satisfies AiriCard
  })

  it('handles immediate spark:notify with reaction and commands', async () => {
    const mockStream = vi.fn()
    mockedStore(useLLM, pinia).stream = mockStream
    mockedStore(useLLM, pinia).stream.mockImplementation(async (_model: string, _provider: unknown, _messages: unknown, options: any) => {
      if (options?.tools?.length) {
        await options.tools[1].execute({ commands: [{
          destinations: ['minecraft'],
          intent: 'action',
          priority: 'critical',
          interrupt: 'false',
          ack: 'ok',
          guidance: null,
        }] } satisfies z.infer<typeof sparkNotifyCommandSchema>)
      }

      await options?.onStreamEvent?.({ type: 'text-delta', text: 'Ahhh, got hit by zombie!' } satisfies StreamEvent)
      await options?.onStreamEvent?.({ type: 'finish' } satisfies StreamEvent)
    })

    const mockOnSparkNotifyReactionStreamEvent = vi.fn()
    mockedStore(useCharacterStore, pinia).onSparkNotifyReactionStreamEvent = mockOnSparkNotifyReactionStreamEvent
    const mockOnSparkNotifyReactionStreamEnd = vi.fn()
    mockedStore(useCharacterStore, pinia).onSparkNotifyReactionStreamEnd = mockOnSparkNotifyReactionStreamEnd

    const store = useCharacterOrchestratorStore(pinia)
    const event: WebSocketEventOf<'spark:notify'> = {
      type: 'spark:notify',
      source: 'minecraft',
      data: {
        id: nanoid(),
        eventId: nanoid(),
        kind: 'alarm',
        urgency: 'immediate',
        headline: 'Hit by zombie',
        destinations: ['character'],
      },
    }

    const result = await store.handleSparkNotify(event)

    expect(result?.commands).toHaveLength(1)
    expect(result?.commands?.[0].destinations).toEqual([event.source])
    expect(result?.commands?.[0].parentEventId).toBe(event.data.id)
    expect(result?.commands?.[0].intent).toBe('action')
    expect(result?.commands?.[0].priority).toBe('critical')

    expect(mockStream).toHaveBeenCalledTimes(1)
    expect(mockStream.mock.calls).toHaveLength(1)
    expect(mockStream.mock.calls[0][0]).toEqual('mock-model')
    expect(mockStream.mock.calls[0][1]).not.toBeNull()
    expect((mockStream.mock.calls[0][2] as Conversation).turns).toHaveLength(2)
    expect(mockStream.mock.calls[0][3]).toHaveProperty('tools')

    expect(mockOnSparkNotifyReactionStreamEvent).toHaveBeenCalledWith(event.data.id, 'Ahhh, got hit by zombie!')
    expect(mockOnSparkNotifyReactionStreamEnd).toHaveBeenCalledTimes(1)
  })

  it('supports forcing text-only spark:notify responses', async () => {
    const mockStream = vi.fn()
    mockedStore(useLLM, pinia).stream = mockStream
    mockedStore(useLLM, pinia).stream.mockImplementation(async (_model: string, _provider: unknown, _messages: unknown, options: any) => {
      await options?.onStreamEvent?.({ type: 'text-delta', text: 'I choose d5 to pressure the center.' } satisfies StreamEvent)
      await options?.onStreamEvent?.({ type: 'finish' } satisfies StreamEvent)
    })

    const onDelta = vi.fn()
    const onEnd = vi.fn()
    mockedStore(useCharacterStore, pinia).onSparkNotifyReactionStreamEvent = onDelta
    mockedStore(useCharacterStore, pinia).onSparkNotifyReactionStreamEnd = onEnd

    const store = useCharacterOrchestratorStore(pinia)
    const event: WebSocketEventOf<'spark:notify'> = {
      type: 'spark:notify',
      source: 'plugin:airi-plugin-game-chess',
      data: {
        id: nanoid(),
        eventId: nanoid(),
        kind: 'ping',
        urgency: 'immediate',
        headline: 'AIRI played d5',
        destinations: ['character'],
      },
    }

    await store.handleSparkNotifyWithReaction(event, {
      forceTextResponse: true,
    })

    const streamOptions = mockStream.mock.lastCall?.[3]
    expect(streamOptions).toMatchObject({
      supportsTools: false,
      tools: [],
      waitForTools: false,
    })
    expect(streamOptions?.toolChoice).toBeUndefined()
    expect(onDelta).toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalled()
  })

  it('supports forcing spark-command responses', async () => {
    const mockStream = vi.fn()
    mockedStore(useLLM, pinia).stream = mockStream
    mockedStore(useLLM, pinia).stream.mockImplementation(async (_model: string, _provider: unknown, _messages: unknown, options: any) => {
      const sparkCommandTool = options?.tools?.find((tool: any) => tool.function?.name === 'builtIn_sparkCommand')
      await sparkCommandTool.execute({
        commands: [{
          destinations: ['minecraft'],
          intent: 'action',
          priority: 'high',
          interrupt: 'false',
          ack: 'go',
          guidance: null,
        }],
      } satisfies z.infer<typeof sparkNotifyCommandSchema>)
      await options?.onStreamEvent?.({ type: 'text-delta', text: 'This should be ignored.' } satisfies StreamEvent)
      await options?.onStreamEvent?.({ type: 'finish' } satisfies StreamEvent)
    })

    const onDelta = vi.fn()
    const onEnd = vi.fn()
    mockedStore(useCharacterStore, pinia).onSparkNotifyReactionStreamEvent = onDelta
    mockedStore(useCharacterStore, pinia).onSparkNotifyReactionStreamEnd = onEnd

    const store = useCharacterOrchestratorStore(pinia)
    const event: WebSocketEventOf<'spark:notify'> = {
      type: 'spark:notify',
      source: 'minecraft',
      data: {
        id: nanoid(),
        eventId: nanoid(),
        kind: 'alarm',
        urgency: 'immediate',
        headline: 'Take cover',
        destinations: ['character'],
      },
    }

    const result = await store.handleSparkNotify(event, {
      forceSparkCommandResponse: true,
    })

    const streamOptions = mockStream.mock.lastCall?.[3]
    expect(streamOptions).toMatchObject({
      supportsTools: true,
      toolChoice: {
        type: 'function',
        function: { name: 'builtIn_sparkCommand' },
      },
      waitForTools: true,
    })
    expect(result?.commands?.length).toBe(1)
    expect(sendSparkCommandMock).toHaveBeenCalledWith({
      type: 'spark:command',
      data: result?.commands[0],
    })
    expect(onDelta).not.toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalledWith(event.data.id, '')
  })

  // https://github.com/moeru-ai/airi/pull/2464#discussion_r3933609456
  it('preserves runtime rules when a Spark caller replaces the user payload', async () => {
    const mockStream = vi.fn()
    mockedStore(useLLM, pinia).stream = mockStream
    mockedStore(useLLM, pinia).stream.mockImplementation(async (_model: string, _provider: unknown, _messages: unknown, options: any) => {
      await options?.onStreamEvent?.({ type: 'text-delta', text: 'legacy-safe text' } satisfies StreamEvent)
      await options?.onStreamEvent?.({ type: 'finish' } satisfies StreamEvent)
    })

    const store = useCharacterOrchestratorStore(pinia)
    const event: WebSocketEventOf<'spark:notify'> = {
      type: 'spark:notify',
      source: 'plugin:airi-plugin-game-chess',
      data: {
        id: nanoid(),
        eventId: nanoid(),
        kind: 'ping',
        urgency: 'immediate',
        headline: 'Legacy rendering',
        destinations: ['character'],
      },
    }

    await store.handleSparkNotify(event, {
      forceTextResponse: true,
      messageOverride: {
        appendSystemInstructions: ['Plugin-specific hint'],
        appendUserSections: ['Rendered board snapshot'],
        replaceUserMessage: 'Replacement user payload',
      },
    })

    const context = mockStream.mock.lastCall?.[2] as Conversation | undefined
    const renderedMessages = context ? renderConversationPreview(context).map(message => message.content) : undefined
    expect(String(renderedMessages?.[0])).toContain('Plugin-specific hint')
    expect(String(renderedMessages?.[1])).toContain('Replacement user payload')
    expect(String(renderedMessages?.[1])).toContain('Rendered board snapshot')
    expect(String(renderedMessages?.[1])).toContain('base.prompt.emotion')
    expect(String(renderedMessages?.[1])).toContain('base.prompt.emoji')
  })

  describe('initiative', () => {
    function useCardInitiative(initiative: NonNullable<AiriCard['extensions']['airi']['modules']['initiative']> | undefined) {
      const airiCardStore = useAiriCardStore(pinia)
      // A new map, so the computed active card sees the change.
      airiCardStore.cards = new Map([['initiative-test', {
        name: 'Hero',
        version: '1.0',
        extensions: { airi: { agents: {}, avatarModels: [], modules: { consciousness: { provider: 'mock-provider', model: 'mock-model' }, vision: { provider: 'mock-vision-provider', model: 'mock-vision-model' }, speech: { provider: 'mock-speech-provider', model: 'mock-speech-model', voice_id: 'alloy' }, initiative } } },
      } satisfies AiriCard]])
      airiCardStore.activeCardId = 'initiative-test'
    }

    /**
     * A leadership runtime in which this window leads. The orchestrator runs
     * initiative only in the leader, so every test starts as one.
     */
    function leaderRuntime(): SyncedPiniaRuntime {
      return {
        addRole: vi.fn(() => vi.fn()),
        dispose: vi.fn(),
        getLeaderId: vi.fn(),
        getParticipants: vi.fn(() => []),
        getRoles: vi.fn(() => []),
        getParticipantCount: vi.fn(() => 1),
        isLeader: vi.fn(() => true),
        onCoordinationChange: vi.fn(() => vi.fn()),
        onLeadershipChange: vi.fn((listener: (isLeader: boolean) => void) => {
          listener(true)
          return vi.fn()
        }),
        participantId: 'orchestrator-test',
        plugin: vi.fn(),
      }
    }

    beforeEach(() => {
      mockedStore(useModsServerChannelStore, pinia).onEvent = vi.fn(() => () => {})
    })

    it('stays silent for a card that never turned initiative on', () => {
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())

      expect(useInitiativeStore(pinia).running).toBe(false)
      store.dispose()
    })

    // ROOT CAUSE:
    //
    // The initiative store could decide to speak, but no host configured it from
    // the card, started it, or listened to it, so the app never spoke unprompted.
    //
    // We fixed this by having the orchestrator apply the card and voice each
    // decision as a spark:notify.
    it('turns a lull into a notification that quotes what was said', () => {
      useCardInitiative({ enabled: true, threshold: 0.01 })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())

      const initiative = useInitiativeStore(pinia)
      expect(initiative.running).toBe(true)

      const saidAt = Date.now()
      initiative.remember({ topic: 'my cat learned to open doors' }, saidAt)
      const decision = initiative.poll(saidAt + 10 * 60_000)

      expect(decision.act).toBe(true)
      const notify = store.pendingNotifies.find(event => event.source === 'character:initiative')
      expect(notify?.data.note).toContain('my cat learned to open doors')
      expect(store.scheduledNotifies.find(item => item.event === notify)?.maxAttempts).toBe(1)
      store.dispose()
      expect(initiative.running).toBe(false)
    })

    it('names the topics that came up with the raised one', () => {
      useCardInitiative({ enabled: true, threshold: 0.01 })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const saidAt = Date.now()
      initiative.remember({ topic: 'my cat' }, saidAt)
      initiative.remember({ topic: 'the vet' }, saidAt + 1000)
      const decision = initiative.poll(saidAt + 10 * 60_000)

      expect(decision.act).toBe(true)
      const raised = decision.act ? decision.topicAtomId : ''
      const other = raised === 'my cat' ? 'the vet' : 'my cat'
      const notify = store.pendingNotifies.find(event => event.source === 'character:initiative')
      expect(notify?.data.note).toContain(`It came up together with: ${other}`)
      // The lull turn is speech only, and asks in plain words to pick up the subject.
      const control = store.scheduledNotifies.find(item => item.event === notify)?.control
      expect(control?.forceTextResponse).toBe(true)
      expect(control?.messageOverride?.replaceUserMessage).toContain(`Ask about what the user said earlier: "${raised}"`)
      expect(control?.messageOverride?.replaceUserMessage).toContain(`It came up together with: "${other}"`)
      // The request also ends the message, after the reply-format examples.
      expect(control?.messageOverride?.appendFinalUserSections).toEqual([control?.messageOverride?.replaceUserMessage])
      store.dispose()
    })

    it('raises her own reflection as her thought, not as the user\'s words', () => {
      useCardInitiative({ enabled: true, threshold: 0.01 })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.recordReflection([{ id: 'insight-1', atomId: 'They practice every evening', at, salience: 0.9, kind: 'reflection' }], at)
      const decision = initiative.poll(at + 10 * 60_000)

      expect(decision).toMatchObject({ act: true, topicAtomId: 'They practice every evening' })
      const notify = store.pendingNotifies.find(event => event.source === 'character:initiative')
      const control = store.scheduledNotifies.find(item => item.event === notify)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('Share this thought of yours from earlier: "They practice every evening"')
      store.dispose()
    })

    it('asks the model for a subject of her own after a long, empty lull', () => {
      useCardInitiative({ enabled: true, muse: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.noteInteraction(at)
      const decision = initiative.poll(at + 10 * 60_000)

      expect(decision).toMatchObject({ act: true, kind: 'musing' })
      const notify = store.pendingNotifies.find(event => event.source === 'character:initiative')
      const control = store.scheduledNotifies.find(item => item.event === notify)?.control
      expect(control?.forceTextResponse).toBe(true)
      expect(control?.messageOverride?.replaceUserMessage).toContain('Bring up a new subject of your own choice')
      expect(control?.messageOverride?.appendFinalUserSections).toEqual([control?.messageOverride?.replaceUserMessage])
      store.dispose()
    })

    it('asks the model to follow up once on what nobody answered', () => {
      useCardInitiative({ enabled: true, threshold: 0.01, followUp: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const saidAt = Date.now()
      initiative.remember({ topic: 'my cat learned to open doors' }, saidAt)
      const raisedAt = saidAt + 10 * 60_000
      initiative.poll(raisedAt)
      const decision = initiative.poll(raisedAt + 90_000)

      expect(decision).toMatchObject({ act: true, kind: 'follow-up' })
      // The test clock is frozen, so both turns share an id. The last scheduled turn is the follow-up.
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('Follow up once, to the user, in your own way.')
      expect(control?.messageOverride?.replaceUserMessage).toContain('You had brought up: "my cat learned to open doors"')
      store.dispose()
    })

    it('asks the model to greet the user who has just come back', () => {
      useCardInitiative({ enabled: true, greetOnReturn: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.recordEpisode({ topic: 'my cat learned to open doors', salience: 0.9 }, at)
      initiative.noteInteraction(at)
      initiative.noteReturn(3 * 3_600_000, at)
      const decision = initiative.poll(at + 5000)

      expect(decision).toMatchObject({ act: true, kind: 'reunion' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.forceTextResponse).toBe(true)
      expect(control?.messageOverride?.replaceUserMessage).toContain('The user has just come back after about 3 hours away.')
      expect(control?.messageOverride?.replaceUserMessage).toContain('Greet them in your own way.')
      // What she remembers is offered as the user's words, for her to pick up or leave.
      expect(control?.messageOverride?.replaceUserMessage).toContain('These are the user\'s words, not yours: "my cat learned to open doors"')
      store.dispose()
    })

    it('tells the model the user came back earlier than usual', () => {
      useCardInitiative({ enabled: true, greetOnReturn: true, learnRoutine: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = (day: number, hour: number) => new Date(2026, 0, day, hour).getTime()
      for (let day = 2; day <= 7; day++)
        initiative.noteReturn(at(day, 19) - at(day - 1, 23), at(day, 19))
      initiative.noteReturn(at(8, 14) - at(7, 23), at(8, 14))
      const decision = initiative.poll(at(8, 14) + 5000)

      expect(decision).toMatchObject({ act: true, kind: 'reunion' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('They came earlier than usual. They usually come around 19:')
      store.dispose()
    })

    it('asks the model to remark on the late hour', () => {
      useCardInitiative({ enabled: true, learnRoutine: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = (day: number, hour: number) => new Date(2026, 0, day, hour).getTime()
      for (let day = 2; day <= 7; day++)
        initiative.noteReturn(at(day, 19) - at(day - 1, 23), at(day, 19))
      initiative.noteInteraction(at(8, 0) - 5 * 60_000)
      const decision = initiative.poll(at(8, 0))

      expect(decision).toMatchObject({ act: true, kind: 'late-night' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('past the time the user usually leaves for the night.')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).toContain('Do not order them to sleep.')
      store.dispose()
    })

    it('asks the model how a plan of the user went', () => {
      useCardInitiative({ enabled: true, anticipate: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.notePlan({ what: 'job interview', hoursFromNow: 1 }, at)
      initiative.noteInteraction(at + 3 * 3_600_000)
      const decision = initiative.poll(at + 3 * 3_600_000 + 10 * 60_000)

      expect(decision).toMatchObject({ act: true, kind: 'check-in' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('the user told you this was coming up for them: "job interview"')
      expect(control?.messageOverride?.replaceUserMessage).toContain('Ask how it went.')
      store.dispose()
    })

    it('mentions what the user has next when she remarks on the late hour', () => {
      useCardInitiative({ enabled: true, learnRoutine: true, anticipate: true, lookForward: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = (day: number, hour: number) => new Date(2026, 0, day, hour).getTime()
      for (let day = 2; day <= 7; day++)
        initiative.noteReturn(at(day, 19) - at(day - 1, 23), at(day, 19))
      initiative.notePlan({ what: 'dentist', hoursFromNow: 12 }, at(7, 21))
      initiative.noteInteraction(at(8, 0) - 5 * 60_000)
      const decision = initiative.poll(at(8, 0))

      expect(decision).toMatchObject({ act: true, kind: 'late-night' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('It is about 1 hour past the time the user usually leaves for the night.')
      expect(control?.messageOverride?.replaceUserMessage).toContain('the user told you this is coming up for them, in about 9 hours: "dentist"')
      // The good night was her send-off, so she does not send them off again.
      expect(initiative.plansOf()[0]?.sentOffAt).toBe(at(8, 0))
      store.dispose()
    })

    it('asks the model to mention a plan of the user before it starts', () => {
      useCardInitiative({ enabled: true, anticipate: true, lookForward: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.notePlan({ what: 'job interview', hoursFromNow: 20 }, at)
      initiative.noteInteraction(at + 19 * 3_600_000)
      const decision = initiative.poll(at + 19 * 3_600_000 + 10 * 60_000)

      expect(decision).toMatchObject({ act: true, kind: 'send-off' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('the user told you this was coming up for them: "job interview". It starts in about 1 hour.')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).toContain('It has not happened yet, so do not ask how it went.')
      store.dispose()
    })

    it('asks the model to act on an intention of her own', () => {
      useCardInitiative({ enabled: true, intend: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.recordIntentions(['I want to ask about their sister.'], at)
      initiative.noteInteraction(at + 20 * 60_000)
      const decision = initiative.poll(at + 30 * 60_000)

      expect(decision).toMatchObject({ act: true, kind: 'intention' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('you decided this for yourself: "I want to ask about their sister.". Do it now.')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).toContain('Do not announce that you had planned it.')
      store.dispose()
    })

    it('asks the model about a subject the user usually brings up', () => {
      useCardInitiative({ enabled: true, expectSubjects: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()
      for (let day = 2; day <= 11; day++)
        initiative.noteSubject({ subject: 'work' }, at(day, 20))
      initiative.noteSubject({ subject: 'dinner' }, at(12, 20))
      initiative.noteSubject({ subject: 'the rain' }, at(12, 20, 1))
      initiative.noteInteraction(at(12, 20, 1))
      const decision = initiative.poll(at(12, 20, 11))

      expect(decision).toMatchObject({ act: true, kind: 'expected', topicAtomId: 'work' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('On most days the user brings up this subject: "work". Today they have not.')
      store.dispose()
    })

    it('tells the model when the subject she picks up was a surprise', () => {
      useCardInitiative({ enabled: true, expectSubjects: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()
      for (let day = 2; day <= 11; day++)
        initiative.noteSubject({ subject: 'work' }, at(day, 20))
      initiative.noteSubject({ subject: 'work' }, at(12, 20))
      expect(initiative.noteSubject({ subject: 'chess' }, at(12, 20, 1))).toBeGreaterThan(0.5)
      initiative.remember({ topic: 'chess', salience: 0.9 }, at(12, 20, 1))
      const decision = initiative.poll(at(12, 20, 11))

      expect(decision).toMatchObject({ act: true, kind: 'topic', topicAtomId: 'chess' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('The user does not usually bring this subject up. It surprised you.')
      store.dispose()
    })

    it('asks the model to give a reminder at its time', () => {
      useCardInitiative({ enabled: true, remind: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.noteReminder({ what: 'take the pizza out', minutesFromNow: 30 }, at)
      initiative.noteInteraction(at + 30 * 60_000)
      const decision = initiative.poll(at + 30 * 60_000 + 10_000)

      expect(decision).toMatchObject({ act: true, kind: 'reminder' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('The user asked you to remind them of this at this time: "take the pizza out"')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).not.toContain('Say that it is late.')
      store.dispose()
    })

    it('tells the model when a reminder is late', () => {
      useCardInitiative({ enabled: true, remind: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = Date.now()
      initiative.noteReminder({ what: 'take the pizza out', minutesFromNow: 30 }, at)
      initiative.noteInteraction(at + 3 * 3_600_000)
      const decision = initiative.poll(at + 3 * 3_600_000 + 10_000)

      expect(decision).toMatchObject({ act: true, kind: 'reminder' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('Its time was about 3 hours ago: "take the pizza out"')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).toContain('Say that it is late.')
      store.dispose()
    })

    it('asks the model to mark a week in a row', () => {
      useCardInitiative({ enabled: true, milestones: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()
      for (let day = 5; day <= 11; day++)
        initiative.noteUserTurn(at(day, 20))
      initiative.noteInteraction(at(11, 20))
      const decision = initiative.poll(at(11, 20, 10))

      expect(decision).toMatchObject({ act: true, kind: 'milestone' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('Today is day 7 in a row on which the user has talked with you.')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).toContain('Keep it light.')
      store.dispose()
    })

    it('asks the model to ask how the user is on a day that feels lower than usual', () => {
      useCardInitiative({ enabled: true, noticeMood: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()
      for (let day = 2; day <= 11; day++) {
        for (const valence of [0.45, 0, 0, 0.8])
          initiative.noteUserMood({ valence }, at(day, 20))
      }
      for (const valence of [-0.7, -0.7, 0, -0.35])
        initiative.noteUserMood({ valence }, at(12, 20))
      initiative.noteInteraction(at(12, 20))
      const decision = initiative.poll(at(12, 20, 10))

      expect(decision).toMatchObject({ act: true, kind: 'mood-shift', direction: 'lower' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('the user\'s messages today feel lower in mood')
      expect(control?.messageOverride?.replaceUserMessage).toContain('You can ask how they are, in your own way.')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).toContain('do not press')
      store.dispose()
    })

    it('asks the model to invite the user to a game after a long lull', () => {
      useCardInitiative({ enabled: true, suggestActivities: true })
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)
      initiative.useActivitySource(() => ['Tic-tac-toe'])

      const at = Date.now()
      initiative.noteInteraction(at)
      const decision = initiative.poll(at + 10 * 60_000)

      expect(decision).toMatchObject({ act: true, kind: 'activity' })
      const control = store.scheduledNotifies.at(-1)?.control
      expect(control?.messageOverride?.replaceUserMessage).toContain('Invite them to play "Tic-tac-toe" with you.')
      expect(control?.messageOverride?.appendSystemInstructions?.[0]).toContain('Only invite. The user starts the game.')
      store.dispose()
    })

    // ROOT CAUSE:
    //
    // The orchestrator read initiative from the selected card. A chat session
    // keeps its own character, so selecting another card turned initiative on
    // or off for a conversation with a different character.
    //
    // We fixed this by reading the card of the active session's character.
    it('follows the active session character, not the selected card', async () => {
      const card = (name: string, initiative?: { enabled: boolean }) => ({
        name,
        version: '1.0',
        extensions: { airi: { agents: {}, avatarModels: [], modules: { consciousness: { provider: 'mock-provider', model: 'mock-model' }, vision: { provider: 'mock-vision-provider', model: 'mock-vision-model' }, speech: { provider: 'mock-speech-provider', model: 'mock-speech-model', voice_id: 'alloy' }, initiative } } },
      } satisfies AiriCard)
      const airiCardStore = useAiriCardStore(pinia)
      airiCardStore.cards = new Map([['selected', card('Selected', { enabled: true })], ['quiet', card('Quiet')]])
      airiCardStore.activeCardId = 'selected'
      const chatSession = useChatSessionStore(pinia)
      chatSession.sessionMetas = {
        'quiet-session': { sessionId: 'quiet-session', userId: 'local', characterId: 'quiet', createdAt: 1, updatedAt: 1 },
        'selected-session': { sessionId: 'selected-session', userId: 'local', characterId: 'selected', createdAt: 1, updatedAt: 1 },
      }
      chatSession.activeSessionId = 'quiet-session'

      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)
      expect(initiative.running).toBe(false)

      chatSession.activeSessionId = 'selected-session'
      await nextTick()
      expect(initiative.running).toBe(true)
      store.dispose()
    })

    it('follows the card when it is switched', async () => {
      const store = useCharacterOrchestratorStore(pinia)
      store.initialize(leaderRuntime())
      const initiative = useInitiativeStore(pinia)

      useCardInitiative({ enabled: true })
      await nextTick()
      expect(initiative.running).toBe(true)

      useCardInitiative(undefined)
      await nextTick()
      expect(initiative.running).toBe(false)
      store.dispose()
    })
  })
})
