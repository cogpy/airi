import type { FloorBalance } from './floor'

import { describe, expect, it } from 'vitest'

import { createDefaultFloorConfig, createFloorBalance, floorStance, noteTurn, turnEffort } from './floor'
import { decideInitiative } from './initiative'

/** A balance after the other party said each of `remarks`, with a reply of hers after each. */
function afterRemarks(remarks: readonly string[], reply = 'That sounds like a lot to take in at once.'): FloorBalance {
  let balance = createFloorBalance()
  for (const remark of remarks) {
    balance = noteTurn(balance, { speaker: 'other', effort: turnEffort(remark) })
    balance = noteTurn(balance, { speaker: 'self', effort: turnEffort(reply) })
  }
  return balance
}

const LONG = 'So today the whole team got pulled into a meeting about the migration, and nobody had read the plan, so we spent two hours going through it line by line.'

describe('turnEffort', () => {
  it('reads a longer turn as more effort', () => {
    expect(turnEffort('ok')).toBeLessThan(0.1)
    expect(turnEffort('I think so, yes.')).toBeLessThan(turnEffort(LONG))
    expect(turnEffort(LONG)).toBeGreaterThan(0.75)
  })

  it('reads a question as effort, however short', () => {
    const { effortScale, questionBonus } = createDefaultFloorConfig()

    expect(turnEffort('why?')).toBeCloseTo(1 - Math.exp(-4 / effortScale) + questionBonus)
    expect(turnEffort('どうして？')).toBeGreaterThan(turnEffort('どうして'))
  })

  it('counts a character of an unspaced script double', () => {
    expect(turnEffort('今日は')).toBeCloseTo(turnEffort('abcdef'))
  })

  it('ignores spaces, and reads nothing as no effort', () => {
    expect(turnEffort('a b')).toBeCloseTo(turnEffort('ab'))
    expect(turnEffort('   ')).toBe(0)
    expect(turnEffort('')).toBe(0)
  })

  it('never exceeds 1', () => {
    expect(turnEffort(`${'word? '.repeat(2000)}`)).toBe(1)
    expect(turnEffort('?'.repeat(10), { questionBonus: 5 })).toBe(1)
  })
})

describe('noteTurn', () => {
  it('takes the first turn of a side as its running effort', () => {
    const balance = noteTurn(createFloorBalance(), { speaker: 'other', effort: 0.8 })

    expect(balance).toEqual({ theirs: 0.8, hers: 0, theirTurns: 1, herTurns: 0 })
  })

  it('moves the running effort part of the way at each later turn', () => {
    const { retention } = createDefaultFloorConfig()
    let balance = noteTurn(createFloorBalance(), { speaker: 'other', effort: 0.8 })
    balance = noteTurn(balance, { speaker: 'other', effort: 0 })

    expect(balance.theirs).toBeCloseTo(0.8 * retention)
  })

  it('keeps each side apart, and clamps an effort outside 0 to 1', () => {
    let balance = noteTurn(createFloorBalance(), { speaker: 'self', effort: 7 })
    balance = noteTurn(balance, { speaker: 'other', effort: Number.NaN })

    expect(balance).toEqual({ theirs: 0, hers: 1, theirTurns: 1, herTurns: 1 })
  })
})

describe('floorStance', () => {
  it('stays balanced before there is enough to read', () => {
    expect(floorStance(createFloorBalance())).toMatchObject({ stance: 'balanced', pace: 1, share: 0.5, confidence: 0 })
    expect(floorStance(afterRemarks(['ok'])).stance).toBe('balanced')
  })

  it('leads once the other party keeps answering briefly', () => {
    const stance = floorStance(afterRemarks(['ok', 'yeah']))

    expect(stance).toMatchObject({ stance: 'lead', pace: createDefaultFloorConfig().leadPace })
    expect(stance.share).toBeGreaterThan(0.8)
  })

  it('follows while the other party drives', () => {
    expect(floorStance(afterRemarks([LONG, LONG]))).toMatchObject({ stance: 'follow', pace: createDefaultFloorConfig().followPace })
  })

  it('stays balanced in an even exchange', () => {
    expect(floorStance(afterRemarks(['I had pasta again today.', 'It was fine, nothing special.'])).stance).toBe('balanced')
  })

  it('does not lead while short questions keep coming', () => {
    expect(floorStance(afterRemarks(['why?', 'and then?', 'really?'])).stance).toBe('balanced')
  })

  it('takes a few short answers to turn a driven conversation around', () => {
    expect(floorStance(afterRemarks([LONG, LONG, 'ok'])).stance).not.toBe('lead')
    expect(floorStance(afterRemarks([LONG, LONG, 'ok', 'ok', 'ok', 'ok'])).stance).toBe('lead')
  })

  it('sets a pace that makes her speak sooner while she leads', () => {
    const now = 1_000_000
    const lull = { now, lastInteractionAt: now - 20_000, candidates: [{ atomId: 'atom_topic', salience: 0.6 }] }

    expect(decideInitiative(lull).act).toBe(false)
    expect(decideInitiative({ ...lull, pace: floorStance(afterRemarks(['ok', 'yeah'])).pace }).act).toBe(true)
  })
})
