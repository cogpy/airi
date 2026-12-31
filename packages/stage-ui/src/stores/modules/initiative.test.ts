// @vitest-environment jsdom

import type { InitiativeChatBindings } from './initiative'

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { useInitiativeStore } from './initiative'

const MINUTE = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

/** A chat the test can speak into, standing in for the real chat store. */
function fakeChat() {
  const userHandlers: Array<(message: string) => void> = []
  const assistantHandlers: Array<(message: string) => void> = []

  const bindings: InitiativeChatBindings = {
    onUserMessage: (handler) => {
      userHandlers.push(handler)
      return () => userHandlers.splice(userHandlers.indexOf(handler), 1)
    },
    onAssistantDone: (handler) => {
      assistantHandlers.push(handler)
      return () => assistantHandlers.splice(assistantHandlers.indexOf(handler), 1)
    },
  }

  return {
    bindings,
    userSays: (message: string) => userHandlers.forEach(handler => handler(message)),
    assistantSays: (message: string) => assistantHandlers.forEach(handler => handler(message)),
    listenerCount: () => userHandlers.length + assistantHandlers.length,
  }
}

describe('initiative store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('stays quiet while the conversation is live', () => {
    const initiative = useInitiativeStore()

    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 })

    expect(initiative.poll().act).toBe(false)
  })

  it('raises a remembered subject once the conversation has gone quiet', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()

    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)

    const decision = initiative.poll(now + 10 * MINUTE)

    expect(decision.act).toBe(true)
    if (decision.act)
      expect(decision.topicAtomId).toBe('atom_minecraft')
  })

  it('has nothing to raise before anything has been remembered', () => {
    const initiative = useInitiativeStore()

    expect(initiative.poll(Date.now() + 10 * MINUTE)).toMatchObject({
      act: false,
      reason: 'no-candidates',
    })
  })

  it('does not circle straight back to what it just raised', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()

    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
    expect(initiative.poll(now + 10 * MINUTE).act).toBe(true)

    // A minute later: past the refractory gap, so only the repetition guard
    // can be holding it back.
    expect(initiative.poll(now + 11 * MINUTE).act).toBe(false)
  })

  it('comes back to a subject once enough time has passed', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()

    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
    initiative.poll(now + 10 * MINUTE)

    expect(initiative.poll(now + 120 * MINUTE).act).toBe(true)
  })

  it('does not treat raising a subject itself as evidence the subject matters', () => {
    // Rehearsing on a self-raised topic would make it stronger than whatever it
    // just beat, so it would win again the moment its novelty recovered and the
    // character would circle one subject. Reinforcement comes from the reply.
    const initiative = useInitiativeStore()
    const now = Date.now()

    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
    initiative.poll(now + 10 * MINUTE)

    expect(initiative.episodes[0].recalledAt).toBeUndefined()
  })

  it('moves on to another subject rather than repeating the first', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()

    initiative.remember({ topic: 'atom_first', salience: 0.9 }, now)
    initiative.remember({ topic: 'atom_second', salience: 0.85 }, now)

    const first = initiative.poll(now + 10 * MINUTE)
    const second = initiative.poll(now + 25 * MINUTE)

    expect(first.act && second.act).toBe(true)
    if (first.act && second.act)
      expect(second.topicAtomId).not.toBe(first.topicAtomId)
  })

  it('notifies a listener when it decides to speak', () => {
    const initiative = useInitiativeStore()
    const heard = vi.fn()
    const now = Date.now()

    initiative.onInitiative(heard)
    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
    initiative.poll(now + 10 * MINUTE)

    expect(heard).toHaveBeenCalledTimes(1)
    expect(heard.mock.calls[0][0]).toMatchObject({ act: true, topicAtomId: 'atom_minecraft' })
  })

  it('stops notifying a listener that unsubscribed', () => {
    const initiative = useInitiativeStore()
    const heard = vi.fn()
    const now = Date.now()

    initiative.onInitiative(heard)()
    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
    initiative.poll(now + 10 * MINUTE)

    expect(heard).not.toHaveBeenCalled()
  })

  it('speaks on its own once started, without anyone polling it', () => {
    const initiative = useInitiativeStore()
    const heard = vi.fn()

    initiative.configure({ enabled: true })
    initiative.onInitiative(heard)
    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 })
    initiative.start(1000)

    // The lull has to actually pass on the clock the decision reads.
    vi.advanceTimersByTime(10 * MINUTE)

    expect(heard).toHaveBeenCalled()
    initiative.stop()
  })

  it('goes quiet again when stopped', () => {
    const initiative = useInitiativeStore()
    const heard = vi.fn()

    initiative.configure({ enabled: true })
    initiative.onInitiative(heard)
    initiative.remember({ topic: 'atom_minecraft', salience: 0.9 })
    initiative.start(1000)
    initiative.stop()

    vi.advanceTimersByTime(10 * MINUTE)

    expect(heard).not.toHaveBeenCalled()
    expect(initiative.running).toBe(false)
  })

  describe('the card switch', () => {
    it('stays off unless a card turns it on', () => {
      const initiative = useInitiativeStore()

      expect(initiative.isEnabled()).toBe(false)
    })

    it('does not start on a card that leaves it off', () => {
      // A host may call start() unconditionally; a silent card must still mean
      // a character that only answers.
      const initiative = useInitiativeStore()
      const heard = vi.fn()

      initiative.onInitiative(heard)
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 })
      initiative.start(1000)

      vi.advanceTimersByTime(10 * MINUTE)

      expect(initiative.running).toBe(false)
      expect(heard).not.toHaveBeenCalled()
    })

    it('honours a threshold the card raised', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, threshold: 0.99 })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.5 }, now)

      expect(initiative.poll(now + 10 * MINUTE).act).toBe(false)
    })

    it('honours a refractory gap the card lengthened', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, refractorySeconds: 3600 })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      expect(initiative.poll(now + 10 * MINUTE).act).toBe(true)

      // Novelty has long recovered; only the card's hour-long gap holds it.
      expect(initiative.poll(now + 50 * MINUTE)).toMatchObject({ reason: 'refractory' })
    })
  })

  it('lets go of what has faded past holding', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()

    initiative.remember({ topic: 'atom_passing_remark' }, now)
    initiative.forget(now + 365 * DAY)

    expect(initiative.episodes).toHaveLength(0)
  })

  it('associates subjects that came up together', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()

    initiative.remember({ topic: 'my cat' }, now)
    initiative.remember({ topic: 'the vet' }, now + MINUTE)
    initiative.remember({ topic: 'tax forms' }, now + 30 * MINUTE)

    expect(initiative.associationsOf('my cat').map(association => association.topic)).toEqual(['the vet'])
  })

  it('can raise a subject the attention focus still holds after its episode is forgotten', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()
    initiative.remember({ topic: 'my cat' }, now)

    initiative.forget(now + 365 * DAY)
    const decision = initiative.poll(now + 365 * DAY)

    expect(initiative.episodes).toHaveLength(0)
    expect(decision).toMatchObject({ act: true, topicAtomId: 'my cat' })
  })

  it('keeps each character\'s memory and mind apart, and brings it back', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()
    initiative.useCharacter('card-a')
    initiative.remember({ topic: 'my cat' }, now)
    initiative.remember({ topic: 'the vet' }, now + MINUTE)

    initiative.useCharacter('card-b')

    expect(initiative.episodes).toEqual([])
    expect(initiative.associationsOf('my cat')).toEqual([])
    expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: false, reason: 'no-candidates' })

    initiative.useCharacter('card-a')

    expect(initiative.episodes.map(episode => episode.atomId)).toEqual(['my cat', 'the vet'])
    expect(initiative.associationsOf('my cat').map(association => association.topic)).toEqual(['the vet'])
  })

  // ROOT CAUSE:
  //
  // A remark from a background session of another card went to the active
  // card's memory, so the active character could raise it in a lull.
  //
  // We fixed this by passing the session's character with each remark.
  it('keeps a remark from another card\'s session out of the active character\'s memory', () => {
    const initiative = useInitiativeStore()
    const now = Date.now()
    initiative.useCharacter('card-a')

    initiative.remember({ topic: 'chess openings', characterId: 'card-b' }, now)

    expect(initiative.episodes).toEqual([])
    expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: false, reason: 'no-candidates' })
    expect(initiative.episodesOf('card-b').map(episode => episode.atomId)).toEqual(['chess openings'])

    initiative.useCharacter('card-b')

    expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: true, topicAtomId: 'chess openings' })
  })

  it('counts only a turn in the active character\'s session as an answer to her', () => {
    const initiative = useInitiativeStore()
    initiative.configure({ enabled: true, adapt: true })
    initiative.useCharacter('card-a')
    const now = Date.now()
    initiative.remember({ topic: 'my cat', salience: 0.9 }, now)
    expect(initiative.poll(now + 10 * MINUTE).act).toBe(true)

    initiative.noteUserTurn(now + 10 * MINUTE + 30_000, 'card-b')
    expect(initiative.learnedTemperament).toBeUndefined()

    initiative.noteUserTurn(now + 10 * MINUTE + 40_000, 'card-a')
    expect(initiative.learnedTemperament?.answerRate).toBeGreaterThan(0.5)
  })

  describe('a card that adapts', () => {
    function speakUp(initiative: ReturnType<typeof useInitiativeStore>, at: number) {
      initiative.remember({ topic: `subject at ${at}`, salience: 0.9 }, at)
      const decision = initiative.poll(at + 10 * MINUTE)
      expect(decision.act).toBe(true)
      return at + 10 * MINUTE
    }

    it('speaks up more readily after people answer her', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, adapt: true })
      let now = Date.now()

      for (let round = 0; round < 5; round++) {
        const spokeAt = speakUp(initiative, now)
        initiative.noteUserTurn(spokeAt + 30_000)
        now = spokeAt + 60 * MINUTE
      }

      expect(initiative.learnedTemperament?.answerRate).toBeGreaterThan(0.5)
      expect(initiative.learnedTemperament?.thresholdFactor).toBeLessThan(1)
    })

    it('grows quieter after people ignore her', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, adapt: true })
      let now = Date.now()

      for (let round = 0; round < 5; round++) {
        const spokeAt = speakUp(initiative, now)
        // The next poll after the answer window settles her turn as ignored.
        initiative.poll(spokeAt + 3 * MINUTE)
        now = spokeAt + 60 * MINUTE
      }

      expect(initiative.learnedTemperament?.answerRate).toBeLessThan(0.5)
      expect(initiative.learnedTemperament?.thresholdFactor).toBeGreaterThan(1)
    })

    it('learns nothing when the card does not adapt', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true })
      const spokeAt = speakUp(initiative, Date.now())

      initiative.noteUserTurn(spokeAt + 30_000)

      expect(initiative.learnedTemperament).toBeUndefined()
    })

    it('keeps what it learned across a restart, for that card only', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, adapt: true })
      first.useCharacter('card-a')
      const spokeAt = speakUp(first, Date.now())
      first.noteUserTurn(spokeAt + 30_000)
      const learned = first.learnedTemperament
      expect(learned).toBeDefined()
      // Local storage is written on the next tick.
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.learnedTemperamentOf('card-a')).toEqual(learned)
      expect(restarted.learnedTemperamentOf('card-b')).toBeUndefined()
    })
  })

  describe('a card with mood, musing, chance, and follow-ups', () => {
    it('brings up a subject of her own after a long lull with nothing on her mind', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, muse: true })
      initiative.noteInteraction(now)

      expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: true, kind: 'musing' })
    })

    it('does not muse when the card leaves musing off', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true })
      initiative.noteInteraction(now)

      expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: false, reason: 'no-candidates' })
    })

    it('does not muse again straight after a musing', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, muse: true })
      initiative.noteInteraction(now)
      initiative.poll(now + 10 * MINUTE)

      expect(initiative.poll(now + 11 * MINUTE).act).toBe(false)
    })

    it('follows up once when nobody answers what she raised', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, followUp: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      const raisedAt = now + 10 * MINUTE
      initiative.poll(raisedAt)

      expect(initiative.poll(raisedAt + 90_000)).toMatchObject({ act: true, kind: 'follow-up', topicAtomId: 'atom_minecraft' })
      expect(initiative.poll(raisedAt + 3 * MINUTE).act).toBe(false)
    })

    it('does not follow up after the user answers', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, followUp: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      const raisedAt = now + 10 * MINUTE
      initiative.poll(raisedAt)
      initiative.noteUserTurn(raisedAt + 10_000)

      expect(initiative.poll(raisedAt + 90_000).act).toBe(false)
    })

    it('does not follow up when the card leaves follow-ups off', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      const raisedAt = now + 10 * MINUTE
      initiative.poll(raisedAt)

      expect(initiative.poll(raisedAt + 90_000).act).toBe(false)
    })

    it('reads her arousal as tempo only when the card asks for it', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.useMoodSource(() => 1)
      initiative.configure({ enabled: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: true, tempo: 1 })

      initiative.configure({ enabled: true, moodTempo: true })
      initiative.remember({ topic: 'atom_redstone', salience: 0.9 }, now + 10 * MINUTE)
      const decision = initiative.poll(now + 20 * MINUTE)

      expect(decision.act).toBe(true)
      if (decision.act)
        expect(decision.tempo).toBeCloseTo(2)
    })

    it('leaves the moment to chance when the card is spontaneous', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, spontaneous: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)

      // The first poll covers no time yet, so no draw can fire.
      expect(initiative.poll(now + 10 * MINUTE, 0)).toMatchObject({ act: false, reason: 'not-yet' })
      // A draw at the top of the range does not fire either.
      expect(initiative.poll(now + 10 * MINUTE + 5000, 0.999999)).toMatchObject({ act: false, reason: 'not-yet' })
      expect(initiative.poll(now + 10 * MINUTE + 10_000, 0)).toMatchObject({ act: true, kind: 'topic' })
    })
  })

  describe('what happens to her remarks', () => {
    it('reports a remark that the user answered', () => {
      const initiative = useInitiativeStore()
      const heard = vi.fn()
      const now = Date.now()

      initiative.onOutcome(heard)
      initiative.configure({ enabled: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      initiative.poll(now + 10 * MINUTE)
      initiative.noteUserTurn(now + 10 * MINUTE + 30_000)

      expect(heard).toHaveBeenCalledExactlyOnceWith('answered')
    })

    it('reports a remark that nobody answered', () => {
      const initiative = useInitiativeStore()
      const heard = vi.fn()
      const now = Date.now()

      initiative.onOutcome(heard)
      initiative.configure({ enabled: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      initiative.poll(now + 10 * MINUTE)
      initiative.poll(now + 13 * MINUTE)

      expect(heard).toHaveBeenCalledExactlyOnceWith('ignored')
    })

    it('stops reporting to a listener that unsubscribed', () => {
      const initiative = useInitiativeStore()
      const heard = vi.fn()
      const now = Date.now()

      initiative.onOutcome(heard)()
      initiative.configure({ enabled: true })
      initiative.remember({ topic: 'atom_minecraft', salience: 0.9 }, now)
      initiative.poll(now + 10 * MINUTE)
      initiative.noteUserTurn(now + 10 * MINUTE + 30_000)

      expect(heard).not.toHaveBeenCalled()
    })
  })

  describe('a card that keeps memory', () => {
    it('brings back what she remembered in the next session', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, keepMemory: true })
      first.remember({ topic: 'atom_minecraft', salience: 0.9 })
      // Local storage is written on the next tick.
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      expect(restarted.episodes).toHaveLength(0)
      restarted.configure({ enabled: true, keepMemory: true })

      expect(restarted.episodes.map(episode => episode.atomId)).toEqual(['atom_minecraft'])
    })

    it('restores the same memory only once', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, keepMemory: true })
      first.remember({ topic: 'atom_minecraft', salience: 0.9 })
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.configure({ enabled: true, keepMemory: true })
      restarted.configure({ enabled: true, keepMemory: true, muse: true })

      expect(restarted.episodes).toHaveLength(1)
    })

    it('keeps nothing for a card that does not ask', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true })
      first.remember({ topic: 'atom_minecraft', salience: 0.9 })
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.configure({ enabled: true, keepMemory: true })

      expect(restarted.episodes).toHaveLength(0)
    })

    it('keeps each character\'s memory apart', async () => {
      const first = useInitiativeStore()
      first.useCharacter('card-a')
      first.configure({ enabled: true, keepMemory: true })
      first.remember({ topic: 'atom_minecraft', salience: 0.9 })
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.useCharacter('card-b')
      restarted.configure({ enabled: true, keepMemory: true })

      expect(restarted.episodes).toHaveLength(0)
    })

    it('deletes what she kept when asked', async () => {
      const first = useInitiativeStore()
      first.useCharacter('card-a')
      first.configure({ enabled: true, keepMemory: true })
      first.remember({ topic: 'atom_minecraft', salience: 0.9 })
      first.dropKeptMemory('card-a')
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.useCharacter('card-a')
      restarted.configure({ enabled: true, keepMemory: true })

      expect(restarted.episodes).toHaveLength(0)
    })

    it('ignores kept data that is not in the stored form', () => {
      localStorage.setItem('settings/initiative/memories', JSON.stringify({ default: { episodes: [{ id: 7 }] } }))
      const initiative = useInitiativeStore()

      initiative.configure({ enabled: true, keepMemory: true })

      expect(initiative.episodes).toHaveLength(0)
    })
  })

  describe('a card that greets on return', () => {
    it('greets the user who comes back after a long absence, once', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, greetOnReturn: true })
      initiative.noteReturn(3 * HOUR, now)

      expect(initiative.poll(now + 5000)).toMatchObject({ act: true, kind: 'reunion', awayMs: 3 * HOUR })
      expect(initiative.poll(now + 40_000).act).toBe(false)
    })

    it('offers the subject she holds most firmly', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, greetOnReturn: true })
      initiative.recordEpisode({ topic: 'atom_minecraft', salience: 0.9 }, now)
      initiative.noteInteraction(now)
      initiative.noteReturn(3 * HOUR, now)

      expect(initiative.poll(now + 5000)).toMatchObject({ act: true, kind: 'reunion', topicAtomId: 'atom_minecraft' })
    })

    it('does not greet when the user speaks first', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, greetOnReturn: true })
      initiative.noteReturn(3 * HOUR, now)
      initiative.noteUserTurn(now + 1000)

      expect(initiative.poll(now + 5000).act).toBe(false)
    })

    it('does not treat a short gap as an absence', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, greetOnReturn: true })
      initiative.noteReturn(MINUTE, now)

      expect(initiative.poll(now + 5000).act).toBe(false)
    })

    it('does not treat a settings change as a return', async () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, greetOnReturn: true })
      initiative.noteUserTurn(Date.now())
      await nextTick()

      // The user stays, says nothing for an hour, and then changes a setting.
      vi.setSystemTime(Date.now() + HOUR)
      initiative.configure({ enabled: true, greetOnReturn: true, muse: false })

      expect(initiative.poll(Date.now() + 5000).act).toBe(false)
    })

    it('does not greet for a card that does not ask', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true })
      initiative.noteReturn(3 * HOUR, now)

      expect(initiative.poll(now + 5000).act).toBe(false)
    })

    it('greets at the start of a session that follows an absence', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, greetOnReturn: true })
      first.noteUserTurn(Date.now())
      await nextTick()

      vi.setSystemTime(Date.now() + 3 * HOUR)
      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.configure({ enabled: true, greetOnReturn: true })

      expect(restarted.poll(Date.now() + 5000)).toMatchObject({ act: true, kind: 'reunion' })
    })

    it('does not greet again when the card is configured again', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, greetOnReturn: true })
      first.noteUserTurn(Date.now())
      await nextTick()

      vi.setSystemTime(Date.now() + 3 * HOUR)
      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.configure({ enabled: true, greetOnReturn: true })
      restarted.poll(Date.now() + 5000)
      restarted.configure({ enabled: true, greetOnReturn: true, muse: true })

      expect(restarted.poll(Date.now() + 40_000).act).toBe(false)
    })
  })

  describe('a card that remembers plans', () => {
    it('asks how a plan went once it is over, and only once', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, anticipate: true })
      initiative.notePlan({ what: 'job interview', hoursFromNow: 20 }, now)

      // Still ahead: a lull gives her nothing to ask about.
      initiative.noteInteraction(now + 10 * HOUR)
      expect(initiative.poll(now + 10 * HOUR + 10 * MINUTE).act).toBe(false)

      initiative.noteInteraction(now + 22 * HOUR)
      expect(initiative.poll(now + 22 * HOUR + 10 * MINUTE)).toMatchObject({ act: true, kind: 'check-in', what: 'job interview' })
      expect(initiative.plansOf()).toEqual([])
    })

    it('does not ask for a card that does not ask for it', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true })
      initiative.notePlan({ what: 'job interview', hoursFromNow: 20 }, now)
      initiative.noteInteraction(now + 22 * HOUR)

      expect(initiative.poll(now + 22 * HOUR + 10 * MINUTE).act).toBe(false)
    })

    it('lets a later mention of a plan correct its time', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.notePlan({ what: 'exam', hoursFromNow: 20 }, now)
      initiative.notePlan({ what: 'Exam', hoursFromNow: 30 }, now + 1000)

      expect(initiative.plansOf()).toHaveLength(1)
      expect(initiative.plansOf()[0]?.dueAt).toBe(now + 1000 + 30 * HOUR)
    })

    it('skips a plan that is not ahead', () => {
      const initiative = useInitiativeStore()

      initiative.notePlan({ what: 'exam', hoursFromNow: -2 })

      expect(initiative.plansOf()).toEqual([])
    })

    it('keeps a plan for the character it was told to', () => {
      const initiative = useInitiativeStore()

      initiative.notePlan({ what: 'exam', hoursFromNow: 20, characterId: 'card-b' })

      expect(initiative.plansOf()).toEqual([])
      expect(initiative.plansOf('card-b')).toHaveLength(1)
    })

    it('keeps plans for the next session', async () => {
      const first = useInitiativeStore()
      first.notePlan({ what: 'exam', hoursFromNow: 20 })
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.plansOf().map(plan => plan.what)).toEqual(['exam'])
    })

    it('lets go of a plan once asking about it is stale', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.notePlan({ what: 'exam', hoursFromNow: 1 }, now)
      initiative.forget(now + 30 * DAY)

      expect(initiative.plansOf()).toEqual([])
    })
  })

  describe('a card that suggests activities', () => {
    it('suggests one after a long lull, while one is on offer', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, suggestActivities: true })
      initiative.useActivitySource(() => ['Tic-tac-toe'])
      initiative.noteInteraction(now)

      expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: true, kind: 'activity', activity: 'Tic-tac-toe' })
      // She does not suggest again straight away.
      expect(initiative.poll(now + 11 * MINUTE).act).toBe(false)
    })

    it('suggests nothing while nothing is on offer', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, suggestActivities: true })
      initiative.useActivitySource(() => [])
      initiative.noteInteraction(now)

      expect(initiative.poll(now + 10 * MINUTE)).toMatchObject({ act: false, reason: 'no-candidates' })
    })

    it('suggests nothing for a card that does not ask', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true })
      initiative.useActivitySource(() => ['Tic-tac-toe'])
      initiative.noteInteraction(now)

      expect(initiative.poll(now + 10 * MINUTE).act).toBe(false)
    })
  })

  describe('a card that learns the routine', () => {
    /** Local time on day `day` of January 2026. */
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()

    /** Six evenings: the user comes at 19:00 and leaves at 23:00. */
    function learnEvenings(initiative: ReturnType<typeof useInitiativeStore>) {
      for (let day = 2; day <= 7; day++)
        initiative.noteReturn(at(day, 19) - at(day - 1, 23), at(day, 19))
    }

    it('notices an early and a late return', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, learnRoutine: true })
      learnEvenings(initiative)

      initiative.noteReturn(at(8, 14) - at(7, 23), at(8, 14))
      expect(initiative.arrivalOfReturn()).toMatchObject({ kind: 'early' })

      initiative.noteReturn(at(9, 23, 30) - at(8, 23), at(9, 23, 30))
      expect(initiative.arrivalOfReturn()).toMatchObject({ kind: 'late' })
    })

    it('learns nothing from a short break', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, learnRoutine: true })

      initiative.noteReturn(30 * MINUTE, at(2, 19))

      expect(initiative.routineOf().arrivals.weight).toBe(0)
    })

    it('learns nothing for a card that does not ask', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true })
      learnEvenings(initiative)

      expect(initiative.routineOf().arrivals.weight).toBe(0)
      expect(initiative.arrivalOfReturn()).toBeUndefined()
    })

    it('keeps the routine for the next session', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, learnRoutine: true })
      learnEvenings(first)
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.routineOf().arrivals.weight).toBeGreaterThan(4)
    })

    it('remarks on the late hour in a lull, once a night', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, learnRoutine: true })
      learnEvenings(initiative)

      const midnight = at(8, 0)
      initiative.noteInteraction(midnight - 5 * MINUTE)
      expect(initiative.poll(midnight)).toMatchObject({ act: true, kind: 'late-night' })

      initiative.noteInteraction(midnight + 30 * MINUTE)
      expect(initiative.poll(midnight + 40 * MINUTE).act).toBe(false)
    })

    it('stays quiet about the hour in the afternoon', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, learnRoutine: true })
      learnEvenings(initiative)

      initiative.noteInteraction(at(8, 15) - 5 * MINUTE)

      expect(initiative.poll(at(8, 15)).act).toBe(false)
    })
  })

  describe('callbacks', () => {
    it('brings back an older memory that shares words with a message, then rests it', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()
      initiative.recordEpisode({ topic: 'my cat learned to open doors' }, now - DAY)

      expect(initiative.recallFor('my cat is asleep', undefined, now).map(entry => entry.episode.atomId)).toEqual(['my cat learned to open doors'])
      // The same memory does not come back on the next message.
      expect(initiative.recallFor('my cat again', undefined, now + MINUTE)).toEqual([])
      expect(initiative.recallFor('my cat again', undefined, now + 40 * MINUTE)).toHaveLength(1)
    })

    it('rehearses a memory that came back', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()
      initiative.recordEpisode({ topic: 'my cat learned to open doors' }, now - DAY)

      initiative.recallFor('my cat is asleep', undefined, now)

      expect(initiative.episodes[0]?.recalledAt).toEqual([now])
    })

    it('reads the memory of the character it is asked for', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()
      initiative.recordEpisode({ topic: 'my cat learned to open doors', characterId: 'card-b' }, now - DAY)

      expect(initiative.recallFor('my cat is asleep', undefined, now)).toEqual([])
      expect(initiative.recallFor('my cat is asleep', 'card-b', now)).toHaveLength(1)
    })
  })

  describe('opinions', () => {
    it('forms an opinion from repeated feelings and keeps it', async () => {
      const first = useInitiativeStore()
      for (let index = 0; index < 4; index++)
        first.noteFeeling({ subject: 'minecraft', valence: 0.9, characterId: 'card-a' })
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.opinionsOf('card-a')).toMatchObject([{ subject: 'minecraft' }])
      expect(restarted.opinionsOf('card-b')).toEqual([])
    })

    it('holds no opinion of a subject met once', () => {
      const initiative = useInitiativeStore()

      initiative.noteFeeling({ subject: 'minecraft', valence: 0.9 })

      expect(initiative.opinionsOf()).toEqual([])
    })

    it('ignores stored opinions that are not in the stored form', () => {
      localStorage.setItem('settings/initiative/opinions', JSON.stringify({ default: [{ subject: 3 }] }))
      const initiative = useInitiativeStore()

      expect(initiative.opinionsOf()).toEqual([])
    })
  })

  describe('a card that looks forward to plans', () => {
    it('mentions a plan shortly before it starts, once, and still asks how it went', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, anticipate: true, lookForward: true })
      initiative.notePlan({ what: 'job interview', hoursFromNow: 20 }, now)

      // Far ahead: a lull gives her nothing to mention yet.
      initiative.noteInteraction(now + 2 * HOUR)
      expect(initiative.poll(now + 2 * HOUR + 10 * MINUTE).act).toBe(false)

      initiative.noteInteraction(now + 19 * HOUR)
      expect(initiative.poll(now + 19 * HOUR + 10 * MINUTE)).toMatchObject({ act: true, kind: 'send-off', what: 'job interview' })
      expect(initiative.plansOf()[0]?.sentOffAt).toBe(now + 19 * HOUR + 10 * MINUTE)
      // She mentions it once.
      expect(initiative.poll(now + 19 * HOUR + 30 * MINUTE).act).toBe(false)

      initiative.noteInteraction(now + 22 * HOUR)
      expect(initiative.poll(now + 22 * HOUR + 10 * MINUTE)).toMatchObject({ act: true, kind: 'check-in', what: 'job interview' })
    })

    it('does not wait for an answer to a send-off', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()
      const outcomes: string[] = []
      initiative.onOutcome(outcome => outcomes.push(outcome))

      initiative.configure({ enabled: true, anticipate: true, lookForward: true, followUp: true })
      initiative.notePlan({ what: 'job interview', hoursFromNow: 20 }, now)
      initiative.noteInteraction(now + 19 * HOUR)
      initiative.poll(now + 19 * HOUR + 10 * MINUTE)

      // The user left for the interview. She is not ignored, and she does not follow up.
      expect(initiative.poll(now + 19 * HOUR + 20 * MINUTE).act).toBe(false)
      expect(outcomes).toEqual([])
    })

    it('does not mention it for a card that does not ask for it', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, anticipate: true })
      initiative.notePlan({ what: 'job interview', hoursFromNow: 20 }, now)
      initiative.noteInteraction(now + 19 * HOUR)

      expect(initiative.poll(now + 19 * HOUR + 10 * MINUTE).act).toBe(false)
    })

    /** Local time on day `day` of January 2026. */
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()

    /**
     * A store that learned six evenings, 19:00 to 23:00, and was then told
     * about a dentist the next morning and a concert days later. It is
     * midnight, past the usual time to leave.
     */
    function atMidnightWithPlans(settings: Parameters<ReturnType<typeof useInitiativeStore>['configure']>[0]) {
      const initiative = useInitiativeStore()
      initiative.configure(settings)
      for (let day = 2; day <= 7; day++)
        initiative.noteReturn(at(day, 19) - at(day - 1, 23), at(day, 19))
      initiative.notePlan({ what: 'dentist', hoursFromNow: 12 }, at(7, 21))
      initiative.notePlan({ what: 'concert', hoursFromNow: 60 }, at(7, 21))
      initiative.noteInteraction(at(8, 0) - 5 * MINUTE)
      return initiative
    }

    it('offers the next plan at a good night, and counts that as her send-off', () => {
      const initiative = atMidnightWithPlans({ enabled: true, learnRoutine: true, anticipate: true, lookForward: true })

      expect(initiative.poll(at(8, 0))).toMatchObject({ act: true, kind: 'late-night' })
      // The concert is more than a day ahead.
      expect(initiative.planOfGoodNight()).toEqual({ what: 'dentist', dueInMs: 9 * HOUR })
      expect(initiative.plansOf().map(plan => plan.sentOffAt)).toEqual([at(8, 0), undefined])
    })

    it('offers no plan at a good night without the setting', () => {
      const initiative = atMidnightWithPlans({ enabled: true, learnRoutine: true, anticipate: true })

      expect(initiative.poll(at(8, 0))).toMatchObject({ act: true, kind: 'late-night' })
      expect(initiative.planOfGoodNight()).toBeUndefined()
      expect(initiative.plansOf().map(plan => plan.sentOffAt)).toEqual([undefined, undefined])
    })
  })

  describe('a card that learns the usual subjects', () => {
    /** Local time on day `day` of January 2026. */
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()

    /** Ten evenings on which the user talked about work and about the cat. */
    function learnSubjects(initiative: ReturnType<typeof useInitiativeStore>) {
      for (let day = 2; day <= 11; day++) {
        initiative.noteSubject({ subject: 'work' }, at(day, 20))
        initiative.noteSubject({ subject: 'the cat' }, at(day, 20, 5))
      }
    }

    it('is surprised by a subject the user does not usually bring up', () => {
      const initiative = useInitiativeStore()
      learnSubjects(initiative)

      expect(initiative.noteSubject({ subject: 'work' }, at(12, 20))).toBe(0)
      const surprise = initiative.noteSubject({ subject: 'chess' }, at(12, 20, 5))

      expect(surprise).toBeGreaterThan(0.5)
      expect(initiative.surpriseOf('chess')).toBe(surprise)
      expect(initiative.surpriseOf('work')).toBe(0)
    })

    it('is not surprised before she knows the user', () => {
      const initiative = useInitiativeStore()

      initiative.noteSubject({ subject: 'work' }, at(2, 20))

      expect(initiative.noteSubject({ subject: 'chess' }, at(3, 20))).toBeLessThan(0.25)
      expect(initiative.surpriseOf('chess')).toBe(0)
    })

    it('asks about a usual subject that has not come up, once a day', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, expectSubjects: true })
      learnSubjects(initiative)

      initiative.noteSubject({ subject: 'the cat' }, at(12, 20))
      initiative.noteSubject({ subject: 'dinner' }, at(12, 20, 1))
      initiative.noteInteraction(at(12, 20, 1))
      expect(initiative.poll(at(12, 20, 11))).toMatchObject({ act: true, kind: 'expected', topicAtomId: 'work' })

      // An hour later the subject is fresh again, but she asked today.
      initiative.noteInteraction(at(12, 21, 30))
      expect(initiative.poll(at(12, 21, 40)).act).toBe(false)

      initiative.noteSubject({ subject: 'the cat' }, at(13, 20))
      initiative.noteSubject({ subject: 'dinner' }, at(13, 20, 1))
      initiative.noteInteraction(at(13, 20, 1))
      expect(initiative.poll(at(13, 20, 11))).toMatchObject({ act: true, kind: 'expected', topicAtomId: 'work' })
    })

    it('finds nothing missing before the user said anything today', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, expectSubjects: true })
      learnSubjects(initiative)

      initiative.noteInteraction(at(12, 20))

      expect(initiative.poll(at(12, 20, 10)).act).toBe(false)
    })

    it('does not ask for a card that does not ask for it', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true })
      learnSubjects(initiative)

      initiative.noteSubject({ subject: 'the cat' }, at(12, 20))
      initiative.noteSubject({ subject: 'dinner' }, at(12, 20, 1))
      initiative.noteInteraction(at(12, 20, 1))

      expect(initiative.poll(at(12, 20, 11)).act).toBe(false)
    })

    it('counts a talk that runs past midnight as one day', () => {
      const initiative = useInitiativeStore()

      initiative.noteSubject({ subject: 'work' }, at(2, 23))
      initiative.noteSubject({ subject: 'the cat' }, at(3, 1))
      expect(initiative.subjectHabitsOf().days).toBe(1)

      initiative.noteSubject({ subject: 'work' }, at(3, 20))
      expect(initiative.subjectHabitsOf().days).toBeGreaterThan(1)
    })

    it('keeps the habits for the next session, for each character apart', async () => {
      const first = useInitiativeStore()
      learnSubjects(first)
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.subjectHabitsOf().days).toBeGreaterThan(5)
      expect(restarted.subjectHabitsOf('card-b').days).toBe(0)
    })

    it('ignores stored habits that are not in the stored form', () => {
      localStorage.setItem('settings/initiative/subject-habits', JSON.stringify({ default: { days: 'many' } }))
      const initiative = useInitiativeStore()

      expect(initiative.subjectHabitsOf()).toEqual({ days: 0, novelty: 1, subjects: [] })
    })
  })

  describe('a card that forms intentions', () => {
    it('acts on an intention in a later lull, once', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, intend: true })
      initiative.recordIntentions(['I want to ask about their sister.'], now)

      // Just formed: she does not say it in the same breath.
      initiative.noteInteraction(now)
      expect(initiative.poll(now + MINUTE).act).toBe(false)

      initiative.noteInteraction(now + 20 * MINUTE)
      expect(initiative.poll(now + 30 * MINUTE)).toMatchObject({ act: true, kind: 'intention', what: 'I want to ask about their sister.' })
      expect(initiative.intentionsOf()).toEqual([])
    })

    it('does not act on one for a card that does not ask for it', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true })
      initiative.recordIntentions(['I want to ask about their sister.'], now)
      initiative.noteInteraction(now + 20 * MINUTE)

      expect(initiative.poll(now + 30 * MINUTE).act).toBe(false)
    })

    it('keeps an intention for the character it belongs to', () => {
      const initiative = useInitiativeStore()

      initiative.recordIntentions(['I want to ask about their sister.'], Date.now(), 'card-b')

      expect(initiative.intentionsOf()).toEqual([])
      expect(initiative.intentionsOf('card-b')).toHaveLength(1)
    })

    it('keeps intentions for the next session, for a card that keeps memory', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, intend: true, keepMemory: true })
      first.recordIntentions(['I want to ask about their sister.'], Date.now())
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.configure({ enabled: true, intend: true, keepMemory: true })

      expect(restarted.intentionsOf().map(intention => intention.what)).toEqual(['I want to ask about their sister.'])
    })

    it('holds intentions for the session only, for a card that keeps no memory', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, intend: true })
      first.recordIntentions(['I want to ask about their sister.'], Date.now())
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()
      restarted.configure({ enabled: true, intend: true })

      expect(restarted.intentionsOf()).toEqual([])
    })

    it('lets go of an intention that faded', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.recordIntentions(['I want to ask about their sister.'], now)
      initiative.forget(now + 30 * DAY)

      expect(initiative.intentionsOf()).toEqual([])
    })
  })

  describe('a card that leads or follows', () => {
    const LONG = 'So today the whole team got pulled into a meeting about the migration, and nobody had read the plan.'

    /** A store whose user answered briefly twice, with a subject on her mind from `now`. */
    function afterBriefAnswers(settings: Parameters<ReturnType<typeof useInitiativeStore>['configure']>[0], now: number) {
      setActivePinia(createPinia())
      const initiative = useInitiativeStore()
      initiative.configure(settings)
      initiative.remember({ topic: 'the trip', salience: 0.6 }, now)
      initiative.noteTurnEffort({ speaker: 'other', text: 'ok' })
      initiative.noteTurnEffort({ speaker: 'self', text: 'That sounds like a lot to take in at once.' })
      initiative.noteTurnEffort({ speaker: 'other', text: 'yeah' })
      return initiative
    }

    it('leads once the user keeps answering briefly', () => {
      const initiative = useInitiativeStore()

      expect(initiative.noteTurnEffort({ speaker: 'other', text: 'ok' }).stance).toBe('balanced')
      initiative.noteTurnEffort({ speaker: 'self', text: 'That sounds like a lot to take in at once.' })

      expect(initiative.noteTurnEffort({ speaker: 'other', text: 'yeah' }).stance).toBe('lead')
      expect(initiative.stanceOf().stance).toBe('lead')
    })

    it('follows while the user drives', () => {
      const initiative = useInitiativeStore()

      initiative.noteTurnEffort({ speaker: 'other', text: LONG })
      initiative.noteTurnEffort({ speaker: 'other', text: LONG })

      expect(initiative.stanceOf().stance).toBe('follow')
    })

    it('speaks up sooner while she leads', () => {
      const now = Date.now()

      // After 20 seconds the silence does not press enough at her usual pace.
      expect(afterBriefAnswers({ enabled: true }, now).poll(now + 20_000).act).toBe(false)
      expect(afterBriefAnswers({ enabled: true, leadOrFollow: true }, now).poll(now + 20_000)).toMatchObject({ act: true, kind: 'topic', tempo: 1.5 })
    })

    it('starts over after the user was away', () => {
      const now = Date.now()
      const initiative = afterBriefAnswers({ enabled: true, leadOrFollow: true }, now)

      initiative.noteReturn(HOUR, now + HOUR)

      expect(initiative.stanceOf()).toMatchObject({ stance: 'balanced', confidence: 0 })
    })

    it('reads each character apart', () => {
      const initiative = useInitiativeStore()

      initiative.noteTurnEffort({ speaker: 'other', text: 'ok', characterId: 'card-b' })
      initiative.noteTurnEffort({ speaker: 'other', text: 'yeah', characterId: 'card-b' })

      expect(initiative.stanceOf('card-b').stance).toBe('lead')
      expect(initiative.stanceOf().stance).toBe('balanced')
    })
  })

  describe('a card that keeps reminders', () => {
    it('gives a reminder at its time, after a short pause, and only once', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, remind: true })
      initiative.noteReminder({ what: 'take the pizza out', minutesFromNow: 30 }, now)

      // A minute before its time, a pause gives her nothing to say.
      initiative.noteInteraction(now + 29 * MINUTE)
      expect(initiative.poll(now + 29 * MINUTE + 10_000).act).toBe(false)

      initiative.noteInteraction(now + 30 * MINUTE)
      expect(initiative.poll(now + 30 * MINUTE + 10_000)).toMatchObject({ act: true, kind: 'reminder', what: 'take the pizza out', lateMs: 10_000 })
      expect(initiative.remindersOf()).toEqual([])
    })

    it('says how late a reminder is that she did not give on time', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true, remind: true })
      initiative.noteReminder({ what: 'take the pizza out', minutesFromNow: 30 }, now)
      initiative.noteInteraction(now + 3 * HOUR)

      expect(initiative.poll(now + 3 * HOUR + 10_000)).toMatchObject({ act: true, kind: 'reminder', lateMs: 150 * MINUTE + 10_000 })
    })

    it('does not wait for an answer to a reminder', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()
      const outcomes: string[] = []
      initiative.onOutcome(outcome => outcomes.push(outcome))

      initiative.configure({ enabled: true, remind: true, followUp: true })
      initiative.noteReminder({ what: 'take the pizza out', minutesFromNow: 30 }, now)
      initiative.noteInteraction(now + 30 * MINUTE)
      initiative.poll(now + 30 * MINUTE + 10_000)

      expect(initiative.poll(now + 40 * MINUTE).act).toBe(false)
      expect(outcomes).toEqual([])
    })

    it('does not give one for a card that does not ask for it', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.configure({ enabled: true })
      initiative.noteReminder({ what: 'take the pizza out', minutesFromNow: 30 }, now)
      initiative.noteInteraction(now + 30 * MINUTE)

      expect(initiative.poll(now + 31 * MINUTE).act).toBe(false)
    })

    it('lets a later request correct the time, and skips one that is not ahead', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.noteReminder({ what: 'call mum', minutesFromNow: 30 }, now)
      initiative.noteReminder({ what: 'Call mum', minutesFromNow: 90 }, now + 1000)
      initiative.noteReminder({ what: 'water the plants', minutesFromNow: -5 }, now)

      expect(initiative.remindersOf()).toHaveLength(1)
      expect(initiative.remindersOf()[0]?.dueAt).toBe(now + 1000 + 90 * MINUTE)
    })

    it('keeps reminders for the next session, for each character apart', async () => {
      const first = useInitiativeStore()
      first.noteReminder({ what: 'call mum', minutesFromNow: 30 })
      first.noteReminder({ what: 'water the plants', minutesFromNow: 30, characterId: 'card-b' })
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.remindersOf().map(reminder => reminder.what)).toEqual(['call mum'])
      expect(restarted.remindersOf('card-b').map(reminder => reminder.what)).toEqual(['water the plants'])
    })

    it('lets go of a reminder that is days late', () => {
      const initiative = useInitiativeStore()
      const now = Date.now()

      initiative.noteReminder({ what: 'call mum', minutesFromNow: 30 }, now)
      initiative.forget(now + 3 * DAY)

      expect(initiative.remindersOf()).toEqual([])
    })
  })

  describe('a card that learns when the user is busy', () => {
    /** Local time on day `day` of January 2026. */
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()

    /**
     * A store in which she spoke up at 14:00 and at 21:00 on five days. The
     * user ignored her at 14:00 and answered her at 21:00.
     */
    function afterFiveDays(settings: Parameters<ReturnType<typeof useInitiativeStore>['configure']>[0]) {
      setActivePinia(createPinia())
      const initiative = useInitiativeStore()
      initiative.configure(settings)
      for (let day = 2; day <= 6; day++) {
        initiative.noteInteraction(at(day, 14))
        expect(initiative.poll(at(day, 14, 10))).toMatchObject({ act: true, kind: 'musing' })
        // Half an hour later is not an answer.
        initiative.noteUserTurn(at(day, 14, 40))
        initiative.noteInteraction(at(day, 21))
        expect(initiative.poll(at(day, 21, 10))).toMatchObject({ act: true, kind: 'musing' })
        initiative.noteUserTurn(at(day, 21, 11))
      }
      return initiative
    }

    /** Whether she picks a mild subject back up `seconds` after it was said at `hour` on day 8. */
    function speaksUpAfter(initiative: ReturnType<typeof useInitiativeStore>, hour: number, seconds: number): boolean {
      initiative.remember({ topic: `the trip at ${hour}`, salience: 0.6 }, at(8, hour))
      return initiative.poll(at(8, hour) + seconds * 1000).act
    }

    it('learns the hours at which the user answers', () => {
      const availability = afterFiveDays({ enabled: true, muse: true, learnAvailability: true }).availabilityOf()

      expect(availability.total[14]).toBeGreaterThan(4)
      expect(availability.answered[14]).toBe(0)
      expect(availability.answered[21]).toBeGreaterThan(4)
    })

    it('speaks up less readily at an hour when the user rarely answers', () => {
      expect(speaksUpAfter(afterFiveDays({ enabled: true, muse: true }), 14, 30)).toBe(true)
      expect(speaksUpAfter(afterFiveDays({ enabled: true, muse: true, learnAvailability: true }), 14, 30)).toBe(false)
    })

    it('speaks up more readily at an hour when the user usually answers', () => {
      expect(speaksUpAfter(afterFiveDays({ enabled: true, muse: true }), 21, 20)).toBe(false)
      expect(speaksUpAfter(afterFiveDays({ enabled: true, muse: true, learnAvailability: true }), 21, 20)).toBe(true)
    })

    it('learns nothing for a card that does not ask for it', () => {
      const availability = afterFiveDays({ enabled: true, muse: true }).availabilityOf()

      expect(availability.total.every(weight => weight === 0)).toBe(true)
    })

    it('keeps what she learned for the next session', async () => {
      afterFiveDays({ enabled: true, muse: true, learnAvailability: true })
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.availabilityOf().total[14]).toBeGreaterThan(4)
    })

    it('ignores a stored record that is not in the stored form', () => {
      localStorage.setItem('settings/initiative/availability', JSON.stringify({ default: { answered: 'often' } }))
      const initiative = useInitiativeStore()

      expect(initiative.availabilityOf().total).toHaveLength(24)
    })
  })

  describe('a card that marks milestones', () => {
    /** Local time on day `day` of January 2026. */
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()

    it('mentions a week in a row in a lull, once', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, milestones: true })
      for (let day = 5; day <= 11; day++)
        initiative.noteUserTurn(at(day, 20))

      expect(initiative.acquaintanceOf()).toMatchObject({ days: 7, streak: 7 })
      initiative.noteInteraction(at(11, 20))
      expect(initiative.poll(at(11, 20, 10))).toMatchObject({ act: true, kind: 'milestone', milestone: 'streak', count: 7 })

      initiative.noteInteraction(at(11, 21))
      expect(initiative.poll(at(11, 21, 10)).act).toBe(false)
    })

    it('starts a new streak after a day without a conversation', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, milestones: true })

      initiative.noteUserTurn(at(5, 20))
      initiative.noteUserTurn(at(6, 20))
      initiative.noteUserTurn(at(8, 20))

      expect(initiative.acquaintanceOf()).toMatchObject({ days: 3, streak: 1 })
    })

    it('counts a talk that runs past midnight as one day', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, milestones: true })

      initiative.noteUserTurn(at(5, 23))
      initiative.noteUserTurn(at(6, 1))

      expect(initiative.acquaintanceOf().days).toBe(1)
    })

    it('counts nothing for a card that does not ask for it', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true })

      initiative.noteUserTurn(at(5, 20))

      expect(initiative.acquaintanceOf().days).toBe(0)
    })

    it('keeps the count for the next session', async () => {
      const first = useInitiativeStore()
      first.configure({ enabled: true, milestones: true })
      first.noteUserTurn(at(5, 20))
      first.noteUserTurn(at(6, 20))
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.acquaintanceOf()).toMatchObject({ days: 2, streak: 2 })
    })
  })

  describe('a card that notices a change in mood', () => {
    /** Local time on day `day` of January 2026. */
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).getTime()

    /** Ten ordinary days of four messages: mostly neutral, a little pleasant. */
    function ordinaryDays(initiative: ReturnType<typeof useInitiativeStore>) {
      for (let day = 2; day <= 11; day++) {
        for (const valence of [0.45, 0, 0, 0.8])
          initiative.noteUserMood({ valence }, at(day, 20))
      }
    }

    /** Four messages on day 12, and how the day then compares with the usual. */
    function dayTwelve(initiative: ReturnType<typeof useInitiativeStore>, valences: readonly number[]) {
      return valences.map(valence => initiative.noteUserMood({ valence }, at(12, 20))).at(-1)
    }

    it('reports a day that is lower than usual, and remarks on it once', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, noticeMood: true })
      ordinaryDays(initiative)

      expect(dayTwelve(initiative, [-0.7, -0.7, 0, -0.35])).toMatchObject({ direction: 'lower' })
      initiative.noteInteraction(at(12, 20))
      expect(initiative.poll(at(12, 20, 10))).toMatchObject({ act: true, kind: 'mood-shift', direction: 'lower' })

      initiative.noteInteraction(at(12, 21))
      expect(initiative.poll(at(12, 21, 10)).act).toBe(false)
    })

    it('reports nothing on an ordinary day', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true, noticeMood: true })
      ordinaryDays(initiative)

      expect(dayTwelve(initiative, [0.45, 0, 0, 0.8])).toMatchObject({ direction: 'none' })
      initiative.noteInteraction(at(12, 20))
      expect(initiative.poll(at(12, 20, 10)).act).toBe(false)
    })

    it('does not remark for a card that does not ask for it', () => {
      const initiative = useInitiativeStore()
      initiative.configure({ enabled: true })
      ordinaryDays(initiative)
      dayTwelve(initiative, [-0.7, -0.7, 0, -0.35])
      initiative.noteInteraction(at(12, 20))

      expect(initiative.poll(at(12, 20, 10)).act).toBe(false)
    })

    it('keeps the usual mood for the next session, for each character apart', async () => {
      const first = useInitiativeStore()
      ordinaryDays(first)
      await nextTick()

      setActivePinia(createPinia())
      const restarted = useInitiativeStore()

      expect(restarted.userMoodOf().days).toBeGreaterThan(5)
      expect(restarted.userMoodOf('card-b').days).toBe(0)
    })
  })

  describe('bindToChat', () => {
    it('treats every message as the conversation being live', () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()
      const before = initiative.lastInteractionAt

      initiative.bindToChat(chat.bindings)
      vi.advanceTimersByTime(MINUTE)
      chat.userSays('hello')

      expect(initiative.lastInteractionAt).toBeGreaterThan(before)
    })

    it('remembers a message whose subject can be named', () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()

      initiative.bindToChat(chat.bindings, {
        deriveTopic: message => (message.includes('minecraft') ? 'atom_minecraft' : undefined),
      })

      chat.userSays('we should play minecraft')

      expect(initiative.episodes).toHaveLength(1)
      expect(initiative.episodes[0].atomId).toBe('atom_minecraft')
    })

    it('remembers nothing when no subject can be named', () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()

      initiative.bindToChat(chat.bindings, { deriveTopic: () => undefined })
      chat.userSays('mm')

      expect(initiative.episodes).toHaveLength(0)
    })

    it('listens to the character as well as the other party', () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()

      initiative.bindToChat(chat.bindings, { deriveTopic: () => 'atom_topic' })
      chat.assistantSays('I liked that speedrun')

      expect(initiative.episodes).toHaveLength(1)
    })

    it('remembers a subject that took a round trip to name', async () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()

      initiative.bindToChat(chat.bindings, {
        deriveTopic: async () => 'atom_speedrun',
      })

      chat.userSays('did you see that')
      expect(initiative.episodes).toHaveLength(0)

      await vi.waitFor(() => expect(initiative.episodes).toHaveLength(1))
      expect(initiative.episodes[0].atomId).toBe('atom_speedrun')
    })

    it('dates a slowly named subject to when it was said, not when it was named', async () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()
      const said = Date.now()

      initiative.bindToChat(chat.bindings, {
        deriveTopic: () => new Promise<string>(resolve => setTimeout(resolve, 5000, 'atom_speedrun')),
      })

      chat.userSays('did you see that')
      await vi.advanceTimersByTimeAsync(5000)

      expect(initiative.episodes).toHaveLength(1)
      expect(initiative.episodes[0].at).toBe(said)
    })

    it('keeps the conversation live even when no subject can be named', async () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()
      const before = initiative.lastInteractionAt

      initiative.bindToChat(chat.bindings, { deriveTopic: async () => undefined })
      vi.advanceTimersByTime(1000)
      chat.userSays('mm')

      expect(initiative.lastInteractionAt).toBeGreaterThan(before)
      await vi.advanceTimersByTimeAsync(0)
      expect(initiative.episodes).toHaveLength(0)
    })

    it('says nothing about a naming failure', async () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()

      initiative.bindToChat(chat.bindings, {
        deriveTopic: async () => { throw new Error('rate limited') },
      })

      chat.userSays('did you see that')
      await vi.advanceTimersByTimeAsync(0)

      expect(initiative.episodes).toHaveLength(0)
    })

    it('detaches cleanly', () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()

      const unbind = initiative.bindToChat(chat.bindings, { deriveTopic: () => 'atom_topic' })
      unbind()
      chat.userSays('still there?')

      expect(chat.listenerCount()).toBe(0)
      expect(initiative.episodes).toHaveLength(0)
    })

    it('carries a whole exchange through to speaking up later', () => {
      const initiative = useInitiativeStore()
      const chat = fakeChat()
      const heard = vi.fn()
      const started = Date.now()

      initiative.onInitiative(heard)
      initiative.bindToChat(chat.bindings, {
        deriveTopic: message => (message.includes('speedrun') ? 'atom_speedrun' : undefined),
        salience: 0.9,
      })

      chat.userSays('did you see that speedrun')
      chat.assistantSays('the movement tech was unreal')

      // Right after the exchange it should hold its tongue.
      expect(initiative.poll(Date.now()).act).toBe(false)

      const decision = initiative.poll(started + 10 * MINUTE)

      expect(decision.act).toBe(true)
      if (decision.act)
        expect(decision.topicAtomId).toBe('atom_speedrun')
      expect(heard).toHaveBeenCalledTimes(1)
    })
  })
})
