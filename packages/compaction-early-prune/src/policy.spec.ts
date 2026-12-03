import { describe, expect, it } from 'vitest'

import { pressureRatio, shouldPruneEarly } from './policy.ts'

const base = {
  pruneThresholdRatio: 0.6,
  compactionThresholdRatio: 0.8,
  oncePerRequestSeries: true,
  lastPruneRevision: undefined,
  currentRevision: 40,
}

describe('pressureRatio', () => {
  it('divides tokens by the window', () => {
    expect(pressureRatio(6000, 10_000)).toBeCloseTo(0.6)
  })

  it('is undefined without a usable window', () => {
    expect(pressureRatio(6000, undefined)).toBeUndefined()
    expect(pressureRatio(6000, 0)).toBeUndefined()
    expect(pressureRatio(6000, Number.NaN)).toBeUndefined()
  })

  it('is undefined for unusable token counts', () => {
    expect(pressureRatio(Number.NaN, 10_000)).toBeUndefined()
    expect(pressureRatio(-1, 10_000)).toBeUndefined()
  })
})

describe('shouldPruneEarly', () => {
  it('skips below the prune threshold', () => {
    expect(shouldPruneEarly({ ...base, ratio: 0.59 })).toEqual({
      action: 'skip',
      reason: 'below-threshold',
    })
    expect(shouldPruneEarly({ ...base, ratio: 0 })).toEqual({
      action: 'skip',
      reason: 'below-threshold',
    })
  })

  it('prunes inside the band', () => {
    expect(shouldPruneEarly({ ...base, ratio: 0.6 })).toEqual({ action: 'prune' })
    expect(shouldPruneEarly({ ...base, ratio: 0.7 })).toEqual({ action: 'prune' })
    expect(shouldPruneEarly({ ...base, ratio: 0.79 })).toEqual({ action: 'prune' })
  })

  it('skips at or above the compaction threshold', () => {
    expect(shouldPruneEarly({ ...base, ratio: 0.8 })).toEqual({
      action: 'skip',
      reason: 'at-or-above-compaction-threshold',
    })
    expect(shouldPruneEarly({ ...base, ratio: 0.95 })).toEqual({
      action: 'skip',
      reason: 'at-or-above-compaction-threshold',
    })
  })

  it('skips when the pressure is unmeasurable', () => {
    expect(shouldPruneEarly({ ...base, ratio: undefined })).toEqual({
      action: 'skip',
      reason: 'unmeasured',
    })
    expect(shouldPruneEarly({ ...base, ratio: Number.NaN })).toEqual({
      action: 'skip',
      reason: 'unmeasured',
    })
  })

  it('honors oncePerRequestSeries for an unchanged surface revision', () => {
    const unchanged = { ...base, ratio: 0.7, lastPruneRevision: 40, currentRevision: 40 }
    expect(shouldPruneEarly(unchanged)).toEqual({ action: 'skip', reason: 'surface-unchanged' })
    // A new revision in the same band prunes again.
    expect(shouldPruneEarly({ ...unchanged, currentRevision: 41 })).toEqual({ action: 'prune' })
    // Disabled: prune on every in-band pre-step.
    expect(shouldPruneEarly({ ...unchanged, oncePerRequestSeries: false })).toEqual({
      action: 'prune',
    })
  })

  it('ignores the revision gate when nothing was pruned yet', () => {
    expect(shouldPruneEarly({ ...base, ratio: 0.7, lastPruneRevision: undefined })).toEqual({
      action: 'prune',
    })
  })
})
