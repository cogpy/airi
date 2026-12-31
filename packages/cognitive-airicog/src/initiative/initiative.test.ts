import type { InitiativeState } from './initiative'

import { describe, expect, it } from 'vitest'

import { createAtomSpace } from '../atomspace/atomspace'
import { createECAN } from '../attention/ecan'
import { candidatesFromFocus, createDefaultInitiativeConfig, decideInitiative, initiativeTempo, mergeCandidates } from './initiative'

const NOW = 1_000_000

function stateWith(overrides: Partial<InitiativeState> = {}): InitiativeState {
  return {
    now: NOW,
    // A long silence by default, so tests that are not about pressure get it.
    lastInteractionAt: NOW - 600_000,
    candidates: [{ atomId: 'atom_topic', salience: 0.9 }],
    ...overrides,
  }
}

describe('decideInitiative', () => {
  it('raises the subject holding the most attention after a long silence', () => {
    const decision = decideInitiative(stateWith({
      candidates: [
        { atomId: 'atom_quiet', salience: 0.2 },
        { atomId: 'atom_loud', salience: 0.9 },
      ],
    }))

    expect(decision.act).toBe(true)
    if (!decision.act)
      return

    expect(decision.topicAtomId).toBe('atom_loud')
    expect(decision.urge).toBeGreaterThan(createDefaultInitiativeConfig().threshold)
  })

  it('stays quiet while the other party has only just spoken', () => {
    // Silence pressure is near zero a moment after an interaction, so even a
    // fully salient subject should not pull the character into speaking.
    const decision = decideInitiative(stateWith({ lastInteractionAt: NOW - 100 }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('stays quiet within the refractory gap however urgent the subject', () => {
    const decision = decideInitiative(stateWith({
      lastInitiativeAt: NOW - 1000,
      candidates: [{ atomId: 'atom_loud', salience: 1 }],
    }))

    expect(decision).toMatchObject({ act: false, reason: 'refractory' })
  })

  it('speaks again once the refractory gap has passed', () => {
    const { refractoryMs } = createDefaultInitiativeConfig()

    const decision = decideInitiative(stateWith({
      lastInitiativeAt: NOW - refractoryMs - 1,
    }))

    expect(decision.act).toBe(true)
  })

  it('stays quiet when nothing is in focus', () => {
    const decision = decideInitiative(stateWith({ candidates: [] }))

    expect(decision).toMatchObject({ act: false, reason: 'no-candidates' })
  })

  it('will not repeat a subject it just raised', () => {
    const decision = decideInitiative(stateWith({
      recentlyRaised: [{ atomId: 'atom_topic', at: NOW }],
    }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('prefers a fresh subject over a more salient one it just raised', () => {
    const decision = decideInitiative(stateWith({
      candidates: [
        { atomId: 'atom_stale', salience: 1 },
        { atomId: 'atom_fresh', salience: 0.6 },
      ],
      recentlyRaised: [{ atomId: 'atom_stale', at: NOW }],
    }))

    expect(decision.act).toBe(true)
    if (decision.act)
      expect(decision.topicAtomId).toBe('atom_fresh')
  })

  it('lets a subject come back round once enough time has passed', () => {
    const raisedLongAgo = stateWith({
      recentlyRaised: [{ atomId: 'atom_topic', at: NOW - 3_000_000 }],
    })

    expect(decideInitiative(raisedLongAgo).act).toBe(true)
  })

  it('judges staleness by the most recent mention, not the oldest', () => {
    const decision = decideInitiative(stateWith({
      recentlyRaised: [
        { atomId: 'atom_topic', at: NOW - 3_000_000 },
        { atomId: 'atom_topic', at: NOW },
      ],
    }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('reports the terms behind a decision to speak', () => {
    const decision = decideInitiative(stateWith())

    expect(decision).toMatchObject({ act: true, kind: 'topic' })
    if (!decision.act || decision.kind !== 'topic')
      return

    // The urge is the product of its three terms; a caller can show the reason.
    expect(decision.urge).toBeCloseTo(
      decision.silencePressure * decision.salience * decision.novelty,
    )
    expect(decision.novelty).toBe(1)
  })

  it('honours a threshold raised past the available urge', () => {
    expect(decideInitiative(stateWith(), { threshold: 0.99 })).toMatchObject({
      act: false,
      reason: 'below-threshold',
    })
  })

  it('treats a salience outside the unit range as its nearest bound', () => {
    const overRange = decideInitiative(stateWith({
      candidates: [{ atomId: 'atom_topic', salience: 42 }],
    }))
    const atCeiling = decideInitiative(stateWith({
      candidates: [{ atomId: 'atom_topic', salience: 1 }],
    }))

    expect(overRange.act).toBe(true)
    if (overRange.act && atCeiling.act)
      expect(overRange.urge).toBeCloseTo(atCeiling.urge)
  })

  it('does not read a clock that has run backwards as silence', () => {
    // A corrected clock can date the last interaction after `now`; that is not
    // a reason to start talking.
    const decision = decideInitiative(stateWith({ lastInteractionAt: NOW + 60_000 }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })
})

describe('candidatesFromFocus', () => {
  it('carries each focused atom over with its short-term importance', () => {
    const atomSpace = createAtomSpace({ name: 'initiative-test' })
    const ecan = createECAN(atomSpace)

    const song = atomSpace.addNode('ConceptNode', 'Song')
    ecan.stimulate(song.id, 0.3)

    const candidates = candidatesFromFocus(ecan)
    const forSong = candidates.find(candidate => candidate.atomId === song.id)

    expect(forSong).toBeDefined()
    expect(forSong?.salience).toBe(song.attentionValue.sti)

    ecan.dispose()
    atomSpace.dispose()
  })

  it('feeds the decision directly from a live attention economy', () => {
    const atomSpace = createAtomSpace({ name: 'initiative-live' })
    const ecan = createECAN(atomSpace)

    const topic = atomSpace.addNode('ConceptNode', 'Minecraft')
    ecan.stimulate(topic.id, 0.5)

    const decision = decideInitiative(stateWith({ candidates: candidatesFromFocus(ecan) }))

    expect(decision.act).toBe(true)

    ecan.dispose()
    atomSpace.dispose()
  })
})

describe('mergeCandidates', () => {
  it('keeps each subject once, at its highest salience across sources', () => {
    const memory = [{ atomId: 'cats', salience: 0.3 }, { atomId: 'dogs', salience: 0.5 }]
    const focus = [{ atomId: 'cats', salience: 0.7 }, { atomId: 'birds', salience: 0.2 }]

    expect(mergeCandidates(memory, focus)).toEqual([
      { atomId: 'cats', salience: 0.7 },
      { atomId: 'dogs', salience: 0.5 },
      { atomId: 'birds', salience: 0.2 },
    ])
  })

  it('dedupes a subject repeated within one source', () => {
    expect(mergeCandidates([{ atomId: 'cats', salience: 0.2 }, { atomId: 'cats', salience: 0.4 }])).toEqual([{ atomId: 'cats', salience: 0.4 }])
  })
})

describe('initiativeTempo', () => {
  it('leaves timing unchanged at resting arousal and without a mood', () => {
    expect(initiativeTempo(undefined)).toBe(1)
    expect(initiativeTempo(createDefaultInitiativeConfig().restingArousal)).toBeCloseTo(1)
  })

  it('doubles the tempo at full arousal and slows it when calm', () => {
    expect(initiativeTempo(1)).toBeCloseTo(2)
    expect(initiativeTempo(0)).toBeCloseTo(2 ** (-0.3 / 0.7))
  })
})

describe('decideInitiative with mood', () => {
  it('speaks sooner when excited', () => {
    // 8 s of silence on a strong subject: below the threshold at rest, above it at full arousal.
    const state = stateWith({ lastInteractionAt: NOW - 8_000 })

    expect(decideInitiative({ ...state, arousal: 0.3 })).toMatchObject({ act: false, reason: 'below-threshold' })
    expect(decideInitiative({ ...state, arousal: 1 })).toMatchObject({ act: true, kind: 'topic', tempo: expect.closeTo(2) })
  })

  it('waits longer when calm', () => {
    // 14 s of silence on a full subject: enough at rest, not enough fully calm.
    const state = stateWith({ lastInteractionAt: NOW - 14_000, candidates: [{ atomId: 'atom_topic', salience: 1 }] })

    expect(decideInitiative({ ...state, arousal: 0.3 })).toMatchObject({ act: true, kind: 'topic' })
    expect(decideInitiative({ ...state, arousal: 0 })).toMatchObject({ act: false, reason: 'below-threshold' })
  })
})

describe('decideInitiative musing', () => {
  it('muses on a subject of her own choosing when a long lull leaves nothing to pick up', () => {
    const decision = decideInitiative(stateWith({ candidates: [], musing: true }))

    expect(decision).toMatchObject({ act: true, kind: 'musing' })
    if (!decision.act)
      return
    expect(decision.topicAtomId).toBeUndefined()
  })

  it('stays silent with nothing to pick up when musing is off', () => {
    expect(decideInitiative(stateWith({ candidates: [] }))).toMatchObject({ act: false, reason: 'no-candidates' })
  })

  it('prefers a pressing subject from earlier over musing', () => {
    expect(decideInitiative(stateWith({ musing: true }))).toMatchObject({ act: true, kind: 'topic', topicAtomId: 'atom_topic' })
  })

  it('does not muse while the lull is still short', () => {
    expect(decideInitiative(stateWith({ candidates: [], musing: true, lastInteractionAt: NOW - 30_000 })))
      .toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('does not muse again soon after a musing', () => {
    expect(decideInitiative(stateWith({ candidates: [], musing: true, lastMusingAt: NOW - 60_000 })))
      .toMatchObject({ act: false, reason: 'below-threshold' })
  })
})

describe('decideInitiative follow-up', () => {
  const remarkAt = NOW - 90_000

  it('follows up her unanswered remark once the wait has run', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      unanswered: { at: remarkAt, atomId: 'atom_remark', followedUp: false },
    }))

    expect(decision).toMatchObject({ act: true, kind: 'follow-up', topicAtomId: 'atom_remark', waitedMs: 90_000 })
  })

  it('follows up only once', () => {
    expect(decideInitiative(stateWith({ candidates: [], unanswered: { at: remarkAt, followedUp: true } })))
      .toMatchObject({ act: false, reason: 'no-candidates' })
  })

  it('measures the follow-up wait from her remark, not from the last interaction', () => {
    // Her own reply finishing counts as interaction, so the silence is short. The remark still waited 90 s.
    expect(decideInitiative(stateWith({ candidates: [], lastInteractionAt: NOW - 5_000, unanswered: { at: remarkAt, followedUp: false } })))
      .toMatchObject({ act: true, kind: 'follow-up', waitedMs: 90_000 })
  })

  it('waits for the delay before following up', () => {
    expect(decideInitiative(stateWith({ candidates: [], unanswered: { at: NOW - 20_000, followedUp: false } })))
      .toMatchObject({ act: false, reason: 'below-threshold', urge: 0 })
  })

  it('follows up a musing without a subject', () => {
    const decision = decideInitiative(stateWith({ candidates: [], unanswered: { at: remarkAt, followedUp: false } }))

    expect(decision).toMatchObject({ act: true, kind: 'follow-up' })
    if (!decision.act)
      return
    expect(decision.topicAtomId).toBeUndefined()
  })
})

describe('decideInitiative chance mode', () => {
  // A long silence makes silence pressure almost 1, so the urge is about the salience.
  const atThreshold = stateWith({ candidates: [{ atomId: 'atom_topic', salience: 0.25 }], lastInteractionAt: NOW - 3_600_000 })

  it('fires more readily the longer the poll covers', () => {
    // At the threshold the mean wait is 20 s: a 1 s poll fires with chance ~0.05, a 60 s poll with ~0.95.
    expect(decideInitiative({ ...atThreshold, chance: { random: 0.5, elapsedMs: 1_000 } })).toMatchObject({ act: false, reason: 'not-yet' })
    expect(decideInitiative({ ...atThreshold, chance: { random: 0.5, elapsedMs: 60_000 } })).toMatchObject({ act: true, kind: 'topic' })
  })

  it('can fire a little below the threshold, where the threshold mode cannot', () => {
    const below = stateWith({ candidates: [{ atomId: 'atom_topic', salience: 0.2 }], lastInteractionAt: NOW - 3_600_000 })

    expect(decideInitiative(below)).toMatchObject({ act: false, reason: 'below-threshold' })
    expect(decideInitiative({ ...below, chance: { random: 0, elapsedMs: 5_000 } })).toMatchObject({ act: true, kind: 'topic' })
  })

  it('never fires below the floor, whatever the draw', () => {
    const faint = stateWith({ candidates: [{ atomId: 'atom_topic', salience: 0.1 }], lastInteractionAt: NOW - 3_600_000 })

    expect(decideInitiative({ ...faint, chance: { random: 0, elapsedMs: 600_000 } })).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('keeps the refractory gap', () => {
    expect(decideInitiative({ ...atThreshold, lastInitiativeAt: NOW - 1_000, chance: { random: 0, elapsedMs: 60_000 } }))
      .toMatchObject({ act: false, reason: 'refractory' })
  })
})

describe('decideInitiative reunion', () => {
  const returnedState = (overrides: Partial<InitiativeState> = {}) => stateWith({
    candidates: [],
    lastInteractionAt: NOW - 3 * 3_600_000,
    returned: { at: NOW, awayMs: 3 * 3_600_000 },
    ...overrides,
  })

  it('greets right after a long absence', () => {
    const decision = decideInitiative(returnedState())

    expect(decision).toMatchObject({ act: true, kind: 'reunion', awayMs: 3 * 3_600_000, freshness: 1 })
  })

  it('offers the subject she holds most firmly', () => {
    const decision = decideInitiative(returnedState({
      // No lull pressure, so a topic act cannot outbid the greeting.
      lastInteractionAt: NOW,
      candidates: [{ atomId: 'atom_faint', salience: 0.2 }, { atomId: 'atom_firm', salience: 0.8 }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'reunion', topicAtomId: 'atom_firm' })
  })

  it('does not greet after a short absence', () => {
    const decision = decideInitiative(returnedState({ returned: { at: NOW, awayMs: 60_000 } }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('lets the moment pass when the return is no longer fresh', () => {
    const decision = decideInitiative(returnedState({ returned: { at: NOW - 5 * 60_000, awayMs: 3 * 3_600_000 } }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('treats a non-finite absence as none', () => {
    const decision = decideInitiative(returnedState({ returned: { at: NOW, awayMs: Number.NaN } }))

    expect(decision.act).toBe(false)
  })
})

describe('decideInitiative check-in', () => {
  it('asks about a plan that is over, during a lull', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      plans: [{ id: 'plan-1', what: 'job interview', salience: 0.9 }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'check-in', planId: 'plan-1', what: 'job interview' })
  })

  it('does not ask while the conversation is live', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      lastInteractionAt: NOW - 1000,
      plans: [{ id: 'plan-1', what: 'job interview', salience: 1 }],
    }))

    expect(decision.act).toBe(false)
  })

  it('asks about the most apt plan', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      plans: [{ id: 'stale', what: 'dentist', salience: 0.3 }, { id: 'fresh', what: 'exam', salience: 0.9 }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'check-in', planId: 'fresh' })
  })
})

describe('decideInitiative activity', () => {
  it('suggests an activity after a long lull', () => {
    const decision = decideInitiative(stateWith({ candidates: [], activities: ['Tic-tac-toe'] }))

    expect(decision).toMatchObject({ act: true, kind: 'activity', activity: 'Tic-tac-toe' })
  })

  it('suggests nothing when no activity is available', () => {
    const decision = decideInitiative(stateWith({ candidates: [], activities: [] }))

    expect(decision).toMatchObject({ act: false, reason: 'no-candidates' })
  })

  it('does not suggest again straight after suggesting', () => {
    const decision = decideInitiative(stateWith({ candidates: [], activities: ['Tic-tac-toe'], lastActivityAt: NOW - 60_000 }))

    expect(decision.act).toBe(false)
  })

  it('muses first, and suggests an activity once the musing is spent', () => {
    const fresh = decideInitiative(stateWith({ candidates: [], musing: true, activities: ['Tic-tac-toe'] }))
    const afterMusing = decideInitiative(stateWith({ candidates: [], musing: true, lastMusingAt: NOW - 60_000, activities: ['Tic-tac-toe'] }))

    expect(fresh).toMatchObject({ act: true, kind: 'musing' })
    expect(afterMusing).toMatchObject({ act: true, kind: 'activity' })
  })
})

describe('decideInitiative late-night', () => {
  const HOUR = 3_600_000
  const lateState = (overrides: Partial<InitiativeState> = {}) => stateWith({
    candidates: [],
    lateness: { pastUsualMs: HOUR, confidence: 0.8 },
    ...overrides,
  })

  it('remarks on the hour in a lull past the usual departure', () => {
    expect(decideInitiative(lateState())).toMatchObject({ act: true, kind: 'late-night', pastUsualMs: HOUR })
  })

  it('stays quiet well before the usual departure', () => {
    expect(decideInitiative(lateState({ lateness: { pastUsualMs: -2 * HOUR, confidence: 0.8 } })).act).toBe(false)
  })

  it('does not treat the next day as a late night', () => {
    expect(decideInitiative(lateState({ lateness: { pastUsualMs: 10 * HOUR, confidence: 0.8 } })).act).toBe(false)
  })

  it('stays quiet while the conversation is live', () => {
    expect(decideInitiative(lateState({ lastInteractionAt: NOW - 1000 })).act).toBe(false)
  })

  it('says it about once a night', () => {
    expect(decideInitiative(lateState({ lastLateNightAt: NOW - HOUR })).act).toBe(false)
  })

  it('stays quiet while unsure of the habit', () => {
    expect(decideInitiative(lateState({ lateness: { pastUsualMs: HOUR, confidence: 0.1 } })).act).toBe(false)
  })

  it('ignores a non-finite lateness', () => {
    expect(decideInitiative(lateState({ lateness: { pastUsualMs: Number.NaN, confidence: 0.8 } })).act).toBe(false)
  })
})

describe('decideInitiative send-off', () => {
  const HOUR = 3_600_000

  it('mentions a plan that starts soon, during a lull', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      upcoming: [{ id: 'plan-1', what: 'job interview', salience: 0.8, dueInMs: HOUR }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'send-off', planId: 'plan-1', what: 'job interview', dueInMs: HOUR })
  })

  it('stays quiet about a plan that is still far ahead', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      upcoming: [{ id: 'plan-1', what: 'job interview', salience: 0.02, dueInMs: 12 * HOUR }],
    }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('does not mention it while the conversation is live', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      lastInteractionAt: NOW - 1000,
      upcoming: [{ id: 'plan-1', what: 'job interview', salience: 1, dueInMs: HOUR }],
    }))

    expect(decision.act).toBe(false)
  })
})

describe('decideInitiative intention', () => {
  it('acts on what she wants to do, during a lull', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      intentions: [{ id: 'intention-1', what: 'I want to ask about their sister.', salience: 0.9 }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'intention', intentionId: 'intention-1', what: 'I want to ask about their sister.' })
  })

  it('acts on the one she is most ready for', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      intentions: [
        { id: 'unripe', what: 'I want to show them a song.', salience: 0.3 },
        { id: 'ripe', what: 'I want to ask about their sister.', salience: 0.9 },
      ],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'intention', intentionId: 'ripe' })
  })

  it('holds an intention that has not ripened', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      intentions: [{ id: 'unripe', what: 'I want to show them a song.', salience: 0.1 }],
    }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })
})

describe('decideInitiative expected', () => {
  it('asks about a subject the other party usually brings up', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      expected: [{ subject: 'work', expectation: 0.6 }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'expected', topicAtomId: 'work', expectation: 0.6, novelty: 1 })
  })

  it('does not ask again right after asking', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      expected: [{ subject: 'work', expectation: 0.9 }],
      recentlyRaised: [{ atomId: 'work', at: NOW - 60_000 }],
    }))

    expect(decision.act).toBe(false)
  })

  it('prefers a firmly held subject from the conversation', () => {
    const decision = decideInitiative(stateWith({
      candidates: [{ atomId: 'the trip', salience: 0.9 }],
      expected: [{ subject: 'work', expectation: 0.5 }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'topic', topicAtomId: 'the trip' })
  })
})

