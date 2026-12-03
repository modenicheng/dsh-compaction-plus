import { describe, expect, it } from 'vitest'
import { ManualCompactionError } from '@deepseek-ai/dsh-compaction'
import type { CompactionResult } from '@deepseek-ai/dsh-compaction'

import { createTestContext } from '../../../test/context.ts'
import { CompactionBatchService, type SubagentRow } from './index.ts'

/** One minimal `CompactionResult`; the report only counts shadowed nodes. */
function compactedResult(shadowedCount: number): CompactionResult {
  // The branded seq/id fields are opaque; the report only reads
  // `shadowedSeqs.length`, so the literal is cast once at the fake boundary.
  return {
    compactionId: `c-${String(shadowedCount)}`,
    startSeq: 0,
    summarySeq: 1,
    endSeq: 2,
    summary: [],
    shadowedRange: { start: 0, end: shadowedCount },
    shadowedSeqs: Array.from({ length: shadowedCount }, (_, index) => index),
    shadowedTokenCount: shadowedCount * 10,
  } as unknown as CompactionResult
}

interface HarnessOptions {
  /** Session ids the fake store lists; defaults to `top-a`, `top-b`. */
  sessionIds?: string[]
  /** Live agents at construction time. */
  agents?: Record<string, { status?: string; whenIdle?: () => Promise<void> }>
  /** When true, no fake agent scope carries a compaction engine. */
  scopesWithoutCompaction?: boolean
  /** Descendants per root; omit the key to run without a subagents service. */
  descendants?: Record<string, SubagentRow[]>
  /** The fake `compactNow` implementation; defaults to a small success. */
  compactNow?: (sessionId: string, signal: AbortSignal) => Promise<CompactionResult | null>
  config?: { concurrency?: number; includeSubagents?: boolean; idleTimeoutMs?: number }
}

interface HarnessState {
  compactNowCalls: { sessionId: string; signal: AbortSignal }[]
  listDescendantsRoots: string[]
}

function makeHarness(options: HarnessOptions = {}): {
  service: CompactionBatchService
  state: HarnessState
} {
  const { ctx } = createTestContext()
  const state: HarnessState = { compactNowCalls: [], listDescendantsRoots: [] }
  const sessionIds = options.sessionIds ?? ['top-a', 'top-b']
  const agents = new Map(
    Object.entries(options.agents ?? { 'top-a': { status: 'idle' }, 'top-b': { status: 'idle' } }),
  )

  let inFlight = 0
  const compactNow =
    options.compactNow ??
    (async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return compactedResult(3)
    })
  let maxInFlight = 0

  const provide = ctx as unknown as { provide(name: string, value: unknown): unknown }
  provide.provide('sessions', { list: () => sessionIds.map((id) => ({ id })) })
  provide.provide('agents', {
    get: (id: string) => {
      const agent = agents.get(id)
      if (agent === undefined) return undefined
      // Each fake agent carries its own scope: `compaction` resolves there
      // (the web template mounts the engine per agent), everything else is
      // absent — the same shape `agent.ctx.get('compaction')` produces.
      return {
        id,
        ...agent,
        ctx: {
          get: (name: string) =>
            name === 'compaction' && options.scopesWithoutCompaction !== true
              ? {
                  compactNow: async (target: { id: string }, signal: AbortSignal) => {
                    state.compactNowCalls.push({ sessionId: target.id, signal })
                    return compactNow(target.id, signal)
                  },
                }
              : undefined,
        },
      }
    },
  })
  if (options.descendants !== undefined) {
    provide.provide('subagents', {
      listDescendants: async (root: string) => {
        state.listDescendantsRoots.push(root)
        return options.descendants?.[root] ?? []
      },
    })
  }

  const service = new CompactionBatchService(ctx, {
    concurrency: options.config?.concurrency ?? 2,
    includeSubagents: options.config?.includeSubagents ?? true,
    idleTimeoutMs: options.config?.idleTimeoutMs ?? 0,
  })
  return { service, state }
}

