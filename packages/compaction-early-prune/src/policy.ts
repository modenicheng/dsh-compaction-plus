/**
 * The early-prune decision, as a pure function.
 *
 * The band rule (PLUGIN-SPLIT C1): prune oversized tool results once pressure
 * has entered `[pruneThresholdRatio, compactionThresholdRatio)` — early enough
 * that the summarizing compaction is not needed yet, late enough that nothing
 * is pruned while the context is comfortable. Never below the prune threshold;
 * never at or above the compaction threshold (the compaction provider owns
 * that regime). `oncePerRequestSeries` additionally requires the measured
 * surface to have changed since this plugin's last prune of the same session,
 * so one model-message series is pruned at most once.
 */

/** Why the policy declined to prune. */
export type EarlyPruneSkipReason =
  /** No measurable pressure yet (no usage, no context window). */
  | 'unmeasured'
  /** Below `pruneThresholdRatio` — the context is comfortable. */
  | 'below-threshold'
  /** At or above the compaction threshold — the compaction provider owns this regime. */
  | 'at-or-above-compaction-threshold'
  /** `oncePerRequestSeries` and the surface has not changed since the last prune. */
  | 'surface-unchanged'

export type EarlyPruneDecision =
  | { readonly action: 'prune' }
  | { readonly action: 'skip'; readonly reason: EarlyPruneSkipReason }

export interface EarlyPruneInput {
  /** `totalTokens / contextWindow` from the token meter; `undefined` when unmeasurable. */
  readonly ratio: number | undefined
  readonly pruneThresholdRatio: number
  readonly compactionThresholdRatio: number
  readonly oncePerRequestSeries: boolean
  /** The measured revision at this plugin's last prune of the session, if any. */
  readonly lastPruneRevision: number | undefined
  /** The measured revision of the current surface (the meter's `logRevision`). */
  readonly currentRevision: number
}

/**
 * The pressure fraction the band rule compares against the thresholds.
 * `undefined` unless both numbers are positive and finite — a missing context
 * window must never divide into a spurious ratio.
 */
export function pressureRatio(
  totalTokens: number,
  contextWindow: number | undefined,
): number | undefined {
  if (contextWindow === undefined) return undefined
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return undefined
  if (!Number.isFinite(totalTokens) || totalTokens < 0) return undefined
  return totalTokens / contextWindow
}

/**
 * The band decision, table-testable: below the prune threshold → skip;
 * inside the band → prune (unless `oncePerRequestSeries` sees an unchanged
 * surface); at or above the compaction threshold → skip.
 */
export function shouldPruneEarly(input: EarlyPruneInput): EarlyPruneDecision {
  const ratio = input.ratio
  if (ratio === undefined || !Number.isFinite(ratio)) {
    return { action: 'skip', reason: 'unmeasured' }
  }
  if (ratio >= input.compactionThresholdRatio) {
    return { action: 'skip', reason: 'at-or-above-compaction-threshold' }
  }
  if (ratio < input.pruneThresholdRatio) {
    return { action: 'skip', reason: 'below-threshold' }
  }
  if (
    input.oncePerRequestSeries &&
    input.lastPruneRevision !== undefined &&
    input.currentRevision === input.lastPruneRevision
  ) {
    return { action: 'skip', reason: 'surface-unchanged' }
  }
  return { action: 'prune' }
}
