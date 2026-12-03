/**
 * `ctx.compactionEarlyPrune` — the low-pressure rung of the compaction ladder.
 *
 * On every `agent/pre-step` (a serial waterfall: this listener never owns the
 * decision and always returns `next()`), the service measures the session's
 * latest request pressure with `ctx.tokenMeter`. When the ratio sits inside
 * `[pruneThresholdRatio, compactionThresholdRatio)` and
 * `oncePerRequestSeries` sees a changed surface, it asks
 * `ctx.toolResultPruner.pruneSession(session)` to rewrite oversized tool
 * results in place — model-free, no summary, before the summarizing
 * compaction is ever needed. It never prunes below the prune threshold and
 * never prunes at or above the compaction threshold.
 *
 * Harness facts this file relies on (read from the installed
 * `@deepseek-ai/dsh-token-meter@0.2.2-rc.5`, `@deepseek-ai/dsh-agent`,
 * `@deepseek-ai/dsh-compaction` and
 * `@deepseek-ai/dsh-compaction-tool-result-pruner` declarations, not guessed):
 * - `agent/pre-step` is a waterfall: `({ agent, messages, turn, step, signal,
 *   modelSelection }, next) => Promise<PreStepDecision>`; a listener that does
 *   not decide returns `next()`;
 * - `TokenMeter.measure(session)` returns `totalTokens` (request pressure)
 *   and `logRevision` (the durable-tail revision — the "surface changed"
 *   marker this package tracks between prunes);
 * - `TokenMeter.contextPressure(session).contextWindow` is the newest known
 *   route capacity; absent until a route advertises one;
 * - `ToolResultPruner.pruneSession(session)` is synchronous, rewrites the
 *   current surface in place, and owns the replacement marker text itself;
 *   it is AGENT-SCOPED in the shipped web template — the preset group mounts
 *   `tool-result-pruner` per agent with `isolate: { toolResultPruner: true }`,
 *   so this service injects only `tokenMeter` and resolves
 *   `agent.ctx.get('toolResultPruner')` at call time;
 * - the compaction provider's threshold is NOT on the abstract
 *   `CompactionEngine` face — the concrete `BasicCompactionEngine` exposes a
 *   resolved `config.thresholdRatio` (default 0.8), which this package reads
 *   defensively (in the agent's own scope) and falls back to
 *   `Config.compactionThresholdRatio`.
 *
 * `Config.markerTemplate` is reserved: the installed pruner owns the
 * replacement marker text, so this field has no runtime effect until a
 * configurable pruner (PLUGIN-SPLIT C2) ships. See `docs/unverified.md`.
 */

import Schema from '@deepseek-ai/schemastery'
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import type { PruneResult } from '@deepseek-ai/dsh-compaction-tool-result-pruner'
import type { TokenMeasurement } from '@deepseek-ai/dsh-token-meter'

import { pressureRatio, shouldPruneEarly } from './policy.ts'

export const name = 'compaction-early-prune'

export interface EarlyPruneConfig {
  /** Lower edge of the prune band, as a fraction of the context window. */
  pruneThresholdRatio: number
  /**
   * Fallback upper edge, used only when the installed compaction provider
   * does not expose its own configured threshold.
   */
  compactionThresholdRatio: number
  /** Prune a given request series (unchanged surface revision) at most once. */
  oncePerRequestSeries: boolean
  /**
   * Reserved. The marker text is owned by the installed tool-result pruner
   * (`PRUNE_MARKER`); this field takes effect once a configurable pruner
   * replaces the shipped one (PLUGIN-SPLIT C2).
   */
  markerTemplate: string
}

export const Config: Schema<EarlyPruneConfig> = Schema.object({
  pruneThresholdRatio: Schema.number().min(0).max(1).default(0.6),
  compactionThresholdRatio: Schema.number().min(0).max(1).default(0.8),
  oncePerRequestSeries: Schema.boolean().default(true),
  markerTemplate: Schema.string().default(
    '[pruned early; use session_event_read seq=<seq> to read the original]',
  ),
})

/**
 * The narrow slice of the harness the policy touches, built once from the
 * context so tests can fake every service without a real profile.
 */
export interface EarlyPruneSeams {
  readonly measure: (session: Session) => Pick<TokenMeasurement, 'totalTokens' | 'logRevision'>
  readonly contextWindow: (session: Session) => number | undefined
  /**
   * Resolve the pruner in the agent's OWN scope, at call time. The web
   * template mounts `tool-result-pruner` inside each agent's preset group
   * (isolated per agent), so the root context has no `toolResultPruner`
   * service and a static inject would never satisfy.
   */
  readonly prunerFor: (agent: Agent) => { pruneSession(session: Session): PruneResult } | undefined
  /** The agent scope's compaction provider threshold, when it exposes one. */
  readonly compactionThresholdFor: (agent: Agent) => number | undefined
}

