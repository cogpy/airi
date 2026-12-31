# @proj-airi/cognitive-airicog

AiriCog — an OpenCog-inspired cognitive architecture for the AIRI project.

## What it does

AiriCog provides a suite of building blocks for symbolic, probabilistic, and attentional AI:

| Module | Description |
|---|---|
| **Affect** | Mood that carries between turns and settles back to temperament, opinions that form and stay, and attunement to the usual mood of the other party |
| **AtomSpace** | Hypergraph-based knowledge representation (Nodes + Links) |
| **Co-play** | Turn-based games with a partner: rules contract, turn-enforcing session, tic-tac-toe |
| **ECAN** | Economic Attention Networks for cognitive resource allocation |
| **PLN** | Probabilistic Logic Networks for uncertain reasoning |
| **Initiative** | Turn-taking: when to take the floor during a lull or a return, when to give it back, when to stop answering another agent, and who carries the conversation (floor balance) |
| **Memory** | What an experience was worth, how firmly it is still held, what resurfaces, the insights drawn from it (reflection), what is coming up (anticipation), when the other party comes and goes (routine), what a remark brings back (cued recall), what the other party usually talks about (expectation), what she herself wants to do later (intentions), what she was asked to remind them of (reminders), how long the two have known each other (milestones), and at which hours the other party answers (availability) |
| **Orchestration** | Multi-agent coordination and shared knowledge base |
| **Ontogenesis** | Self-generating, evolving cognitive kernels |

