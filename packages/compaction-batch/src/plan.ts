/**
 * Pure enumeration and bounded-concurrency execution for the batch compactor.
 *
 * Everything here is a plain function over narrow structural types, so the
 * whole plan is unit-tested without a harness: fake sessions are strings,
 * fake agents are `{ status, whenIdle }` snapshots, and the limiter is driven
 * by vitest's fake timers-free async fakes.
 *
 * Harness facts this module relies on (read from the installed
 * `@deepseek-ai/dsh-agent@0.2.2-rc.5` declarations, not guessed):
 * - `Agent.status` is `'idle' | 'running'` (`runtime-types.d.ts`); an agent
 *   is compactable only when it is idle;
 * - `Agent.whenIdle()` resolves after the whole-agent activity reaches
 *   quiescence, which is how `idleTimeoutMs` waits out a briefly-running
 *   agent instead of skipping it;
 * - `ctx.sessions.list()` returns live sessions only, so a session id with
 *   no live agent is the "cold session" case and skips as `not-live`.
 */

/** What `compactAll` should enumerate. */
export type BatchScope = 'sessions' | 'subagents' | 'all'

/** Why one candidate was not compacted. */
export type BatchSkipReason =
  /** No live agent for the session id (cold session). */
  | 'not-live'
  /** Still `running` after the configured idle wait. */
  | 'running'
  /** Already planned from another source (a live subagent session is also a live session). */
  | 'duplicate'
  /** The caller's signal aborted before the compaction started. */
  | 'cancelled'
  /** The agent's own scope provides no compaction engine. */
  | 'compaction-unavailable'
  /** `compactNow` threw `ManualCompactionError` with `code: 'busy'`. */
  | 'busy'
  /** `compactNow` resolved `null`: no safe useful range exists. */
  | 'nothing-to-compact'

/** The minimal agent face the planner reads and the executor forwards. */
export interface BatchAgentSnapshot {
  /** Durable session id, shared with the agent registry key. */
  readonly id: string
  /** Lifecycle state; only `idle` agents are compactable. */
  readonly status?: string
  /** Resolves at whole-agent quiescence; absent on fake snapshots that opt out of waiting. */
  readonly whenIdle?: () => Promise<void>
}

/** One candidate that will be compacted. */
export interface PlannedTarget<A> {
  readonly sessionId: string
  readonly source: 'session' | 'subagent'
  readonly agent: A
}

/** One candidate that will not be compacted, with the reason. */
export interface PlannedSkip {
  readonly sessionId: string
  readonly reason: BatchSkipReason
}

export interface ClassifyInput<A extends BatchAgentSnapshot> {
  readonly scope: BatchScope
  /** Session ids from `ctx.sessions.list()` (live, top-level). */
  readonly sessionIds: readonly string[]
  /** Child ids gathered from `ctx.subagents.listDescendants()` (already flattened). */
  readonly subagentIds: readonly string[]
  /** Live-agent lookup (`ctx.agents.get`); may return different snapshots across calls. */
  readonly resolveAgent: (sessionId: string) => A | undefined
  /** How long a `running` candidate may be waited out before skipping as `running`. */
  readonly idleTimeoutMs: number
  /** When already aborted, no idle waiting happens and running candidates skip at once. */
  readonly signal?: AbortSignal
}

export interface Classification<A> {
  readonly targets: readonly PlannedTarget<A>[]
  readonly skips: readonly PlannedSkip[]
}

/** `whenIdle` may reject (disposal races); the wait treats rejection as "still busy". */
function waitUntilIdle(
  agent: { readonly whenIdle?: () => Promise<void> },
  idleTimeoutMs: number,
): Promise<void> {
  if (agent.whenIdle === undefined || idleTimeoutMs <= 0) return Promise.resolve()
  const settled = agent.whenIdle().then(
    () => undefined,
    () => undefined,
  )
  const timeout = new Promise<void>((resolve) => {
    setTimeout(resolve, idleTimeoutMs)
  })
  return Promise.race([settled, timeout])
}