/**
 * Read the concrete compaction provider's configured pressure threshold. The
 * abstract `CompactionEngine` face declares no threshold; the shipped
 * `BasicCompactionEngine` resolves one into `config.thresholdRatio`. Reading
 * it defensively keeps this package correct against any provider.
 */
export function configuredCompactionThreshold(engine: unknown): number | undefined {
  const config = (engine as { config?: { thresholdRatio?: unknown } } | undefined)?.config
  const ratio = config?.thresholdRatio
  if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) return undefined
  return ratio
}

/** Build the seams from the real harness services. */
export function harnessSeams(ctx: Context): EarlyPruneSeams {
  return {
    measure: (session) => ctx.tokenMeter.measure(session),
    contextWindow: (session) => ctx.tokenMeter.contextPressure(session).contextWindow,
    // Per-agent scope: the pruner and the compaction engine live in the
    // agent's preset group, not at the root. Optional reads, never injects.
    prunerFor: (agent) => agent.ctx.get('toolResultPruner'),
    compactionThresholdFor: (agent) => configuredCompactionThreshold(agent.ctx.get('compaction')),
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    compactionEarlyPrune: CompactionEarlyPruneService
  }
}

/**
 * Runs the prune policy at every pre-step. The band decision is pure
 * (`src/policy.ts`, table-driven tests); this service only measures, decides,
 * prunes, and always hands the step on with `next()`.
 */
export class CompactionEarlyPruneService extends Service {
  static inject = ['tokenMeter']
  /** The schema the registry validates composition config against (read off the class). */
  static Config = Config

  private readonly seams: EarlyPruneSeams
  /** Session id → meter revision at this plugin's last prune of that session. */
  private readonly lastPruneRevisions = new Map<string, number>()

  constructor(
    ctx: Context,
    public readonly config: EarlyPruneConfig,
  ) {
    super(ctx, 'compactionEarlyPrune')
    this.seams = harnessSeams(ctx)
    // Order matters (PLUGIN-SPLIT C1): the prune must be considered before the
    // compaction provider's own pre-step listeners. This plugin activates in a
    // later patch layer than the shipped compaction row, so plain registration
    // would sort it after; `prepend` puts this listener at the front of the
    // waterfall instead.
    ctx.on(
      'agent/pre-step',
      async (payload, next): Promise<PreStepDecision> => {
        await this.pruneIfDue(payload.agent)
        return next()
      },
      { prepend: true },
    )
  }

  /**
   * Measure, decide, and prune when the band rule says so. A pruner or meter
   * failure must never block the agent's step: it is logged and the step
   * continues unchanged.
   */
  private async pruneIfDue(agent: Agent): Promise<void> {
    try {
      await this.evaluate(agent)
    } catch (error) {
      this.ctx.logger.warn(
        'compaction-early-prune: pre-step evaluation failed for %s: %s',
        agent.id,
        error instanceof Error ? error.message : String(error),
      )
    }
  }

  /** One policy evaluation; exposed for tests and future callers. */
  async evaluate(agent: Agent): Promise<{ pruned: boolean; reason: string }> {
    const session = agent.session
    const pruner = this.seams.prunerFor(agent)
    if (pruner === undefined) return { pruned: false, reason: 'pruner-unavailable' }
    const measurement = this.seams.measure(session)
    const window = this.seams.contextWindow(session)
    const ratio = pressureRatio(measurement.totalTokens, window)
    const decision = shouldPruneEarly({
      ratio,
      pruneThresholdRatio: this.config.pruneThresholdRatio,
      compactionThresholdRatio:
        this.seams.compactionThresholdFor(agent) ?? this.config.compactionThresholdRatio,
      oncePerRequestSeries: this.config.oncePerRequestSeries,
      lastPruneRevision: this.lastPruneRevisions.get(session.id),
      currentRevision: measurement.logRevision,
    })
    if (decision.action === 'skip') return { pruned: false, reason: decision.reason }
    pruner.pruneSession(session)
    this.lastPruneRevisions.set(session.id, measurement.logRevision)
    return { pruned: true, reason: 'in-band' }
  }
}

export default CompactionEarlyPruneService
export * from './policy.ts'
