/**
 * `ctx.compactionBatch` — enumerate live sessions and subagent trees and
 * compact each idle agent through the harness compaction seam.
 *
 * Harness facts this file relies on (read from the installed
 * `@deepseek-ai/dsh-compaction@0.2.2-rc.5`, `@deepseek-ai/dsh-session`,
 * `@deepseek-ai/dsh-agent` and `@deepseek-ai/dsh-subagent` declarations, and
 * from the composed web-template dump, not guessed):
 * - `CompactionEngine.compactNow(agent, signal, sourceCommandId?)` requires an
 *   idle agent (`ManualCompactAgentContext`), takes a REQUIRED signal, and
 *   resolves `CompactionResult | null`; expected failures surface as a thrown
 *   `ManualCompactionError` with `code: 'busy' | 'cancelled' | 'changed' |
 *   'summary' | 'commit' | 'persistence'` — busy/cancelled are skips, the
 *   rest are failures;
 * - the compaction engine is AGENT-SCOPED in the shipped web template: the
 *   preset group mounts `compaction-basic` per agent with
 *   `isolate: { compaction: true }`, so this service injects only
 *   `sessions` + `agents` and resolves `agent.ctx.get('compaction')` at call
 *   time (an agent scope without the engine skips as
 *   `compaction-unavailable`);
 * - `ctx.sessions.list()` returns the live sessions only;
 * - `ctx.agents.get(id)` returns the live agent or `undefined`;
 * - `ctx.subagents.listDescendants(rootSessionId, signal?)` enumerates a
 *   subagent tree; child rows carry `{ kind: 'child', id }` and diagnostic
 *   rows `kind: 'diagnostic'` (skipped here);
 * - the subagent service is optional: it is read with `ctx.get('subagents')`,
 *   never with a static inject, so this package stays loadable in a profile
 *   that lacks it.
 */

import Schema from '@deepseek-ai/schemastery'
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  ManualCompactionError,
  type CompactionResult,
  type ManualCompactAgentContext,
} from '@deepseek-ai/dsh-compaction'

import {
  classifyTargets,
  errorMessage,
  runBounded,
  type AttemptOutcome,
  type BatchAgentSnapshot,
  type BatchScope,
} from './plan.ts'

export const name = 'compaction-batch'

export interface CompactionBatchConfig {
  /** Compaction calls in flight; `1` serializes the whole batch. */
  concurrency: number
  /** Also enumerate `ctx.subagents.listDescendants()` of every top-level session. */
  includeSubagents: boolean
  /** How long a `running` candidate is waited out (via `agent.whenIdle()`) before skipping. */
  idleTimeoutMs: number
}

export const Config: Schema<CompactionBatchConfig> = Schema.object({
  concurrency: Schema.number().min(1).default(2),
  includeSubagents: Schema.boolean().default(true),
  idleTimeoutMs: Schema.number().min(0).default(5000),
})

export interface CompactAllRequest {
  /** Which candidates to enumerate; `all` is the caller's explicit default. */
  readonly scope: BatchScope
  /** Forwarded to descendant listing and every `compactNow` call. */
  readonly signal?: AbortSignal
}

export interface CompactedEntry {
  readonly sessionId: string
  /** `null` never appears here: a `null` compaction result skips as `nothing-to-compact`. */
  readonly outcome: CompactionResult
}

export interface SkippedEntry {
  readonly sessionId: string
  readonly reason: string
}

export interface FailedEntry {
  readonly sessionId: string
  readonly message: string
}

export interface CompactAllReport {
  readonly compacted: readonly CompactedEntry[]
  readonly skipped: readonly SkippedEntry[]
  readonly failed: readonly FailedEntry[]
}

/** One subagent-tree listing row, narrowed to what the planner reads. */
export interface SubagentRow {
  readonly kind: string
  readonly id: string
}

/**
 * The agent face the batch acts on: the compaction seam's
 * `ManualCompactAgentContext` (session, routing options, `runMaintenance`)
 * plus the registry identity, the lifecycle status the planner reads, the
 * idle wait, and the agent's own context. The real `Agent` satisfies this
 * structurally.
 */
export type BatchAgent = ManualCompactAgentContext & BatchAgentSnapshot & { readonly ctx: Context }

/** Compile-time proof that the harness `Agent` satisfies the batch face. */
type AssertAgentIsBatchAgent = Agent extends BatchAgent ? true : never
const agentSatisfiesBatchFace: AssertAgentIsBatchAgent = true
void agentSatisfiesBatchFace

/** The compaction slice of one agent's own scope. */
export interface AgentCompaction {
  compactNow(agent: BatchAgent, signal: AbortSignal): Promise<CompactionResult | null>
}

/**
 * The narrow slice of the harness the batch touches, built once from the
 * context so tests can fake every service without a real profile.
 */
export interface CompactionSeams {
  readonly sessions: { list(): readonly { id: string }[] }
  readonly agents: { get(id: string): BatchAgent | undefined }
  /**
   * Resolve the compaction engine in the agent's OWN scope, at call time.
   * The web template mounts `compaction-basic` inside each agent's preset
   * group (isolated per agent), so the root context has no `compaction`
   * service and a static inject would never satisfy — the same reason the
   * shipped `dsh-command-compact` is agent-scoped.
   */
  readonly compactionFor: (agent: BatchAgent) => AgentCompaction | undefined
  /** Optional: the subagent runtime when the profile provides one. */
  readonly subagents:
    | {
        listDescendants(
          rootSessionId: string,
          signal?: AbortSignal,
        ): Promise<readonly SubagentRow[]>
      }
    | undefined
}

