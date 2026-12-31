import type { Card } from '@proj-airi/ccc'

import type { WakeWord } from '../libs/voice/wake-words'
import type { CharacterAvatarModelReference } from './avatar-model'

/**
 * AIRI-specific runtime configuration embedded in a character card.
 *
 * The extension is persisted with the card. Editor surfaces must preserve
 * fields they do not own so independent runtime modules can evolve without
 * losing each other's configuration.
 */
export interface AiriExtension {
  /**
   * Conversation turn limit, including the current input's turn. Each turn contains a user group and its assistant/tool group.
   * Missing or `-1` keeps all history. `0` sends only current input. System messages are exempt.
   */
  contextWindow?: number

  wakeWords?: WakeWord[]

  /** Character-owned references to stored display-model resources. */
  avatarModels: CharacterAvatarModelReference[]

  /** Avatar Model that the Character selects when it becomes active. */
  defaultAvatarModelId?: string

  modules: {
    consciousness: {
      provider: string
      model: string
    }

    vision: {
      provider: string
      model: string
    }

    speech: {
      provider: string
      model: string
      voice_id: string

      pitch?: number
      rate?: number
      ssml?: boolean
      language?: string
    }

    vrm?: {
      source?: 'file' | 'url'
      file?: string
      url?: string
    }

    live2d?: {
      source?: 'file' | 'url'
      file?: string
      url?: string
    }

    activeBackgroundId?: string

    artistry?: {
      enabled?: boolean
      provider?: string
      model?: string
      promptPrefix?: string
      workflowId?: string
      widgetInstruction?: string
      spawnMode?: 'bg' | 'widget' | 'inline' | 'bg_widget'
      options?: Record<string, unknown>
      autonomousEnabled?: boolean
      autonomousThreshold?: number
      autonomousTarget?: 'user' | 'assistant'
    }

    /**
     * Whether the character speaks during a lull instead of only answering.
     *
     * Off unless a card turns it on, like `artistry.autonomousEnabled`: this
     * changes what the character does on its own, and each time it speaks up
     * costs a model call.
     */
    initiative?: {
      enabled?: boolean
      /**
       * Urge at or above which the character speaks, `0` to `1`. Higher is more
       * reticent. Defaults to the initiative module's own threshold.
       */
      threshold?: number
      /** Shortest gap between two unprompted turns, in seconds. */
      refractorySeconds?: number
      /**
       * Whether to spend a model call naming the subject of each message.
       * Without it the character quotes the user's earlier remark back to the
       * model as the thing to pick up; with it, repeated mentions of one
       * subject build a single, stronger memory.
       */
      nameTopics?: boolean
      /**
       * Whether she learns how readily to speak up from how people respond.
       * Off by default. When on, being answered after she speaks up makes her
       * speak more readily, and being ignored makes her quieter. The learned
       * temperament scales `threshold` by `0.5` to `1.5` and is kept on this
       * device for each card.
       */
      adapt?: boolean
      /**
       * Whether she reflects on recent remarks now and then, keeping a few
       * insights she can use in later replies and bring up in a lull. Off by
       * default: each reflection is an extra model call, at most one every
       * five minutes.
       */
      reflect?: boolean
      /**
       * Whether a person can stop the character by talking over her. Off by
       * default.
       *
       * When on, the echo gate judges microphone speech while she speaks, and
       * speech louder than her echo stops her even without platform echo
       * cancellation. Without it, she stops only when echo cancellation is on.
       * With speakers instead of headphones, she can misjudge her own echo at
       * first. Until the echo gate has calibrated, the gate does not stop her.
       */
      yieldWhenInterrupted?: boolean
      /**
       * Whether the character talks with other AI agents on the server
       * channel. Off by default.
       *
       * When on, the stage publishes when she starts and stops speaking and
       * what she says, and answers what other agents on the channel say. Their
       * speech also counts as someone talking over her, so with
       * `yieldWhenInterrupted` she can yield to them too. Two characters that
       * both turn this on hold a conversation until one of them spends her
       * `agentTurnBudget`.
       */
      converseWithAgents?: boolean
      /**
       * Most agent turns she answers within two minutes, when
       * `converseWithAgents` is on. When it is spent she falls quiet, so a
       * conversation between two agents stops. `0` means she listens to
       * agents but never answers. Defaults to the conversation guard's own
       * budget of 6.
       */
      agentTurnBudget?: number
      /**
       * When on, her current arousal sets her tempo. Excited, she speaks up
       * sooner and follows up faster. Calm, she waits longer.
       */
      moodTempo?: boolean
      /**
       * When on, a long lull with nothing in focus makes her restless. She
       * then brings up a subject of her own choice.
       */
      muse?: boolean
      /**
       * When on, she speaks up at a random moment once her urge is high
       * enough, not exactly at the threshold. Her timing becomes less
       * predictable.
       */
      spontaneous?: boolean
      /**
       * When on, she follows up once if nobody answers something she raised.
       */
      followUp?: boolean
      /**
       * When on, what happens to her moves her mood. An answer to something
       * she raised lifts it. No answer lowers it. Being talked over rattles her.
       */
      socialMood?: boolean
      /**
       * When on, her memories of what was said stay on this device between
       * sessions, so a restart does not make her forget.
       */
      keepMemory?: boolean
      /**
       * When on, she speaks first when the user comes back after an absence:
       * the app starts again, or the page comes back into view.
       */
      greetOnReturn?: boolean
      /**
       * When on, she notes what the user says is coming up, and asks how it
       * went afterwards. Costs one model call for each user message. The
       * plans stay on this device.
       */
      anticipate?: boolean
      /**
       * When on, a long lull makes her suggest something to do together, such
       * as a co-play game. Only applies while something is available.
       */
      suggestActivities?: boolean
      /**
       * When on, she learns when the user usually comes and goes, on this
       * device. She can then notice an early or a late return, and remark on
       * the hour when it is about the time the user usually leaves.
       */
      learnRoutine?: boolean
      /**
       * When on, a user message can bring back an older memory that shares
       * its words, and she can bring it up in her reply.
       */
      callbacks?: boolean
      /**
       * When on, she forms likes and dislikes about subjects from how she
       * felt when they came up, kept on this device. Needs `nameTopics`, so
       * that a subject that comes up again has the same name.
       */
      opinions?: boolean
      /**
       * When on, she reads the mood of each user message, and her own mood
       * follows a little. Costs one model call for each user message.
       */
      empathy?: boolean
      /**
       * When on, she can mention a plan of the user shortly before it starts,
       * for example to wish them luck. Needs `anticipate`, which notes the plans.
       */
      lookForward?: boolean
      /**
       * When on, she learns which subjects the user usually brings up, on
       * this device. A subject against that habit surprises her, and she can
       * ask about a usual subject that has not come up. Needs `nameTopics`.
       */
      expectSubjects?: boolean
      /**
       * When on, she reads who carries the conversation. She takes the lead
       * when the user answers briefly, and stays with the user when they drive.
       */
      leadOrFollow?: boolean
      /**
       * When on, she forms intentions of her own from the conversation, such
       * as a question she wants to ask, and acts on one in a later lull.
       * Costs one model call each time she reflects.
       */
      intend?: boolean
      /**
       * When on, she learns at which hours the user answers her unprompted
       * remarks, on this device. At an hour when they rarely do, she speaks
       * up less readily.
       */
      learnAvailability?: boolean
      /**
       * When on, she counts the days on which the user talks with her, on
       * this device, and can mention a milestone, such as a week in a row or
       * a year since the first conversation.
       */
      milestones?: boolean
      /**
       * When on, she learns the usual mood of the user, on this device. On a
       * day that sits far from it, her replies are told so, and she can
       * remark on it once. Needs `empathy`, which reads the mood of each message.
       */
      noticeMood?: boolean
      /**
       * When on, she keeps reminders that the user asks for, on this device,
       * and gives each one at its time. Costs one model call for each user message.
       */
      remind?: boolean
    }

    /** Prompt text that this card gives in place of the built-in text. */
    prompt?: {
      /**
       * Sample reply that shows the model how to use emotion tokens.
       *
       * The model imitates a sample's content as well as its format. Write it
       * in this character's voice, or a reply can repeat the built-in sample.
       * Empty or missing uses the built-in sample.
       */
      emotionExample?: string
    }

    /**
     * Whether the character plays turn-based games with a partner. Off by
     * default.
     *
     * When on, a game can be started with the local user or with another AI
     * agent on the server channel, and the stage joins games that another
     * agent starts with her. On her turn she gets one model call to choose a
     * move; when she gives no legal move, a simple built-in policy moves for
     * her so the game never stalls. Each of her moves costs a model call.
     */
    coplay?: {
      enabled?: boolean
    }
  }

  agents: Record<string, {
    prompt: string
    enabled?: boolean
  }>
}

/**
 * Normalizes a character card context window.
 *
 * @example
 * normalizeContextWindow(undefined)
 * // => -1
 */
export function normalizeContextWindow(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= -1
    ? value
    : -1
}

/** Character card normalized with the AIRI extension required by the runtime. */
export interface AiriCard extends Card {
  extensions: {
    airi: AiriExtension
  } & Card['extensions']
}
