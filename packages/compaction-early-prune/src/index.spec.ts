import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'

import { createTestContext } from '../../../test/context.ts'
import { CompactionEarlyPruneService, configuredCompactionThreshold } from './index.ts'

interface MeterState {
  totalTokens: number
  window: number | undefined
  logRevision: number
  pruneCalls: number
  /** Thrown by the fake pruner when set. */
  pruneError?: Error
}

function makeHarness(
  options: {
    totalTokens?: number
    window?: number | undefined
    logRevision?: number
    providerThreshold?: number
    /** When true, the fake agent scope carries no pruner. */
    scopeWithoutPruner?: boolean
    config?: Partial<{
      pruneThresholdRatio: number
      compactionThresholdRatio: number
      oncePerRequestSeries: boolean
      markerTemplate: string
    }>
  } = {},
): {
  service: CompactionEarlyPruneService
  state: MeterState
  agent: Agent
  session: Session
  ctx: Context
} {
  const { ctx } = createTestContext()
  const state: MeterState = {
    totalTokens: options.totalTokens ?? 7000,
    // `?? 10_000` cannot distinguish an omitted window from an explicit
    // `undefined`, so the explicit-undefined case is matched by name.
    window:
      'window' in options && options.window === undefined ? undefined : (options.window ?? 10_000),
    logRevision: options.logRevision ?? 41,
    pruneCalls: 0,
  }
  const session = { id: 'session-1' } as unknown as Session

  const provide = ctx as unknown as { provide(name: string, value: unknown): unknown }
  provide.provide('tokenMeter', {
    measure: () => ({ totalTokens: state.totalTokens, logRevision: state.logRevision }),
    contextPressure: () => ({ contextWindow: state.window }),
  })

  // The pruner and the compaction engine live in the agent's OWN scope (the
  // web template mounts them per agent), so the fake agent resolves them
  // through its `ctx.get` — the same shape `agent.ctx.get(...)` produces.
  const agent = {
    id: 'session-1',
    session,
    ctx: {
      get: (name: string) => {
        if (name === 'toolResultPruner') {
          if (options.scopeWithoutPruner === true) return undefined
          return {
            pruneSession: () => {
              if (state.pruneError !== undefined) throw state.pruneError
              state.pruneCalls += 1
              return { pruned: [], charsRemoved: 0 }
            },
          }
        }
        if (name === 'compaction' && options.providerThreshold !== undefined) {
          return { config: { thresholdRatio: options.providerThreshold } }
        }
        return undefined
      },
    },
  } as unknown as Agent

  const service = new CompactionEarlyPruneService(ctx, {
    pruneThresholdRatio: options.config?.pruneThresholdRatio ?? 0.6,
    compactionThresholdRatio: options.config?.compactionThresholdRatio ?? 0.8,
    oncePerRequestSeries: options.config?.oncePerRequestSeries ?? true,
    markerTemplate: options.config?.markerTemplate ?? 'marker',
  })
  return { service, state, agent, session, ctx }
}

/** Dispatch one `agent/pre-step` waterfall through the real cordis event bus. */
async function ctxWaterfall(ctx: Context, agent: Agent): Promise<PreStepDecision> {
  return await ctx.waterfall(
    'agent/pre-step',
    {
      agent,
      messages: [],
      turn: 0,
      step: 0,
      signal: new AbortController().signal,
      modelSelection: {} as never,
    },
    async () => ({ kind: 'enter' as const, messages: [] }),
  )
}