/** Build the seams from the real harness services. */
export function harnessSeams(ctx: Context): CompactionSeams {
  return {
    // `subagents` is an optional service: read through ctx.get, never injected.
    subagents: ctx.get('subagents') as CompactionSeams['subagents'],
    sessions: ctx.sessions,
    agents: ctx.agents,
    // `compaction` is agent-scoped in the shipped web template: resolve it in
    // each agent's own scope at call time, never at the root.
    compactionFor: (agent) => agent.ctx.get('compaction'),
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    compactionBatch: CompactionBatchService
  }
}

/**
 * Enumerates sessions and subagent trees and compacts each idle agent with a
 * bounded concurrency. Enumeration and limiting live in `src/plan.ts` so they
 * are unit-tested without a harness; this service only wires the harness
 * seams and interprets `ManualCompactionError`.
 */
export class CompactionBatchService extends Service {
  static inject = ['sessions', 'agents']
  /** The schema the registry validates composition config against (read off the class). */
  static Config = Config

  private readonly seams: CompactionSeams

  constructor(
    ctx: Context,
    public readonly config: CompactionBatchConfig,
  ) {
    super(ctx, 'compactionBatch')
    this.seams = harnessSeams(ctx)
  }

  async compactAll(request: CompactAllRequest): Promise<CompactAllReport> {
    const scope = request.scope
    const signal = request.signal
    const effectiveSignal = signal ?? new AbortController().signal
    const subagentIds = await this.collectSubagentIds(scope, effectiveSignal)
    const sessionIds = this.seams.sessions.list().map((session) => session.id)

    const { targets, skips } = await classifyTargets({
      scope,
      sessionIds,
      subagentIds,
      resolveAgent: (sessionId) => this.seams.agents.get(sessionId),
      idleTimeoutMs: this.config.idleTimeoutMs,
      signal: effectiveSignal,
    })

    const outcomes = await runBounded(targets, this.config.concurrency, effectiveSignal, (target) =>
      this.compactOne(target.agent, effectiveSignal),
    )

    const compacted: CompactedEntry[] = []
    const skipped: SkippedEntry[] = [...skips]
    const failed: FailedEntry[] = []
    for (const [index, target] of targets.entries()) {
      const outcome: AttemptOutcome<CompactionResult> | undefined = outcomes[index]
      if (outcome === undefined) continue
      if (outcome.kind === 'done') {
        compacted.push({ sessionId: target.sessionId, outcome: outcome.value })
      } else if (outcome.kind === 'skipped') {
        skipped.push({ sessionId: target.sessionId, reason: outcome.reason })
      } else {
        failed.push({ sessionId: target.sessionId, message: outcome.message })
      }
    }
    return { compacted, skipped, failed }
  }

  /**
   * One `compactNow` call with the seam's failure vocabulary: `busy` and
   * `cancelled` are skips (the agent got busy or the caller aborted), an
   * agent scope without a compaction engine skips as
   * `compaction-unavailable`, every other expected compaction failure or
   * unexpected throw is a failure, and a `null` result — no safe useful
   * range — skips as `nothing-to-compact`.
   */
  private async compactOne(
    agent: BatchAgent,
    signal: AbortSignal,
  ): Promise<AttemptOutcome<CompactionResult>> {
    const compaction = this.seams.compactionFor(agent)
    if (compaction === undefined) return { kind: 'skipped', reason: 'compaction-unavailable' }
    try {
      const outcome = await compaction.compactNow(agent, signal)
      if (outcome === null) return { kind: 'skipped', reason: 'nothing-to-compact' }
      return { kind: 'done', value: outcome }
    } catch (error) {
      if (
        error instanceof ManualCompactionError &&
        (error.code === 'busy' || error.code === 'cancelled')
      ) {
        return { kind: 'skipped', reason: error.code }
      }
      throw error
    }
  }

  /**
   * Descendant ids for the requested scope. Listing runs concurrently over
   * the live sessions; a failing branch is logged and skipped (its ids are
   * simply absent) so one unreadable catalog cannot fail the whole batch.
   */
  private async collectSubagentIds(scope: BatchScope, signal: AbortSignal): Promise<string[]> {
    if (!this.config.includeSubagents || scope === 'sessions') return []
    const subagents = this.seams.subagents
    if (subagents === undefined) {
      if (scope === 'subagents') {
        this.ctx.logger.warn(
          'compaction-batch: scope "subagents" requested but no subagents service is installed',
        )
      }
      return []
    }
    const roots = this.seams.sessions.list().map((session) => session.id)
    const settled = await Promise.allSettled(
      roots.map((root) => subagents.listDescendants(root, signal)),
    )
    const ids: string[] = []
    for (const branch of settled) {
      if (branch.status !== 'fulfilled') {
        this.ctx.logger.warn(
          'compaction-batch: listing descendants failed: %s',
          errorMessage(branch.reason),
        )
        continue
      }
      for (const row of branch.value) {
        if (row.kind === 'child') ids.push(row.id)
      }
    }
    return ids
  }
}

export default CompactionBatchService
export * from './plan.ts'
