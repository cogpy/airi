/**
 * AiriCog Floor Balance
 *
 * Initiative decides whether to speak in a silence. This module reads who
 * carries the conversation while it runs, and so whether the character leads
 * it or follows.
 *
 * Each turn has an effort: how much the speaker put in. A long turn is more
 * effort than "ok", and a question is effort too, because it hands the other
 * side something to do. The module keeps a running effort for each side.
 * When the other party's effort stays low, the conversation rests on the
 * character, and she leads. When it stays high, they drive, and she follows.
 *
 * It reads text only by its length and its question marks. It does no
 * language work, so it holds for any language.
 */

/** Running effort of each side of a conversation. */
export interface FloorBalance {
  /** Running effort of the other party for each turn, `0` to `1`. */
  theirs: number
  /** Running effort of the character for each turn, `0` to `1`. */
  hers: number
  /** Turns of the other party seen. */
  theirTurns: number
  /** Turns of the character seen. */
  herTurns: number
}

export interface FloorConfig {
  /**
   * Length at which the effort of a turn reaches ~63%, in characters without
   * spaces. A character of a script written without spaces counts double.
   * At the default, one ordinary sentence is about half effort.
   *
   * @default 40
   */
  effortScale: number
  /**
   * Effort a question adds, `0` to `1`. A short question still asks for an answer.
   *
   * @default 0.3
   */
  questionBonus: number
  /**
   * Share of the running effort kept at each new turn. Lower it and the
   * stance follows the last turn more closely.
   *
   * @default 0.6
   */
  retention: number
  /**
   * Turns of the other party at which the reading is ~63% sure.
   *
   * @default 2
   */
  evidenceScale: number
  /**
   * Sureness below which the stance stays balanced, `0` to `1`. At the
   * default, two turns are enough.
   *
   * @default 0.6
   */
  minConfidence: number
  /**
   * Running effort of the other party below which the character leads. At
   * the default, that is turns of two or three words.
   *
   * @default 0.25
   */
  leadBelow: number
  /**
   * Running effort of the other party above which the character follows. At
   * the default, that is turns of a few sentences, or shorter ones that ask.
   *
   * @default 0.75
   */
  followAbove: number
  /**
   * Pace of her initiative while she leads. Above `1`: the other party will
   * not restart the conversation, so a silence presses on her sooner.
   *
   * @default 1.5
   */
  leadPace: number
  /**
   * Pace of her initiative while she follows. Below `1`: the other party
   * drives, so she gives them room.
   *
   * @default 0.7
   */
  followPace: number
}

export function createDefaultFloorConfig(): FloorConfig {
  return {
    effortScale: 40,
    questionBonus: 0.3,
    retention: 0.6,
    evidenceScale: 2,
    minConfidence: 0.6,
    leadBelow: 0.25,
    followAbove: 0.75,
    leadPace: 1.5,
    followPace: 0.7,
  }
}

export function createFloorBalance(): FloorBalance {
  return { theirs: 0, hers: 0, theirTurns: 0, herTurns: 0 }
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value))
    return 0

  return Math.min(1, Math.max(0, value))
}

/** Scripts written without spaces, where one character carries about what two letters do. */
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/** Most characters read from one turn. Past it, the effort is at its ceiling anyway. */
const MAX_READ_LENGTH = 2000

/**
 * The effort of one turn, `0` to `1`, from its text.
 *
 * Length saturates: `1 - exp(-length / effortScale)`. A question mark adds
 * `questionBonus`.
 *
 * @example
 * turnEffort('ok')
 * // => 0.0488
 * turnEffort('why?')
 * // => 0.3952
 */
export function turnEffort(text: string, config: Partial<FloorConfig> = {}): number {
  const resolved = { ...createDefaultFloorConfig(), ...config }
  let length = 0
  let asks = false

  for (const character of text.slice(0, MAX_READ_LENGTH)) {
    if (character === '?' || character === '？')
      asks = true
    if (character.trim() === '')
      continue
    length += UNSPACED_SCRIPT.test(character) ? 2 : 1
  }

  if (length === 0)
    return 0

  const fromLength = resolved.effortScale <= 0 ? 1 : 1 - Math.exp(-length / resolved.effortScale)
  return clampUnit(fromLength + (asks ? clampUnit(resolved.questionBonus) : 0))
}

/**
 * Records one turn of `effort` by `speaker`. Returns the new balance. The
 * first turn of a side sets its running effort, and each later one moves it
 * part of the way.
 */
export function noteTurn(
  balance: FloorBalance,
  turn: { speaker: 'other' | 'self', effort: number },
  config: Partial<FloorConfig> = {},
): FloorBalance {
  const keep = clampUnit({ ...createDefaultFloorConfig(), ...config }.retention)
  const effort = clampUnit(turn.effort)
  const blend = (running: number, turns: number) => turns === 0 ? effort : running * keep + effort * (1 - keep)

  return turn.speaker === 'other'
    ? { ...balance, theirs: blend(balance.theirs, balance.theirTurns), theirTurns: balance.theirTurns + 1 }
    : { ...balance, hers: blend(balance.hers, balance.herTurns), herTurns: balance.herTurns + 1 }
}

/**
 * Who carries the conversation, with the terms that say why.
 *
 * - `lead`: the other party puts little in. The conversation rests on her.
 * - `follow`: the other party drives. She stays with what they bring.
 * - `balanced`: neither, or too few turns to tell.
 */
export interface FloorStance {
  stance: 'lead' | 'follow' | 'balanced'
  /** Running effort of the other party, `0` to `1`. */
  theirEffort: number
  /** Running effort of the character, `0` to `1`. */
  herEffort: number
  /** Her share of the effort, `0` to `1`. `0.5` when neither side put any in. */
  share: number
  /** How sure the reading is, `0` to `1`. */
  confidence: number
  /** The pace for her initiative under this stance. `1` when balanced. */
  pace: number
}

/**
 * Reads the stance from a balance.
 *
 * The other party's running effort decides it, not her share: a short answer
 * to a long turn of hers and a short answer to a short one both leave the
 * next move to her. The share is given so a caller can tell the two apart.
 */
export function floorStance(balance: FloorBalance, config: Partial<FloorConfig> = {}): FloorStance {
  const resolved = { ...createDefaultFloorConfig(), ...config }
  const theirEffort = clampUnit(balance.theirs)
  const herEffort = clampUnit(balance.hers)
  const total = theirEffort + herEffort
  const share = total > 0 ? herEffort / total : 0.5
  const confidence = balance.theirTurns <= 0
    ? 0
    : resolved.evidenceScale <= 0 ? 1 : 1 - Math.exp(-balance.theirTurns / resolved.evidenceScale)
  const read = { theirEffort, herEffort, share, confidence }

  if (confidence < resolved.minConfidence)
    return { stance: 'balanced', ...read, pace: 1 }
  if (theirEffort < resolved.leadBelow)
    return { stance: 'lead', ...read, pace: resolved.leadPace }
  if (theirEffort > resolved.followAbove)
    return { stance: 'follow', ...read, pace: resolved.followPace }

  return { stance: 'balanced', ...read, pace: 1 }
}