describe('CompactionEarlyPruneService', () => {
  it('registers under ctx.compactionEarlyPrune with the configured defaults', () => {
    const { service } = makeHarness()
    expect(service.name).toBe('compactionEarlyPrune')
    expect(service.config.pruneThresholdRatio).toBe(0.6)
    expect(service.config.oncePerRequestSeries).toBe(true)
  })

  it('never prunes below the prune threshold', async () => {
    const { service, state, agent } = makeHarness({ totalTokens: 5900 })
    expect(await service.evaluate(agent)).toEqual({ pruned: false, reason: 'below-threshold' })
    expect(state.pruneCalls).toBe(0)
  })

  it('prunes inside the band and remembers the revision', async () => {
    const { service, state, agent } = makeHarness({ totalTokens: 7000 })
    expect(await service.evaluate(agent)).toEqual({ pruned: true, reason: 'in-band' })
    expect(state.pruneCalls).toBe(1)
  })

  it('never prunes at or above the compaction threshold', async () => {
    const { service, state, agent } = makeHarness({ totalTokens: 8000 })
    expect(await service.evaluate(agent)).toEqual({
      pruned: false,
      reason: 'at-or-above-compaction-threshold',
    })
    expect(state.pruneCalls).toBe(0)
  })

  it('honors oncePerRequestSeries across evaluations', async () => {
    const { service, state, agent } = makeHarness({ totalTokens: 7000, logRevision: 41 })
    expect((await service.evaluate(agent)).pruned).toBe(true)
    // Same durable-tail revision → same request series → no second prune.
    expect(await service.evaluate(agent)).toEqual({ pruned: false, reason: 'surface-unchanged' })
    expect(state.pruneCalls).toBe(1)
    // A new revision prunes again.
    state.logRevision = 42
    expect((await service.evaluate(agent)).pruned).toBe(true)
    expect(state.pruneCalls).toBe(2)
  })

  it('allows a second prune when oncePerRequestSeries is off', async () => {
    const { service, state, agent } = makeHarness({
      totalTokens: 7000,
      config: { oncePerRequestSeries: false },
    })
    expect((await service.evaluate(agent)).pruned).toBe(true)
    expect((await service.evaluate(agent)).pruned).toBe(true)
    expect(state.pruneCalls).toBe(2)
  })

  it('falls back to the configured compaction threshold without a provider', async () => {
    // Fallback 0.85 on a 10k window: a 0.8 ratio sits inside [0.6, 0.85) → prune.
    const { service, state, agent } = makeHarness({
      totalTokens: 8000,
      config: { compactionThresholdRatio: 0.85 },
    })
    expect((await service.evaluate(agent)).pruned).toBe(true)
    // At the fallback threshold the compaction regime owns it again.
    state.totalTokens = 8500
    expect(await service.evaluate(agent)).toEqual({
      pruned: false,
      reason: 'at-or-above-compaction-threshold',
    })
  })

  it('prefers the compaction provider threshold over the configured fallback', async () => {
    // Provider says 0.8; the fallback 0.85 must not widen the band.
    const { service, state, agent } = makeHarness({
      totalTokens: 8200,
      providerThreshold: 0.8,
      config: { compactionThresholdRatio: 0.85 },
    })
    expect(await service.evaluate(agent)).toEqual({
      pruned: false,
      reason: 'at-or-above-compaction-threshold',
    })
    expect(state.pruneCalls).toBe(0)
  })

  it('skips as unmeasured without a context window', async () => {
    const { service, agent } = makeHarness({ window: undefined })
    expect(await service.evaluate(agent)).toEqual({ pruned: false, reason: 'unmeasured' })
  })

  it('skips as pruner-unavailable when the agent scope has no pruner', async () => {
    const { service, state, agent } = makeHarness({ scopeWithoutPruner: true })
    expect(await service.evaluate(agent)).toEqual({ pruned: false, reason: 'pruner-unavailable' })
    expect(state.pruneCalls).toBe(0)
  })

  it('keeps the pre-step alive when the pruner throws', async () => {
    const { service, state, agent, ctx } = makeHarness({ totalTokens: 7000 })
    state.pruneError = new Error('session rejected the replacement')
    await expect(service.evaluate(agent)).rejects.toThrow('session rejected the replacement')
    // The registered pre-step listener swallows the failure: dispatch resolves
    // and the decision is handed on to the next listener.
    expect(await ctxWaterfall(ctx, agent)).toEqual({ kind: 'enter', messages: [] })
  })

  it('returns next() on every pre-step and prunes only when due', async () => {
    const { state, agent, ctx } = makeHarness({ totalTokens: 7000, logRevision: 41 })
    expect(await ctxWaterfall(ctx, agent)).toEqual({ kind: 'enter', messages: [] })
    expect(state.pruneCalls).toBe(1)
    // Unchanged surface revision → the second step does not prune again.
    expect(await ctxWaterfall(ctx, agent)).toEqual({ kind: 'enter', messages: [] })
    expect(state.pruneCalls).toBe(1)
  })
})

describe('configuredCompactionThreshold', () => {
  it('reads a positive finite thresholdRatio off the concrete engine config', () => {
    expect(configuredCompactionThreshold({ config: { thresholdRatio: 0.8 } })).toBe(0.8)
  })

  it('is undefined without an engine, config, or usable ratio', () => {
    expect(configuredCompactionThreshold(undefined)).toBeUndefined()
    expect(configuredCompactionThreshold({})).toBeUndefined()
    expect(configuredCompactionThreshold({ config: {} })).toBeUndefined()
    expect(configuredCompactionThreshold({ config: { thresholdRatio: -1 } })).toBeUndefined()
    expect(configuredCompactionThreshold({ config: { thresholdRatio: '0.8' } })).toBeUndefined()
  })
})

describe('static injects', () => {
  it('requires only the root-scoped token meter', () => {
    expect(CompactionEarlyPruneService.inject).toEqual(['tokenMeter'])
  })
})