Inspired by [OpenCog](https://opencog.org) and adapted for the AIRI project.

## When to use it

- You need a knowledge graph with probabilistic truth values and attention allocation
- You want to perform multi-hop uncertain inference across a symbolic knowledge base
- You are building a multi-agent system that shares knowledge between agents
- You want self-evolving/adaptive cognitive components driven by a genome model

## When *not* to use it

- You only need a simple key-value or relational store (use a plain `Map` or a database)
- You need strict, deterministic logic without probabilistic uncertainty
- You need a production-grade knowledge graph at scale (AtomSpace is in-memory and single-process)

## Installation

This is a private workspace package. Reference it in your `package.json` as:

```json
{
  "dependencies": {
    "@proj-airi/cognitive-airicog": "workspace:*"
  }
}
```

## Usage

### Quick start — full system

```ts
import { createAiriCog } from '@proj-airi/cognitive-airicog'

const cog = createAiriCog({ name: 'my-cog' })

// Add knowledge
const dog = cog.atomSpace.addNode('ConceptNode', 'Dog')
const mammal = cog.atomSpace.addNode('ConceptNode', 'Mammal')
cog.atomSpace.addLink('InheritanceLink', [dog.id, mammal.id], {
  strength: 0.95,
  confidence: 0.9,
})

// Clean up
cog.dispose()
```

### AtomSpace

```ts
import { createAtomSpace } from '@proj-airi/cognitive-airicog/atomspace'

const as = createAtomSpace({ name: 'example' })

const cat = as.addNode('ConceptNode', 'Cat')
const animal = as.addNode('ConceptNode', 'Animal')
as.addLink('InheritanceLink', [cat.id, animal.id])

const nodes = as.query({ kind: 'node', nodeType: 'ConceptNode' })
console.info(nodes.length) // 2

as.dispose()
```

#### Pattern matching with variables

`patternMatch` works like `query`, except entries in `outgoing` written as `$name` are
variables: each one binds to whatever atom sits at that position, and the result carries
those bindings.

```ts
const results = as.patternMatch({
  kind: 'link',
  linkType: 'InheritanceLink',
  outgoing: [cat.id, '$parent'],
})

for (const { bindings } of results)
  console.info(bindings.get('parent')) // animal.id
```

Repeating a variable constrains the match: `outgoing: ['$x', '$x']` only matches links
whose two positions hold the same atom.

### ECAN (attention allocation)

```ts
import { createAtomSpace } from '@proj-airi/cognitive-airicog/atomspace'
import { createECAN } from '@proj-airi/cognitive-airicog/attention'

const as = createAtomSpace()
const ecan = createECAN(as)

const node = as.addNode('ConceptNode', 'Important')
ecan.stimulate(node.id, 0.5)

console.info(node.attentionValue.sti) // increased
ecan.dispose()
as.dispose()
```

#### The attention ledger

ECAN is a **closed economy**. Importance is never created or destroyed by an
ECAN operation, only moved between the bank and the atoms:

```
ecan.getAttentionBank() + sum(atom.attentionValue.sti) === ecan.getAttentionFunds()
```

Every transfer is capped by what is actually available at both ends — the bank
balance on one side, the atom's remaining headroom below `sti = 1` on the other
— so a request that cannot be filled leaves the remainder banked instead of
discarding it. `stimulate` and `inhibit` return the amount that actually moved.

```ts
const granted = ecan.stimulate(node.id, 0.5) // may be less than 0.5
```

Importance can still enter or leave through the AtomSpace, which knows nothing
about the bank: new atoms are born with a default STI, `spreadActivation` boosts
atoms directly, and decay shrinks them. `reconcile()` re-derives the bank from
the atoms and returns the drift it absorbed; `step()` and `spreadImportance()`
call it for you.

```ts
as.addNode('ConceptNode', 'Unbanked', {}, { sti: 0.25 })
ecan.reconcile() // => -0.25, the importance the AtomSpace minted
```

A negative bank balance is meaningful rather than an error: it says the
AtomSpace holds more importance than the economy issued, and further issuance
stays blocked until rent or inhibition brings the balance back above zero.

The invariant holds **exactly**, not approximately. All importance in the
economy sits on a lattice of dyadic rationals — integer multiples of
`1 / QUANTA_PER_UNIT`, where `QUANTA_PER_UNIT` is `2 ** 20`. Such values are
exactly representable in float64 and sum without drift, so the conserved total
is bit-exact no matter how many transfers have been made. The continuous
`[0, 1]` importance scale is the appearance; the integer partition of quanta is
what is conserved.

### Topic attention (what is on her mind)

`TopicAttention` joins the AtomSpace, ECAN and PLN into one runtime state for a
conversation. stage-ui's initiative store owns one for each session.

```ts
import { createTopicAttention } from '@proj-airi/cognitive-airicog/attention'
import { decideInitiative, mergeCandidates } from '@proj-airi/cognitive-airicog/initiative'

const mind = createTopicAttention()

mind.notice('my cat', 0.6, Date.now())
mind.notice('the vet', 0.6, Date.now() + 20_000)

// Each timer tick charges rent to the topics in focus, so unmentioned ones fade.
mind.step()

const decision = decideInitiative({
  now: Date.now(),
  lastInteractionAt: Date.now() - 600_000,
  candidates: mergeCandidates(mind.candidates()),
})
console.info(decision, mind.associations('my cat'))
```

- A noticed topic becomes a `ConceptNode` and is stimulated by its salience.
- Two topics noticed within `coMentionWindowMs` get an `AssociativeLink`. Each
  later co-mention revises its truth value, so the association grows firmer.
- A notice spreads importance along its links, so mentioning one topic brings
  its associated topics back into focus.
- When an association forms, PLN deduction (`TVFormulas.deduction`) infers
  weaker ones across it: A~B and B~C give A~C. A direct co-mention later turns
  an inferred association into a direct one.
- `prune(retain)` removes topics that left focus, with their links.

`candidates()` uses the topic name as `atomId`, like episodes do. So
`mergeCandidates` can join it with `asInitiativeCandidates` from episodic
memory. A subject keeps its highest salience across the sources.

### PLN (uncertain reasoning)

```ts
import { createAtomSpace } from '@proj-airi/cognitive-airicog/atomspace'
import { createPLN } from '@proj-airi/cognitive-airicog/reasoning'

const as = createAtomSpace()
const pln = createPLN(as)

const dog = as.addNode('ConceptNode', 'Dog')
const mammal = as.addNode('ConceptNode', 'Mammal')
const animal = as.addNode('ConceptNode', 'Animal')

const l1 = as.addLink('InheritanceLink', [dog.id, mammal.id], { strength: 0.95, confidence: 0.9 })
const l2 = as.addLink('InheritanceLink', [mammal.id, animal.id], { strength: 0.98, confidence: 0.95 })

const result = pln.deduction(l1.id, l2.id)
// result.conclusion is a new InheritanceLink(Dog, Animal)
```

### Initiative (speaking unprompted)

Every other entry point answers "given this input, what follows?". Initiative
answers the one nothing else does: with no input at all, is now the moment to
speak, and about what?

```ts
import { createAtomSpace } from '@proj-airi/cognitive-airicog/atomspace'
import { createECAN } from '@proj-airi/cognitive-airicog/attention'
import { candidatesFromFocus, decideInitiative } from '@proj-airi/cognitive-airicog/initiative'

const as = createAtomSpace()
const ecan = createECAN(as)

const topic = as.addNode('ConceptNode', 'Minecraft')
ecan.stimulate(topic.id, 0.5)

const decision = decideInitiative({
  now: Date.now(),
  lastInteractionAt: Date.now() - 600_000, // ten minutes of silence
  candidates: candidatesFromFocus(ecan),
  recentlyRaised: [], // subjects already brought up, to keep it off a loop
})

if (decision.act)
  console.info('raise', decision.topicAtomId, 'urge', decision.urge)
```

The urge behind a subject is the product of three quantities on `[0, 1]`: how
long the silence has run, how much attention the subject holds, and how fresh
it is. A product rather than a sum because each is a veto — a subject just
discussed, one nothing is attending to, or a silence that has barely started
should each on its own keep the character quiet. A refractory gap is checked
before any of that, so a lull cannot become a monologue.

The decision is pure: it reads the clock and the attention economy through its
arguments, never directly, so the same state always yields the same decision.
`candidatesFromFocus` is the only part that touches a live `ECAN`.

#### Mood, musing, follow-ups, and chance

Four optional inputs make the character less like a timer:

| Input | Effect |
| --- | --- |
| `arousal` | Sets her tempo, `2 ^ (arousalGain * (arousal - restingArousal))`. Excited, a silence presses on her sooner. Calm, later. |
| `musing: true` | A long lull builds boredom. With nothing else pressing, she brings up a subject of her own choosing (`kind: 'musing'`). |
| `unanswered` | Her last unprompted remark that nobody answered. After `followUpDelayMs`, she follows it up once (`kind: 'follow-up'`). |
| `chance` | A uniform draw and the time since the last poll. The urge sets a rate, and she speaks at unplanned moments. |

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'

const now = Date.now()
const decision = decideInitiative({
  now,
  lastInteractionAt: now - 240_000,
  candidates: [],
  arousal: 0.8,
  musing: true,
  chance: { random: Math.random(), elapsedMs: 5_000 },
})

if (decision.act)
  console.info(decision.kind, decision.urge)
```

In chance mode, speaking is a Poisson process. At the threshold, the mean wait
is `meanWaitAtThresholdMs`, and the rate scales with
`(urge / threshold) ^ hazardExponent`. Below `hazardFloor` of the threshold she
never speaks, so a silence that has barely begun cannot fire by luck. The
draw comes from the caller, so a test stays deterministic.

#### Returns, plans, and things to do

Three more inputs give her reasons to speak that are not about the silence alone:

| Input | Effect |
| --- | --- |
| `returned` | The other party came back after `awayMs`. She greets them first (`kind: 'reunion'`). The urge grows with the absence and fades within `reunionWindowMs` of the return. |
| `plans` | Plans of the other party that are over. During a lull, she asks how one went (`kind: 'check-in'`). See [Anticipation](#anticipation-what-is-coming-up). |
| `activities` | Names of things she can suggest doing together. After a long lull she suggests the first one (`kind: 'activity'`). |

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'

const now = Date.now()
const decision = decideInitiative({
  now,
  lastInteractionAt: now - 3 * 3_600_000,
  candidates: [],
  returned: { at: now, awayMs: 3 * 3_600_000 },
})

if (decision.act && decision.kind === 'reunion')
  console.info('away for', decision.awayMs)
```

`lateness` enables a fourth act, `kind: 'late-night'`: it is about the hour
the other party usually leaves, or later, and she remarks on it in a lull.
Its urge grows from `lateNightLeadMs` before the usual hour, and it stops
`lateNightSpanMs` after it, where the next day begins. See
[Routine](#routine-when-the-other-party-comes-and-goes).

The caller clears `returned` when she speaks or when the other party does,
drops a plan after she asks about it, and sets `lastActivityAt` after a
suggestion. `activityWeight` is below `musingWeight` by default, so she first
talks and then suggests something to do.

#### What is ahead, what is expected, and what she wants

Three more inputs come from what she anticipates and wants, not from what was said:

| Input | Effect |
| --- | --- |
| `upcoming` | Plans of the other party that have not started. Shortly before one starts, she mentions it (`kind: 'send-off'`). See [Anticipation](#anticipation-what-is-coming-up). |
| `expected` | Subjects the other party usually brings up and has not yet. She asks about one (`kind: 'expected'`). See [Expectation](#expectation-what-the-other-party-usually-talks-about). |
| `intentions` | Things she decided she wants to do. She acts on one (`kind: 'intention'`). See [Intentions](#intentions-what-she-wants-to-do-later). |

The caller marks a plan after she mentions it, notes a subject as asked, and
drops an intention after she acts on it.

`pace` multiplies her tempo from outside her mood. Above `1`, a silence
presses on her sooner. See [Floor balance](#floor-balance-who-carries-the-conversation).

#### Promises, milestones, and the mood of the other party

Three more inputs come from what she keeps about the other party over time:

| Input | Effect |
| --- | --- |
| `reminders` | Reminders the other party asked for, whose time has come. She gives one after a short pause (`kind: 'reminder'`). It reads the silence on `reminderSilenceScaleMs`, not on the scale of a lull. See [Reminders](#reminders-what-she-was-asked-to-tell). |
| `milestones` | Milestones of the acquaintance reached today. She mentions the first one (`kind: 'milestone'`). See [Milestones](#milestones-how-long-they-have-known-each-other). |
| `moodShift` | The other party seems lower or higher than usual. She remarks on it (`kind: 'mood-shift'`). See [Attunement](#attunement-the-usual-mood-of-the-other-party). |

The caller drops a reminder after she gives it, marks a milestone after she
mentions it, and omits `moodShift` for the rest of the day after she remarked.

The threshold is the place for what the caller knows about the hour. See
[Availability](#availability-when-the-other-party-answers).

### Floor balance (who carries the conversation)

Initiative decides whether to speak in a silence. The floor balance reads who
carries the conversation while it runs:

```ts
import { createFloorBalance, floorStance, noteTurn, turnEffort } from '@proj-airi/cognitive-airicog/initiative'

let balance = createFloorBalance()
balance = noteTurn(balance, { speaker: 'other', effort: turnEffort('ok') })
balance = noteTurn(balance, { speaker: 'self', effort: turnEffort('That sounds like a lot to take in at once.') })
balance = noteTurn(balance, { speaker: 'other', effort: turnEffort('yeah') })

const stance = floorStance(balance)
console.info(stance.stance, stance.pace)
```

The effort of a turn is its length, saturating, plus a bonus for a question.
A question is effort because it hands the other side something to do. The
module keeps a running effort for each side.

| Stance | When | `pace` |
| --- | --- | --- |
| `lead` | The other party's running effort is below `leadBelow`. The conversation rests on her. | `leadPace`, 1.5 |
| `follow` | It is above `followAbove`. They drive. | `followPace`, 0.7 |
| `balanced` | Neither, or fewer turns than `minConfidence` needs. | 1 |

Give `pace` to `decideInitiative`, and she speaks up sooner while she leads.
The stance also carries `share`, her part of the effort, so a caller can tell
a short answer to a long turn of hers from a short answer to a short one.

### Yielding (giving the floor back)

Turn-taking has two halves. `decideInitiative` takes the floor; `decideYield`
gives it up when the other party starts talking over the character.

```ts
import { decideYield } from '@proj-airi/cognitive-airicog/initiative'

// Sampled by the audio layer: is the character speaking, how far into its
// utterance, and how long has the other party been speaking over it?
const decision = decideYield({ speaking: true, utteranceElapsedMs: 2000, overlapMs: 600 })

if (decision.yieldFloor)
  stopSpeaking() // decision.reason is 'interrupted' or 'insisted'
```

Stopping the moment any sound arrives is what makes voice assistants feel
twitchy — a laugh or an "mhm" cuts the character off mid-word. So an
interruption has to be sustained to count, and overlap in the first moments of
an utterance is treated as the other party finishing their own turn rather than
contesting this one. The exception is insistence: someone who keeps talking is
interrupting whatever else is true, and that overrides every reason to hold on.

| Situation | Overlap | Outcome |
|---|---|---|
| Nobody talking over it | 0ms | holds — `no-overlap` |
| "mhm", a laugh | 150ms | holds — `backchannel` |
| Overlap as it just began | 500ms at 100ms in | holds — `opening-grace` |
| They start a sentence | 600ms | yields — `interrupted` |
| They keep going | 1500ms | yields — `insisted` |

Continuity of `overlapMs` is the audio layer's to track: a pause that ends the
overlap resets it, so a run of short backchannels never accumulates into an
interruption.

### Conversation guard (talking with another agent)

Two characters that each answer the other never stop on their own. The guard
is the brake: she replies to at most `turnBudget` agent turns in any
`windowMs`, and never to two agent turns closer than `cooldownMs`.

```ts
import { decideAgentReply } from '@proj-airi/cognitive-airicog/initiative'

const repliedAt: number[] = []

function onAgentTurn(now: number) {
  const decision = decideAgentReply({ now, repliedAt }, { turnBudget: 6 })
  if (!decision.reply)
    return // decision.reason is 'over-budget' or 'cooldown'

  repliedAt.push(now)
  reply()
}
```

Only turns she replied to spend budget. When the budget is spent she falls
quiet, the other agent has nothing to answer, and the conversation stops on
both sides. Once the oldest replies leave the window she answers again.

| Setting | Default | Raising it |
|---|---|---|
| `turnBudget` | 6 | lets the conversation run longer |
| `windowMs` | 120000 | makes the pause after a spent budget longer |
| `cooldownMs` | 2000 | slows the exchange; a burst gets one reply |

### Co-play (playing a game with someone)

A game is a shared environment, not a participant. `GameRules` is the whole
contract a game implements: its seats, the starting state, whose turn it is,
the legal moves, what a move does, the result, a text description a model can
read, and how a move is written and read as text. Everything else is written
against it, so chess or another game plugs in without changing the session.

```ts
import { createGameSession, ticTacToe } from '@proj-airi/cognitive-airicog/coplay'

const session = createGameSession(ticTacToe, [
  { seat: 'X', participantId: 'stage:airi', kind: 'self' },
  { seat: 'O', participantId: 'device:microphone', kind: 'other' },
])

session.submitText('device:microphone', 'b2')
// => { status: 'rejected', reason: 'not-your-turn', currentSeat: 'X' }

const result = session.submitText('stage:airi', 'I take b2')
if (result.status === 'accepted')
  console.info(result.record.text, result.outcome) // 'b2', { status: 'in-progress' }

console.info(ticTacToe.describe(session.state(), 'O')) // board, sides, legal moves
```

The session owns the state and the history and changes only through an
accepted move. It refuses a move, and changes nothing, for the first reason
that applies: `unknown-player`, `game-over`, `not-your-turn`,
`unreadable-move`, `illegal-move`. It has no clock and does no IO: the caller
asks the character, reads the user's input, or receives a peer's event, then
submits the move.

The package never picks a move for the character. Her moves come from her
model. When the model gives no legal move, the caller asks it again or lets the
game wait on her turn.

### Memory (episodic)

The policy layer for remembering: not storage, and not similarity search —
`memory-pgvector` owns the store and the embedding lookup, `memory-timecrystal`
owns the token-level working cache. What neither answers is which experiences
are worth keeping and how they fade, which is what decides whether a character
seems to have a past.

```ts
import {
  asInitiativeCandidates,
  memoryStrength,
  recall,
  rehearse,
  shouldRetain,
} from '@proj-airi/cognitive-airicog/memory'

const episode = {
  id: 'ep_1',
  atomId: topic.id, // ties the memory to its subject in the AtomSpace
  at: Date.now(),
  salience: 0.8, // attention on it at the time
  valence: 0.6, // how it felt; only the magnitude is read
}

memoryStrength(episode, Date.now()) // ~1.0 — just happened
shouldRetain(episode, Date.now() + 30 * 86_400_000) // false — a month untouched

// Recall both restores a memory and lengthens its next fade
const revisited = rehearse(episode, Date.now() + 86_400_000)

recall([revisited], Date.now()) // held memories, strongest first
```

An experience encodes at a strength set by the attention and feeling it carried,
decays from the last time it was touched, and every recall resets that clock and
lengthens the interval before the next fade. So a memory returned to a few times
outlives a vivid one never thought of again, and anything never revisited is
eventually let go.

Feeding memory into initiative is what closes the loop — the character brings up
what it still remembers, not only what is in front of it:

```ts
const decision = decideInitiative({
  now,
  lastInteractionAt,
  candidates: asInitiativeCandidates(episodes, now),
})
```

#### Reflection

Episodes say what happened, never what it meant. Reflection turns a run of
experiences into a few insights the character keeps. Ported from the
`character-echo` package in the cogpy/moeru-ai fork, where reflections were
stored and never read: here each insight is an `Episode` of kind `reflection`,
so it decays, is recalled, and can be raised in a lull like any other memory.

```ts
import {
  decideReflection,
  parseReflection,
  reflectionEpisodes,
  reflectionPrompt,
} from '@proj-airi/cognitive-airicog/memory'

const decision = decideReflection({ now, episodes, lastReflectionAt })
if (decision.reflect) {
  const prompt = reflectionPrompt(decision.sources, episode => episode.atomId, { characterName: 'Vexa' })
  const reply = await askModel(prompt) // the caller owns the model call
  episodes.push(...reflectionEpisodes(parseReflection(reply), decision.sources, now))
  lastReflectionAt = now
}
```

A reflection is due when the new experiences since the last one are strong
enough in sum (`importanceThreshold`, about five ordinary remarks) or numerous
enough (`maxPending`, Echo's interval of ten), and never sooner than
`minIntervalMs` after the last, because each one is a model call. Only
experiences count, so an insight never feeds the next reflection. Insights
encode at `insightSalience`, above an ordinary remark, so they outlast what
they were drawn from.

#### Anticipation (what is coming up)

Episodic memory looks back. Anticipation looks forward: the other party says
something is coming up, and she asks about it afterwards.

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'
import { asInitiativePlans, createAnticipation, shouldRetainAnticipation } from '@proj-airi/cognitive-airicog/memory'

const notedAt = Date.now()
// A caller extracts the plan and its time from a remark, for example with a model call.
const interview = createAnticipation({ id: 'plan-1', what: 'job interview', hoursFromNow: 20 }, notedAt)
const anticipations = interview ? [interview] : []

const later = notedAt + 22 * 3_600_000
const decision = decideInitiative({
  now: later,
  lastInteractionAt: later - 600_000,
  candidates: [],
  plans: asInitiativePlans(anticipations, later),
})

if (decision.act && decision.kind === 'check-in')
  console.info('ask about', decision.what)

const kept = anticipations.filter(anticipation => shouldRetainAnticipation(anticipation, later))
console.info(kept.length)
```

The aptness of asking is zero until the plan is over, which is `graceMs`
after it starts. Then it starts at 1 and decays as `exp(-t / askWindowMs)`.
`createAnticipation` refuses a time that is not ahead, is not finite, or is
further out than `maxHorizonHours`.

The time before the plan has its own moment. `asUpcomingPlans` offers the
plans still ahead as `upcoming`, and she mentions one shortly before it starts:

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'
import { asUpcomingPlans, createAnticipation, markSentOff } from '@proj-airi/cognitive-airicog/memory'

const notedAt = Date.now()
const interview = createAnticipation({ id: 'plan-1', what: 'job interview', hoursFromNow: 20 }, notedAt)
let anticipations = interview ? [interview] : []

const shortlyBefore = notedAt + 19 * 3_600_000
const decision = decideInitiative({
  now: shortlyBefore,
  lastInteractionAt: shortlyBefore - 600_000,
  candidates: [],
  upcoming: asUpcomingPlans(anticipations, shortlyBefore),
})

if (decision.act && decision.kind === 'send-off')
  anticipations = anticipations.map(plan => plan.id === decision.planId ? markSentOff(plan, shortlyBefore) : plan)
```

The aptness of a send-off is `exp(-timeLeft / leadMs)`, times a term that
grows from 0 after the plan was noted, because she answered it then. It is
zero once the plan has started, and after she mentioned it once. A plan she
sent off stays for the check-in. `nextUpcoming` finds the next plan within a
horizon, for a moment that is a send-off anyway, such as a good night.

#### Routine (when the other party comes and goes)

Anticipation of the other party, not only of their plans. Each habit is a
circular mean on the 24-hour clock with forgetting, so 23:30 and 00:30 average
to midnight, and a changed routine takes over within a few days.

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'
import { arrivalTiming, createRoutine, departureTiming, noteArrival, noteDeparture } from '@proj-airi/cognitive-airicog/memory'

let routine = createRoutine()
for (const hour of [19, 19.5, 19, 18.5, 19, 19])
  routine = noteArrival(routine, hour)
for (const hour of [23, 23.5, 23, 23, 22.5, 23])
  routine = noteDeparture(routine, hour)

console.info(arrivalTiming(routine, 15)?.kind) // 'early'

const now = Date.now()
const late = departureTiming(routine, 0.5)
const decision = decideInitiative({
  now,
  lastInteractionAt: now - 120_000,
  candidates: [],
  ...(late ? { lateness: { pastUsualMs: late.pastHours * 3_600_000, confidence: late.confidence } } : {}),
})

if (decision.act && decision.kind === 'late-night')
  console.info('past the usual hour by', decision.pastUsualMs)
```

The caller gives local hours, `0` to `24`. `minConfidence` keeps a habit
silent until the observations are consistent and numerous enough.

#### Cued recall (what a remark brings back)

`recall` ranks memories by how firmly they are held. `recallForCue` ranks the
older ones that a remark brings back, by shared terms times strength:

```ts
import { recallForCue } from '@proj-airi/cognitive-airicog/memory'

const now = Date.now()
const recalled = recallForCue(
  [{ id: 'e1', atomId: 'my cat learned to open doors', at: now - 86_400_000, salience: 0.8 }],
  'my cat is asleep on the sofa',
  now,
)

console.info(recalled.map(entry => entry.episode.atomId))
```

Terms are words of three or more letters for spaced scripts, and character
pairs for Chinese, Japanese, and Korean. It is a heuristic: it finds the same
words, not the same meaning. Memories younger than `minAgeMs` are the current
thread and do not come back.

#### Expectation (what the other party usually talks about)

Routine learns when the other party comes and goes. Expectation learns what
they talk about. A subject has a share: the weighted fraction of the days
with a conversation on which it came up.

```ts
import { createSubjectHabits, missingSubjects, noteSubject, subjectSurprise } from '@proj-airi/cognitive-airicog/memory'

let habits = createSubjectHabits()
// The caller counts days, for example local calendar days.
for (let day = 1; day <= 10; day += 1)
  habits = noteSubject(habits, 'work', day)

// Ask before the subject is noted.
console.info(subjectSurprise(habits, 'chess', 11).surprise)

habits = noteSubject(habits, 'chess', 11)
habits = noteSubject(habits, 'dinner', 11)
console.info(missingSubjects(habits, 11).map(entry => entry.subject))
```

Two things follow from an expectation:

- **Surprise** is `(1 - probability) * evidence`. For a subject that came up
  before, the probability is its share of past days. For a new subject, it is
  the running share of subjects that were new. So a new subject surprises her
  from someone who repeats their subjects, and not from someone who brings a
  new one each time.
- **Absence**: `missingSubjects` gives the subjects of most days that have not
  come up today, as `expected` for `decideInitiative`. Nothing is missing
  before something was said today. After she asks, `noteAsked` keeps her from
  asking about another one that day.

Evidence grows with the days she has seen, `1 - exp(-days / evidenceScale)`,
so she expects nothing and is surprised by nothing in the first days.

#### Intentions (what she wants to do later)

A reflection is what she came to understand. An intention is what she then
wants to do about it: a question to ask, something to tell. It is hers, and
nobody asked for it.

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'
import { asInitiativeIntentions, formIntentions, holdIntentions, intentionPrompt, parseIntentions } from '@proj-airi/cognitive-airicog/memory'

const prompt = intentionPrompt(
  [{ id: 'e1', atomId: 'my sister moved to Lisbon', at: Date.now(), salience: 0.6 }],
  episode => episode.atomId,
  { characterName: 'Airi' },
)
console.info(prompt)

// A caller sends the prompt to a model. This stands in for its reply.
const reply = 'I want to ask how their sister likes Lisbon.'
const formedAt = Date.now()
const held = holdIntentions([], formIntentions(parseIntentions(reply), formedAt))

const later = formedAt + 20 * 60_000
const decision = decideInitiative({
  now: later,
  lastInteractionAt: later - 600_000,
  candidates: [],
  intentions: asInitiativeIntentions(held, later),
})

if (decision.act && decision.kind === 'intention')
  console.info('act on', decision.what)
```

How ready she is to act is ripening times fading:
`(1 - exp(-age / ripenMs)) * exp(-age / lifeMs)`. It rises within minutes, so
she does not say it in the same breath in which she formed it, and it falls
over days. `shouldRetainIntention` drops one that faded.

#### Reminders (what she was asked to tell)

A reminder is a promise: the other party asked to be told something at a
time. Before its time it is nothing. At its time it is due at once.

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'
import { asInitiativeReminders, createReminder } from '@proj-airi/cognitive-airicog/memory'

const askedAt = Date.now()
// A caller extracts the request and its time from a remark, for example with a model call.
const reminder = createReminder({ id: 'r1', what: 'take the pizza out', minutesFromNow: 30 }, askedAt)
const reminders = reminder ? [reminder] : []

const later = askedAt + 30 * 60_000
const decision = decideInitiative({
  now: later,
  lastInteractionAt: later - 10_000,
  candidates: [],
  reminders: asInitiativeReminders(reminders, later),
})

if (decision.act && decision.kind === 'reminder')
  console.info('remind of', decision.what, 'late by', decision.lateMs)
```

A reminder that was not given on time is still worth giving, and the
decision carries `lateMs`. Its aptness decays as `exp(-late / lateWindowMs)`:
at the defaults she still gives one that is half a day late, and not one that
is a day late. `shouldRetainReminder` drops one that is days late.

#### Milestones (how long they have known each other)

`noteConversationDay` counts the days with a conversation, and the days in a
row. `dueMilestones` gives the milestones reached today:

```ts
import { createAcquaintance, dueMilestones, markMilestone, noteConversationDay } from '@proj-airi/cognitive-airicog/memory'

let acquaintance = createAcquaintance()
// The caller counts days, for example local calendar days.
for (let day = 1; day <= 7; day += 1)
  acquaintance = noteConversationDay(acquaintance, day)

const [milestone] = dueMilestones(acquaintance, 7)
console.info(milestone) // { id: 'streak:7@1', kind: 'streak', count: 7 }

if (milestone)
  acquaintance = markMilestone(acquaintance, milestone.id)
```

| Kind | Reached when | Defaults |
| --- | --- | --- |
| `streak` | The run of days in a row reaches a length | 3, 7, 14, 30, 50, 100, 200, 365 |
| `days` | The count of days with a conversation reaches a number | 10, 25, 50, 100, 250, 500, 1000 |
| `since` | The days since the first conversation reach a number, or passed it by at most `sinceGraceDays` | 30, 100, 365, 730, 1095 |

A streak has its own id for each run, so a second week in a row counts again.

#### Availability (when the other party answers)

Each unprompted remark ends answered or ignored, at some hour of the day.
`noteOutcome` keeps both counts for each hour, and `receptiveness` turns them
into a factor for the threshold of initiative:

```ts
import { decideInitiative } from '@proj-airi/cognitive-airicog/initiative'
import { createAvailability, noteOutcome, receptiveness } from '@proj-airi/cognitive-airicog/memory'

let availability = createAvailability()
for (let index = 0; index < 5; index += 1) {
  availability = noteOutcome(availability, 14, false)
  availability = noteOutcome(availability, 21, true)
}

const now = Date.now()
const { factor } = receptiveness(availability, 14)
const decision = decideInitiative(
  { now, lastInteractionAt: now - 30_000, candidates: [{ atomId: 'the trip', salience: 0.6 }] },
  { threshold: 0.25 * factor },
)
console.info(factor, decision.act)
```

The rate at an hour counts that hour and, at half weight, the hours next to
it. It is mixed with the overall rate, so an hour with few outcomes stays
near 1. The factor is `2 ^ (gain * (overallRate - rateAtHour))`, within
`minFactor` and `maxFactor`. It is relative to the overall rate: how
talkative she is in general belongs to
[Temperament](#temperament-learning-how-readily-to-speak).

### Affect (mood between turns)

`Emotion` is a display label picked per message, and an episode's `valence` is
affect attached to one memory. Neither persists, so nothing carries an
affective state *between* turns — a rough exchange does not colour the next one.

```ts
import { applyEvent, createMood, decayMood, moodDescriptor } from '@proj-airi/cognitive-airicog/affect'

let mood = createMood(Date.now()) // starts at temperament, not at zero
mood = applyEvent(mood, { valence: -0.9 }, Date.now()) // someone was rude

moodDescriptor(mood) // => 'distressed'
moodDescriptor(decayMood(mood, Date.now() + 60_000)) // => 'bored'
moodDescriptor(decayMood(mood, Date.now() + 3_600_000)) // => 'neutral'
```

Valence and arousal are separate axes rather than a list of named feelings,
because mood has to be blended and decayed: "slightly less angry than a minute
ago" is arithmetic on an axis, not a step between labels. Mood returns to a
configured baseline rather than to zero — the baseline is temperament, which is
what separates a cheerful character from a gloomy one given the same day.

Arousal settles faster than valence on purpose: being startled wears off long
before being upset does, which is why the example above passes through `bored`
on its way back to `neutral`. `applyEvent` decays to the current instant before
applying, so events arriving minutes apart do not compound as if simultaneous.

`moodDescriptor` names the circumplex quadrant, with a dead zone around the
centre — most of the time the honest answer is that nothing shows, and a display
layer that switches expression on every small drift looks twitchy.

#### Opinions (how she feels about a subject)

Mood settles back within minutes. An opinion forms from the feelings she had
each time a subject came up, and it stays:

```ts
import { heldOpinions, noteFeeling } from '@proj-airi/cognitive-airicog/affect'

let opinions = noteFeeling([], 'minecraft', 0.8, Date.now())
opinions = noteFeeling(opinions, 'minecraft', 0.9, Date.now())
opinions = noteFeeling(opinions, 'minecraft', 0.7, Date.now())

console.info(heldOpinions(opinions)) // [{ subject: 'minecraft', attitude: ~0.5, confidence: ~0.63 }]
```

Each feeling moves the attitude `learningRate` of the way toward it, so one
bad talk does not undo many good ones. A subject met once has no opinion.

#### Attunement (the usual mood of the other party)

Mood is how she feels. Attunement is about how the other party feels, over
days. A caller reads the feeling of each of their messages, for example with a
model, and gives it as a valence:

```ts
import { asInitiativeMoodShift, createMoodBaseline, moodShift, noteUserValence } from '@proj-airi/cognitive-airicog/affect'

let baseline = createMoodBaseline()
// The caller counts days, for example local calendar days.
for (let day = 1; day <= 10; day += 1) {
  for (const valence of [0.45, 0, 0, 0.8])
    baseline = noteUserValence(baseline, valence, day)
}
for (const valence of [-0.7, -0.7, 0, -0.35])
  baseline = noteUserValence(baseline, valence, 11)

console.info(moodShift(baseline, 11).direction) // 'lower'
console.info(asInitiativeMoodShift(baseline, 11)) // { direction: 'lower', strength: ~0.58 }
```

Each day has a mean valence. Over days there is a usual one, with a usual
spread. The distance of today from the usual is counted in spreads, and the
strength of a shift is `tanh(distance / shiftScale)` times the evidence. The
evidence is how many past days she has seen, times how many messages today
has. So one sad message is not a low day, and a low day from someone whose
days vary a lot counts for less. A lasting change becomes the new usual.

### Multi-agent orchestration

```ts
import { createOrchestrator } from '@proj-airi/cognitive-airicog/orchestration'

const orch = createOrchestrator({ maxAgents: 10 })

const agent1 = orch.createAgent('melody')
const agent2 = orch.createAgent('assistant')

// Each agent has its own AtomSpace, ECAN and PLN
agent1.atomSpace.addNode('ConceptNode', 'Song')
orch.cognitiveStep('melody')

orch.dispose()
```

`getOrCreateAgent(id, ecanConfig)` and `createAgent(id, atomSpaceConfig, ecanConfig)`
configure an agent's attention economy. stage-ui's initiative store keeps one
agent for each character card and runs a `TopicAttention` on it:

```ts
import { createTopicAttention, topicAttentionEcanConfig } from '@proj-airi/cognitive-airicog/attention'
import { createOrchestrator } from '@proj-airi/cognitive-airicog/orchestration'

const orchestrator = createOrchestrator({ enableGC: false })
const mind = createTopicAttention({}, orchestrator.getOrCreateAgent('card-id', topicAttentionEcanConfig()))
mind.notice('my cat', 0.6, Date.now())
```

### Ontogenesis (self-evolving kernels)

```ts
import {
  initializeKernel,
  runOntogenesis,
  selfGenerate,
  selfOptimize,
} from '@proj-airi/cognitive-airicog/ontogenesis'

const kernel = initializeKernel()
const offspring = selfGenerate(kernel)
const optimized = selfOptimize(offspring, 10)

// Evolve a population
const generations = runOntogenesis({
  evolution: { populationSize: 20, maxGenerations: 50 },
})
```

#### Temperament (learning how readily to speak)

`Temperament` holds an ontogenetic kernel for one character. Each time she
speaks up, `recordOutcome(answered)` updates the kernel's fitness, a running
answer rate. Then `selfOptimize` moves the mutable genes up or down. The
`curiosity` gene sets `thresholdFactor()`, which scales the initiative
threshold between `1 - range` and `1 + range`. Constraint genes never change.

```ts
import { createTemperament } from '@proj-airi/cognitive-airicog/ontogenesis'

const temperament = createTemperament()
temperament.recordOutcome(true)

const threshold = 0.25 * temperament.thresholdFactor()
const saved = temperament.snapshot() // resume later with createTemperament(saved)
console.info(threshold, saved)
```

## Development

```bash
# Typecheck
pnpm -F @proj-airi/cognitive-airicog typecheck

# Tests
pnpm -F @proj-airi/cognitive-airicog test

# Build
pnpm -F @proj-airi/cognitive-airicog build

# Run examples
pnpm -F @proj-airi/cognitive-airicog examples
```

## Package structure

```
src/
  atomspace/    AtomSpace + type definitions
  attention/    ECAN + RelevanceRealization + TopicAttention
  coplay/       GameRules, game session, tic-tac-toe
  reasoning/    PLN + TVFormulas
  orchestration/  CognitiveOrchestrator
  ontogenesis/  OntogeneticKernel + evolution + Temperament
  index.ts      Public API + createAiriCog()
  examples.ts   Runnable usage examples
```
