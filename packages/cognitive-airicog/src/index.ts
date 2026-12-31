/**
 * AiriCog - OpenCog-inspired Cognitive Architecture for AIRI
 *
 * AiriCog provides a comprehensive cognitive architecture featuring:
 * - AtomSpace: Hypergraph-based knowledge representation
 * - ECAN: Economic Attention Networks for cognitive resource allocation
 * - PLN: Probabilistic Logic Networks for uncertain reasoning
 * - Orchestration: Multi-agent cognitive coordination
 * - Ontogenesis: Self-generating, evolving cognitive kernels
 *
 * Inspired by OpenCog (https://opencog.org) and adapted for the AIRI project.
 *
 * @packageDocumentation
 */

// AtomSpace - Knowledge Representation
import { createAtomSpace } from './atomspace/atomspace'
import { createECAN, createRelevanceRealization } from './attention/ecan'
import { createOrchestrator } from './orchestration/orchestrator'
import { createPLN } from './reasoning/pln'

// Affect - Mood that carries between turns
export {
  asInitiativeMoodShift,
  type AttunementConfig,
  createDefaultAttunementConfig,
  createMoodBaseline,
  type MoodBaseline,
  type MoodShift,
  moodShift,
  noteMoodRemarked,
  noteUserValence,
} from './affect/attunement'
export {
  type AffectiveEvent,
  applyEvent,
  createDefaultMoodConfig,
  createMood,
  decayMood,
  type Mood,
  type MoodConfig,
  type MoodDescriptor,
  moodDescriptor,
} from './affect/mood'
export {
  createDefaultOpinionConfig,
  type HeldOpinion,
  heldOpinions,
  noteFeeling,
  type Opinion,
  opinionConfidence,
  type OpinionConfig,
} from './affect/opinion'

export {
  AtomSpace,
  createAtomSpace,
} from './atomspace/atomspace'

export {
  // Types
  type Atom,
  type AtomBase,
  type AtomPattern,
  type AtomSpaceConfig,
  type AtomSpaceStats,
  type AttentionValue,
  // Functions
  boostAttention,
  createDefaultAttentionValue,
  createDefaultTruthValue,
  decayAttention,
  inheritanceTruthValue,
  type Link,
  type LinkType,
  type Node,
  type NodeType,
  type PatternMatchResult,
  reviseTruthValues,
  type SpreadActivationOptions,
  type TruthValue,
  type VariableBindings,
} from './atomspace/types'

// Attention - Economic Attention Networks
export {
  createECAN,
  createRelevanceRealization,
  ECAN,
  type ECANConfig,
  type ECANStats,
  type ImportanceSpreadSpec,
  RelevanceRealization,
} from './attention/ecan'

export {
  fromQuanta,
  QUANTA_PER_UNIT,
  quantizeAttention,
  toQuanta,
} from './attention/quanta'

export {
  createDefaultTopicAttentionConfig,
  createTopicAttention,
  type TopicAssociation,
  TopicAttention,
  type TopicAttentionConfig,
  topicAttentionEcanConfig,
} from './attention/topic-attention'

// Co-play - Turn-based games with a partner
export type { GameOutcome, GamePlayer, GameRules } from './coplay/rules'

export {
  createGameSession,
  type GameMoveRecord,
  type GameMoveRejection,
  type GameSession,
  type GameSubmitResult,
} from './coplay/session'

export {
  ticTacToe,
  type TicTacToeMove,
  type TicTacToeState,
} from './coplay/tic-tac-toe'

// Initiative - Speaking during a lull
export {
  type AgentReplyDecision,
  type AgentReplyHold,
  type AgentReplyState,
  type ConversationGuardConfig,
  createDefaultConversationGuardConfig,
  decideAgentReply,
} from './initiative/conversation-guard'

export {
  createDefaultFloorConfig,
  createFloorBalance,
  type FloorBalance,
  type FloorConfig,
  type FloorStance,
  floorStance,
  noteTurn,
  turnEffort,
} from './initiative/floor'

export {
  candidatesFromFocus,
  createDefaultInitiativeConfig,
  decideInitiative,
  type ExpectedSubject,
  type InitiativeCandidate,
  type InitiativeChance,
  type InitiativeConfig,
  type InitiativeDecision,
  type InitiativeHold,
  type InitiativeIntention,
  type InitiativeMilestone,
  type InitiativeMoodShift,
  type InitiativePlan,
  type InitiativeReminder,
  type InitiativeState,
  initiativeTempo,
  type Lateness,
  mergeCandidates,
  type RaisedTopic,
  type ReturnedPresence,
  type UnansweredInitiative,
  type UpcomingPlan,
} from './initiative/initiative'

export {
  createDefaultYieldConfig,
  decideYield,
  type YieldConfig,
  type YieldDecision,
  type YieldHold,
  type YieldRelease,
  type YieldState,
} from './initiative/yielding'