describe('CompactionBatchService', () => {
  it('registers under ctx.compactionBatch with the configured defaults', () => {
    const { service } = makeHarness({ config: { concurrency: 2 } })
    expect(service.name).toBe('compactionBatch')
    expect(service.config.concurrency).toBe(2)
    expect(service.config.includeSubagents).toBe(true)
    expect(service.config.idleTimeoutMs).toBe(0)
  })

  it('compacts idle agents and lists subagents of every top-level session', async () => {
    const { service, state } = makeHarness({
      descendants: {
        'top-a': [
          { kind: 'child', id: 'sub-1' },
          { kind: 'diagnostic', id: 'x' },
        ],
      },
    })
    const report = await service.compactAll({ scope: 'all' })
    expect(state.listDescendantsRoots).toEqual(['top-a', 'top-b'])
    // `sub-1` has no live agent, so it lands in skipped, not compacted; the
    // diagnostic row (`x`) is never a candidate.
    expect(report.compacted.map((entry) => entry.sessionId)).toEqual(['top-a', 'top-b'])
    expect(report.skipped).toEqual([{ sessionId: 'sub-1', reason: 'not-live' }])
    expect(report.failed).toEqual([])
  })

  it('reports a compaction failure with its message', async () => {
    const { service } = makeHarness({
      sessionIds: ['only'],
      agents: { only: { status: 'idle' } },
      compactNow: async () => {
        throw new ManualCompactionError('summary', 'the summarizer rejected the range')
      },
      config: { includeSubagents: false },
    })
    const report = await service.compactAll({ scope: 'sessions' })
    expect(report.compacted).toEqual([])
    expect(report.failed).toEqual([
      { sessionId: 'only', message: 'the summarizer rejected the range' },
    ])
  })

  it('maps ManualCompactionError busy and cancelled to skips', async () => {
    const { service } = makeHarness({
      sessionIds: ['busy-one', 'gone-one'],
      agents: { 'busy-one': { status: 'idle' }, 'gone-one': { status: 'idle' } },
      compactNow: async (sessionId) => {
        throw sessionId === 'busy-one'
          ? new ManualCompactionError('busy', 'a durable compaction lock is open')
          : new ManualCompactionError('cancelled', 'aborted by caller')
      },
      config: { includeSubagents: false },
    })
    const report = await service.compactAll({ scope: 'sessions' })
    expect(report.failed).toEqual([])
    expect(report.skipped).toEqual([
      { sessionId: 'busy-one', reason: 'busy' },
      { sessionId: 'gone-one', reason: 'cancelled' },
    ])
  })

  it('treats a null compaction result as nothing-to-compact', async () => {
    const { service } = makeHarness({
      sessionIds: ['sparse'],
      agents: { sparse: { status: 'idle' } },
      compactNow: async () => null,
      config: { includeSubagents: false },
    })
    const report = await service.compactAll({ scope: 'sessions' })
    expect(report.compacted).toEqual([])
    expect(report.skipped).toEqual([{ sessionId: 'sparse', reason: 'nothing-to-compact' }])
  })

  it('respects the configured concurrency', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const { service } = makeHarness({
      sessionIds: ['a', 'b', 'c', 'd'],
      agents: {
        a: { status: 'idle' },
        b: { status: 'idle' },
        c: { status: 'idle' },
        d: { status: 'idle' },
      },
      compactNow: async () => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 5))
        inFlight -= 1
        return compactedResult(1)
      },
      config: { concurrency: 1, includeSubagents: false },
    })
    const report = await service.compactAll({ scope: 'sessions' })
    expect(report.compacted).toHaveLength(4)
    expect(maxInFlight).toBe(1)
  })

  it('scope "sessions" never touches the subagent service', async () => {
    const { service, state } = makeHarness({
      descendants: { 'top-a': [{ kind: 'child', id: 'sub-1' }] },
    })
    const report = await service.compactAll({ scope: 'sessions' })
    expect(state.listDescendantsRoots).toEqual([])
    expect(report.compacted.map((entry) => entry.sessionId)).toEqual(['top-a', 'top-b'])
  })

  it('includeSubagents=false skips descendant enumeration even for scope all', async () => {
    const { service, state } = makeHarness({
      descendants: { 'top-a': [{ kind: 'child', id: 'sub-1' }] },
      config: { includeSubagents: false },
    })
    const report = await service.compactAll({ scope: 'all' })
    expect(state.listDescendantsRoots).toEqual([])
    expect(report.compacted.map((entry) => entry.sessionId)).toEqual(['top-a', 'top-b'])
  })

  it('runs without a subagents service at all', async () => {
    const { service } = makeHarness()
    const report = await service.compactAll({ scope: 'subagents' })
    expect(report.compacted).toEqual([])
    expect(report.skipped).toEqual([])
    expect(report.failed).toEqual([])
  })

  it('forwards the caller signal to every compactNow call', async () => {
    const { service, state } = makeHarness({
      sessionIds: ['one'],
      agents: { one: { status: 'idle' } },
      config: { includeSubagents: false },
    })
    const controller = new AbortController()
    await service.compactAll({ scope: 'sessions', signal: controller.signal })
    expect(state.compactNowCalls[0]?.signal).toBe(controller.signal)
  })

  it('skips agents whose scope has no compaction engine', async () => {
    const { service } = makeHarness({
      sessionIds: ['bare'],
      agents: { bare: { status: 'idle' } },
      scopesWithoutCompaction: true,
      config: { includeSubagents: false },
    })
    const report = await service.compactAll({ scope: 'sessions' })
    expect(report.compacted).toEqual([])
    expect(report.skipped).toEqual([{ sessionId: 'bare', reason: 'compaction-unavailable' }])
    expect(report.failed).toEqual([])
  })
})

describe('harnessSeams', () => {
  it('builds on a bare context and reads the optional subagents service through ctx.get', () => {
    const { ctx } = createTestContext()
    const provide = ctx as unknown as { provide(name: string, value: unknown): unknown }
    provide.provide('sessions', { list: () => [] })
    provide.provide('agents', { get: () => undefined })
    // On a bare context without a subagents service that read stays undefined
    // and the service constructor must not throw; the compaction engine is
    // never read at the root, only per agent through `compactionFor`.
    expect(
      () =>
        new CompactionBatchService(ctx, {
          concurrency: 1,
          includeSubagents: true,
          idleTimeoutMs: 0,
        }),
    ).not.toThrow()
  })
})
