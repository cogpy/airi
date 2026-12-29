import { describe, expect, it } from 'vitest'

import { salienceWithSurprise } from './expectation'

describe('salienceWithSurprise', () => {
  it('remembers an expected subject as an ordinary remark', () => {
    expect(salienceWithSurprise(0)).toBe(0.6)
  })

  it('remembers a surprise more firmly', () => {
    expect(salienceWithSurprise(0.5)).toBeCloseTo(0.775)
    expect(salienceWithSurprise(1)).toBeCloseTo(0.95)
  })

  it('reads a value outside 0 to 1, or not a number, as its nearest bound', () => {
    expect(salienceWithSurprise(7)).toBeCloseTo(0.95)
    expect(salienceWithSurprise(-1)).toBe(0.6)
    expect(salienceWithSurprise(Number.NaN)).toBe(0.6)
  })
})
