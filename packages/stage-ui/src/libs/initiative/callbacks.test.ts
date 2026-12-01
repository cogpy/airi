import { describe, expect, it } from 'vitest'

import { CALLBACKS_CONTEXT_SOURCE_ID, callbacksContextMessage } from './callbacks'

const DAY = 86_400_000

describe('callbacksContextMessage', () => {
  it('says how long ago each memory is from, and whose words it is', () => {
    const message = callbacksContextMessage([
      { episode: { id: 'e1', atomId: 'my cat learned to open doors', at: 0, salience: 0.8 }, strength: 0.7, relevance: 0.5 },
      { episode: { id: 'r1', atomId: 'They practice every evening', at: DAY, salience: 0.8, kind: 'reflection' }, strength: 0.7, relevance: 0.4 },
    ], 3 * DAY)

    expect(message.text).toContain('- 3 days ago, the user said: "my cat learned to open doors"')
    expect(message.text).toContain('- 2 days ago, you came to think: "They practice every evening"')
    expect(message.text).toContain('Do not force it.')
  })

  it('replaces its own copy in the context store', () => {
    const message = callbacksContextMessage([], 0)

    expect(message.metadata?.source).toEqual({ id: CALLBACKS_CONTEXT_SOURCE_ID })
    expect(message.strategy).toBe('replace-self')
  })

  it('cuts a long remark', () => {
    const message = callbacksContextMessage([{ episode: { id: 'e1', atomId: 'x'.repeat(500), at: 0, salience: 0.8 }, strength: 0.7, relevance: 0.5 }], DAY)

    expect(message.text).toContain(`"${'x'.repeat(160)}…"`)
  })
})
