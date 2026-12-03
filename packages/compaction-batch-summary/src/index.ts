/**
 * `ctx.compactionBatchSummary` — SCAFFOLD ONLY.
 *
 * Status: scaffolded, see PLUGIN-SPLIT C2/C3 — **not implemented in this
 * milestone.** The real package will hook `agent/turn-stopping`, count this
 * turn's `tool/result` characters, and call
 * `ctx.compaction.compactRegion(start, end, agent, signal)` over the turn's
 * balanced surface range when they exceed `batchSummaryChars`, capturing the
 * expected `busy` compaction lock and skipping (see
 * `docs/unverified.md` V2: `compactRegion` at `turn-stopping` needs a spike
 * the plan schedules first). The milestone bundle installs this row with
 * `disabled: true`.
 *
 * The stub exists so the repository layout, the manifest rules and the
 * publish pipeline are exercised for all six packages. It provides an empty
 * service that only logs at activation; nothing else may be assumed.
 */

import Schema from '@deepseek-ai/schemastery'
import { Service, type Context } from '@deepseek-ai/cordis'

export const name = 'compaction-batch-summary'

/** No configuration yet; the real schema lands with the C3 implementation. */
export type BatchSummaryConfig = Record<string, never>

export const Config = Schema.object({})

declare module '@deepseek-ai/cordis' {
  interface Context {
    compactionBatchSummary: BatchSummaryService
  }
}

export class BatchSummaryService extends Service {
  static Config = Config

  constructor(
    ctx: Context,
    public readonly config: BatchSummaryConfig = {} as BatchSummaryConfig,
  ) {
    super(ctx, 'compactionBatchSummary')
  }

  /**
   * The lifecycle body the Loader runs after construction (cordis calls
   * `[Service.init]`). The real `agent/turn-stopping` listener will register
   * here.
   */
  async start(): Promise<void> {
    this.ctx.logger.info('compaction-batch-summary: not implemented in this milestone')
  }

  protected async [Service.init](): Promise<void> {
    await this.start()
  }
}

export default BatchSummaryService