describe('decideInitiative pace', () => {
  // 20 seconds of silence: with the default scale, the pressure is about 0.36.
  const shortLull = (overrides: Partial<InitiativeState> = {}) => stateWith({
    lastInteractionAt: NOW - 20_000,
    candidates: [{ atomId: 'atom_topic', salience: 0.6 }],
    ...overrides,
  })

  it('makes a silence press sooner above 1', () => {
    expect(decideInitiative(shortLull()).act).toBe(false)
    expect(decideInitiative(shortLull({ pace: 1.5 }))).toMatchObject({ act: true, kind: 'topic', tempo: 1.5 })
  })

  it('makes her wait longer below 1', () => {
    const lull = { lastInteractionAt: NOW - 30_000 }

    expect(decideInitiative(shortLull(lull)).act).toBe(true)
    expect(decideInitiative(shortLull({ ...lull, pace: 0.7 })).act).toBe(false)
  })

  it('multiplies the tempo of her mood', () => {
    const decision = decideInitiative(stateWith({ arousal: 1, pace: 1.5 }))

    expect(decision.act && decision.tempo).toBeCloseTo(initiativeTempo(1) * 1.5)
  })

  it('ignores a pace that is not a positive number, and caps an extreme one', () => {
    expect(decideInitiative(stateWith({ pace: Number.NaN }))).toMatchObject({ act: true, tempo: 1 })
    expect(decideInitiative(stateWith({ pace: -2 }))).toMatchObject({ act: true, tempo: 1 })
    expect(decideInitiative(stateWith({ pace: 100 }))).toMatchObject({ act: true, tempo: 4 })
  })
})