// Memory - What is still held, what resurfaces, and what is coming up
export {
  type Anticipation,
  type AnticipationConfig,
  anticipationImminence,
  anticipationSalience,
  asInitiativePlans,
  asUpcomingPlans,
  createAnticipation,
  createDefaultAnticipationConfig,
  markSentOff,
  nextUpcoming,
  shouldRetainAnticipation,
} from './memory/anticipation'
export {
  type Availability,
  type AvailabilityConfig,
  createAvailability,
  createDefaultAvailabilityConfig,
  noteOutcome,
  type Receptiveness,
  receptiveness,
} from './memory/availability'
export {
  createDefaultCueConfig,
  type CueConfig,
  type CuedEpisode,
  cueRelevance,
  cueTerms,
  recallForCue,
} from './memory/cue'
export {
  asInitiativeCandidates,
  createDefaultMemoryConfig,
  encodingStrength,
  type Episode,
  type MemoryConfig,
  memoryStrength,
  recall,
  type RecalledEpisode,
  rehearse,
  shouldRetain,
} from './memory/episodic'
export {
  createDefaultExpectationConfig,
  createSubjectHabits,
  type ExpectationConfig,
  missingSubjects,
  noteAsked,
  noteSubject,
  type SubjectHabit,
  type SubjectHabits,
  type SubjectSurprise,
  subjectSurprise,
} from './memory/expectation'
export {
  asInitiativeIntentions,
  createDefaultIntentionConfig,
  formIntentions,
  holdIntentions,
  type Intention,
  type IntentionConfig,
  intentionPrompt,
  intentionSalience,
  parseIntentions,
  shouldRetainIntention,
} from './memory/intention'
export {
  type Acquaintance,
  createAcquaintance,
  createDefaultMilestoneConfig,
  dueMilestones,
  markMilestone,
  type MilestoneConfig,
  noteConversationDay,
} from './memory/milestone'
export {
  createDefaultReflectionConfig,
  decideReflection,
  parseReflection,
  type ReflectionConfig,
  type ReflectionDecision,
  reflectionEpisodes,
  reflectionPrompt,
  type ReflectionState,
} from './memory/reflection'
export {
  asInitiativeReminders,
  createDefaultReminderConfig,
  createReminder,
  type Reminder,
  type ReminderConfig,
  reminderSalience,
  shouldRetainReminder,
} from './memory/reminder'
export {
  arrivalTiming,
  type ArrivalTiming,
  createDefaultRoutineConfig,
  createRoutine,
  departureTiming,
  type DepartureTiming,
  type Habit,
  habitOf,
  type HabitStat,
  hourDifference,
  noteArrival,
  noteDeparture,
  type Routine,
  type RoutineConfig,
} from './memory/routine'

// Ontogenesis - Self-Generating Kernels
export {
  // Types
  type CognitiveGene,
  type CognitiveGenome,
  // Functions
  createDefaultGenes,
  type DevelopmentEvent,
  type DevelopmentStage,
  evaluateFitness,
  type GenerationStats,
  getExpressedGenes,
  getGeneValue,
  initializeKernel,
  isGeneExpressed,
  type KernelCapability,
  type KernelMetrics,
  type OntogenesisConfig,
  type OntogeneticKernel,
  type OntogeneticState,
  reproduce,
  runOntogenesis,
  selfGenerate,
  selfOptimize,
} from './ontogenesis/kernel'

export {
  createDefaultTemperamentConfig,
  createTemperament,
  TALKATIVENESS_GENE,
  Temperament,
  type TemperamentConfig,
  type TemperamentSnapshot,
} from './ontogenesis/temperament'

// Orchestration - Multi-Agent Coordination
export {
  type AgentState,
  CognitiveOrchestrator,
  createOrchestrator,
  type KnowledgeShareRequest,
  type OrchestratorConfig,
  type OrchestratorEvent,
  type OrchestratorEventListener,
  type OrchestratorEventType,
} from './orchestration/orchestrator'

// Reasoning - Probabilistic Logic Networks
export {
  createPLN,
  type InferenceResult,
  type InferenceRuleType,
  type InferenceStep,
  PLN,
  type PLNConfig,
  TVFormulas,
} from './reasoning/pln'

/**
 * Create a complete AiriCog cognitive system
 */
export function createAiriCog(config?: {
  name?: string
  enableAttentionDecay?: boolean
  enableAutoUpdate?: boolean
  maxAgents?: number
}) {
  const atomSpace = createAtomSpace({
    name: config?.name ?? 'airicog',
    enableAttentionDecay: config?.enableAttentionDecay ?? false,
  })

  const ecan = createECAN(atomSpace, {
    autoUpdate: config?.enableAutoUpdate ?? false,
  })

  const pln = createPLN(atomSpace)

  const relevance = createRelevanceRealization(ecan, atomSpace)

  const orchestrator = createOrchestrator({
    maxAgents: config?.maxAgents ?? 100,
    enableSharedKB: true,
  })

  return {
    atomSpace,
    ecan,
    pln,
    relevance,
    orchestrator,

    /**
     * Dispose all resources
     */
    dispose() {
      ecan.dispose()
      atomSpace.dispose()
      orchestrator.dispose()
    },
  }
}

/**
 * AiriCog version
 */
export const AIRICOG_VERSION = '0.12.0-beta.5'

/**
 * Package information
 */
export const AIRICOG_INFO = {
  name: 'AiriCog',
  description: 'OpenCog-inspired cognitive architecture for AIRI',
  version: AIRICOG_VERSION,
  repository: 'https://github.com/moeru-ai/airi',
  license: 'MIT',
  inspired_by: 'OpenCog (https://opencog.org)',
}