/**
 * Turn raw session/subagent ids into compactable targets and explained skips.
 *
 * Candidates are visited top-level-first so a live subagent session that also
 * appears in `ctx.sessions.list()` is compacted once, from the top-level
 * source; its subagent row then skips as `duplicate`. `running` candidates
 * get one concurrent idle wait capped at `idleTimeoutMs`, then a fresh
 * `resolveAgent` lookup decides.
 */
export async function classifyTargets<A extends BatchAgentSnapshot>(
  input: ClassifyInput<A>,
): Promise<Classification<A>> {
  const withSubagents = input.scope === 'subagents' || input.scope === 'all'
  const withSessions = input.scope === 'sessions' || input.scope === 'all'
  const candidates: { sessionId: string; source: 'session' | 'subagent' }[] = []
  if (withSessions) {
    for (const sessionId of input.sessionIds) candidates.push({ sessionId, source: 'session' })
  }
  if (withSubagents) {
    for (const sessionId of input.subagentIds) candidates.push({ sessionId, source: 'subagent' })
  }

  const seen = new Set<string>()
  const targets: PlannedTarget<A>[] = []
  const skips: PlannedSkip[] = []
  const waiting: { sessionId: string; source: 'session' | 'subagent' }[] = []

  for (const candidate of candidates) {
    if (seen.has(candidate.sessionId)) {
      skips.push({ sessionId: candidate.sessionId, reason: 'duplicate' })
      continue
    }
    seen.add(candidate.sessionId)
    const agent = input.resolveAgent(candidate.sessionId)
    if (agent === undefined) {
      skips.push({ sessionId: candidate.sessionId, reason: 'not-live' })
      continue
    }
    if (agent.status === 'running' && !input.signal?.aborted) {
      waiting.push(candidate)
      continue
    }
    if (agent.status === 'running') {
      skips.push({ sessionId: candidate.sessionId, reason: 'running' })
      continue
    }
    targets.push({ ...candidate, agent })
  }

  if (waiting.length > 0) {
    await Promise.all(
      waiting.map((candidate) => {
        const agent = input.resolveAgent(candidate.sessionId)
        return waitUntilIdle(agent ?? {}, input.idleTimeoutMs)
      }),
    )
  }
  for (const candidate of waiting) {
    const agent = input.resolveAgent(candidate.sessionId)
    if (agent === undefined) {
      skips.push({ sessionId: candidate.sessionId, reason: 'not-live' })
      continue
    }
    if (agent.status === 'running') {
      skips.push({ sessionId: candidate.sessionId, reason: 'running' })
      continue
    }
    targets.push({ ...candidate, agent })
  }

  return { targets, skips }
}

/** One executed candidate: a compaction result, an explained skip, or a failure message. */
export type AttemptOutcome<R> =
  | { readonly kind: 'done'; readonly value: R }
  | { readonly kind: 'skipped'; readonly reason: BatchSkipReason }
  | { kind: 'failed'; message: string }

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Run `worker` over `items` with at most `concurrency` promises in flight,
 * preserving input order in the results. A worker that throws becomes a
 * `failed` outcome for its own item; an aborted signal turns every not-yet-
 * started item into a `cancelled` skip (in-flight workers observe the signal
 * through the caller's own forwarding).
 */
export async function runBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  signal: AbortSignal | undefined,
  worker: (item: T) => Promise<AttemptOutcome<R>>,
): Promise<readonly AttemptOutcome<R>[]> {
  const limit = Math.max(1, Math.floor(concurrency) || 1)
  const results: AttemptOutcome<R>[] = Array.from({ length: items.length })
  let next = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      const item = items[index]
      if (item === undefined) continue
      if (signal?.aborted === true) {
        results[index] = { kind: 'skipped', reason: 'cancelled' }
        continue
      }
      try {
        results[index] = await worker(item)
      } catch (error) {
        results[index] = { kind: 'failed', message: errorMessage(error) }
      }
    }
  })
  await Promise.all(runners)
  return results
}
