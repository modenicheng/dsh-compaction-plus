import { describe, expect, it } from 'vitest'

import { classifyTargets, runBounded, type BatchAgentSnapshot } from './plan.ts'

/** Mutable agent table so the second classification pass sees a new status. */
function agentTable(entries: Record<string, Omit<BatchAgentSnapshot, 'id'>>) {
  const table = new Map(Object.entries(entries))
  return {
    resolve: (id: string): BatchAgentSnapshot | undefined => {
      const agent = table.get(id)
      return agent === undefined ? undefined : { id, ...agent }
    },
    table,
  }
}

describe('classifyTargets', () => {
  const idle = (id: string) => ({ id, status: 'idle' })

  it('selects candidates by scope', async () => {
    const table = agentTable({ a: idle('a'), b: idle('b') })
    const base = {
      sessionIds: ['a'],
      subagentIds: ['b'],
      resolveAgent: table.resolve,
      idleTimeoutMs: 0,
    }
    expect(await classifyTargets({ ...base, scope: 'sessions' })).toEqual({
      targets: [{ sessionId: 'a', source: 'session', agent: idle('a') }],
      skips: [],
    })
    expect(await classifyTargets({ ...base, scope: 'subagents' })).toEqual({
      targets: [{ sessionId: 'b', source: 'subagent', agent: idle('b') }],
      skips: [],
    })
    const all = await classifyTargets({ ...base, scope: 'all' })
    expect(all.targets.map((target) => target.sessionId)).toEqual(['a', 'b'])
  })

  it('compacts a shared id once, from the top-level source', async () => {
    const table = agentTable({ x: idle('x') })
    const { targets, skips } = await classifyTargets({
      scope: 'all',
      sessionIds: ['x'],
      subagentIds: ['x'],
      resolveAgent: table.resolve,
      idleTimeoutMs: 0,
    })
    expect(targets).toEqual([{ sessionId: 'x', source: 'session', agent: idle('x') }])
    expect(skips).toEqual([{ sessionId: 'x', reason: 'duplicate' }])
  })

  it('skips cold sessions as not-live', async () => {
    const table = agentTable({})
    const { targets, skips } = await classifyTargets({
      scope: 'all',
      sessionIds: ['cold'],
      subagentIds: [],
      resolveAgent: table.resolve,
      idleTimeoutMs: 0,
    })
    expect(targets).toEqual([])
    expect(skips).toEqual([{ sessionId: 'cold', reason: 'not-live' }])
  })

  it('skips running agents when there is no wait budget', async () => {
    const table = agentTable({ busy: { status: 'running' } })
    const { targets, skips } = await classifyTargets({
      scope: 'sessions',
      sessionIds: ['busy'],
      subagentIds: [],
      resolveAgent: table.resolve,
      idleTimeoutMs: 0,
    })
    expect(targets).toEqual([])
    expect(skips).toEqual([{ sessionId: 'busy', reason: 'running' }])
  })

  it('waits out a briefly-running agent and compacts it once idle', async () => {
    const table = agentTable({
      almost: { status: 'running', whenIdle: () => Promise.resolve() },
    })
    // The second lookup sees the settled state.
    table.table.set('almost', { status: 'idle' })
    const { targets, skips } = await classifyTargets({
      scope: 'sessions',
      sessionIds: ['almost'],
      subagentIds: [],
      resolveAgent: table.resolve,
      idleTimeoutMs: 50,
    })
    expect(skips).toEqual([])
    expect(targets).toHaveLength(1)
    expect(targets[0]?.agent.status).toBe('idle')
  })

  it('skips an agent that is still running after the idle wait', async () => {
    let released: (() => void) | undefined
    const table = agentTable({
      stuck: {
        status: 'running',
        whenIdle: () =>
          new Promise<void>((resolve) => {
            released = resolve
          }),
      },
    })
    const timeoutMs = 10
    const { targets, skips } = await classifyTargets({
      scope: 'sessions',
      sessionIds: ['stuck'],
      subagentIds: [],
      resolveAgent: table.resolve,
      idleTimeoutMs: timeoutMs,
    })
    released?.()
    expect(targets).toEqual([])
    expect(skips).toEqual([{ sessionId: 'stuck', reason: 'running' }])
  })

  it('does not wait when the signal is already aborted', async () => {
    const table = agentTable({ busy: { status: 'running' } })
    const controller = new AbortController()
    controller.abort()
    const { targets, skips } = await classifyTargets({
      scope: 'sessions',
      sessionIds: ['busy'],
      subagentIds: [],
      resolveAgent: table.resolve,
      idleTimeoutMs: 500,
      signal: controller.signal,
    })
    expect(targets).toEqual([])
    expect(skips).toEqual([{ sessionId: 'busy', reason: 'running' }])
  })
})

describe('runBounded', () => {
  const done = <T>(value: T) => ({ kind: 'done' as const, value })

  it('keeps input order and never exceeds the concurrency', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const outcomes = await runBounded(['a', 'b', 'c', 'd', 'e'], 2, undefined, async (item) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return done(item.toUpperCase())
    })
    expect(
      outcomes.map((outcome) => (outcome.kind === 'done' ? outcome.value : outcome.kind)),
    ).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(maxInFlight).toBeLessThanOrEqual(2)
  })

  it('records a thrown worker as a failure for its own item only', async () => {
    const outcomes = await runBounded(['ok', 'boom', 'ok-2'], 4, undefined, async (item) => {
      if (item === 'boom') throw new Error('compaction exploded')
      return done(item)
    })
    expect(outcomes[0]).toEqual({ kind: 'done', value: 'ok' })
    expect(outcomes[1]).toEqual({ kind: 'failed', message: 'compaction exploded' })
    expect(outcomes[2]).toEqual({ kind: 'done', value: 'ok-2' })
  })

  it('skips not-yet-started items when the signal aborts', async () => {
    const controller = new AbortController()
    const outcomes = await runBounded(['a', 'b', 'c'], 1, controller.signal, async (item) => {
      if (item === 'a') controller.abort()
      return done(item)
    })
    expect(outcomes[0]).toEqual({ kind: 'done', value: 'a' })
    expect(outcomes[1]).toEqual({ kind: 'skipped', reason: 'cancelled' })
    expect(outcomes[2]).toEqual({ kind: 'skipped', reason: 'cancelled' })
  })

  it('treats a non-positive concurrency as one', async () => {
    let inFlight = 0
    let maxInFlight = 0
    await runBounded(['a', 'b'], 0, undefined, async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return done(1)
    })
    expect(maxInFlight).toBe(1)
  })
})