describe('decideInitiative reminder', () => {
  const due = (overrides: Partial<InitiativeState> = {}) => stateWith({
    candidates: [],
    reminders: [{ id: 'reminder-1', what: 'call the dentist', salience: 1, lateMs: 0 }],
    ...overrides,
  })

  it('gives a reminder whose time has come', () => {
    expect(decideInitiative(due())).toMatchObject({ act: true, kind: 'reminder', reminderId: 'reminder-1', what: 'call the dentist', lateMs: 0 })
  })

  it('waits only for a short pause, where a subject needs a lull', () => {
    // Five seconds after the other party spoke.
    const pause = { lastInteractionAt: NOW - 5000 }

    expect(decideInitiative(stateWith(pause)).act).toBe(false)
    expect(decideInitiative(due(pause))).toMatchObject({ act: true, kind: 'reminder' })
  })

  it('does not talk over the other party', () => {
    expect(decideInitiative(due({ lastInteractionAt: NOW - 500 })).act).toBe(false)
  })

  it('comes before a subject from the conversation', () => {
    const decision = decideInitiative(due({ candidates: [{ atomId: 'the trip', salience: 0.9 }] }))

    expect(decision).toMatchObject({ act: true, kind: 'reminder' })
  })

  it('drops a reminder that is too late to be apt', () => {
    const decision = decideInitiative(due({ reminders: [{ id: 'reminder-1', what: 'call the dentist', salience: 0.1, lateMs: 100_000_000 }] }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('reads a lateness that is not a number as on time', () => {
    const decision = decideInitiative(due({ reminders: [{ id: 'reminder-1', what: 'call the dentist', salience: 1, lateMs: Number.NaN }] }))

    expect(decision).toMatchObject({ act: true, kind: 'reminder', lateMs: 0 })
  })
})

describe('decideInitiative milestone', () => {
  it('mentions a milestone of the acquaintance in a lull', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      milestones: [{ id: 'streak:7@12', kind: 'streak', count: 7 }, { id: 'days:10', kind: 'days', count: 10 }],
    }))

    expect(decision).toMatchObject({ act: true, kind: 'milestone', milestoneId: 'streak:7@12', milestone: 'streak', count: 7 })
  })

  it('does not mention it while the conversation is live', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      lastInteractionAt: NOW - 1000,
      milestones: [{ id: 'days:10', kind: 'days', count: 10 }],
    }))

    expect(decision.act).toBe(false)
  })

  it('never mentions one when its weight is below the threshold', () => {
    const decision = decideInitiative(stateWith({
      candidates: [],
      milestones: [{ id: 'days:10', kind: 'days', count: 10 }],
    }), { milestoneWeight: 0.1 })

    expect(decision.act).toBe(false)
  })
})

describe('decideInitiative mood-shift', () => {
  it('remarks that the other party seems lower than usual', () => {
    const decision = decideInitiative(stateWith({ candidates: [], moodShift: { direction: 'lower', strength: 0.7 } }))

    expect(decision).toMatchObject({ act: true, kind: 'mood-shift', direction: 'lower', strength: 0.7 })
  })

  it('stays quiet about a faint shift', () => {
    const decision = decideInitiative(stateWith({ candidates: [], moodShift: { direction: 'higher', strength: 0.1 } }))

    expect(decision).toMatchObject({ act: false, reason: 'below-threshold' })
  })

  it('does not remark while the conversation is live', () => {
    const decision = decideInitiative(stateWith({ candidates: [], lastInteractionAt: NOW - 1000, moodShift: { direction: 'lower', strength: 1 } }))

    expect(decision.act).toBe(false)
  })
})
