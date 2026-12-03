/**
 * `ctx.toolResultPrunerSuperseded` — SCAFFOLD ONLY.
 *
 * Status: scaffolded, see PLUGIN-SPLIT C2/C3 — **not implemented in this
 * milestone.** The real package will provide an alternative `ToolResultPruner`
 * (superseded selection over the basic size rules: read-after-edit,
 * failed-then-succeeded, identical-repeat; a `protectedRecentTurns` guard and
 * a configurable `placeholderTemplate`), mutually exclusive with the shipped
 * `@deepseek-ai/dsh-compaction-tool-result-pruner` because the
 * `ctx.toolResultPruner` seam is a singleton. The milestone bundle installs
 * this row with `disabled: true`, so the shipped pruner stays active.
 *
 * The stub exists so the repository layout, the manifest rules and the
 * publish pipeline are exercised for all six packages. It provides an empty
 * service that only logs at activation; nothing else may be assumed.
 */

import Schema from '@deepseek-ai/schemastery'
import { Service, type Context } from '@deepseek-ai/cordis'

export const name = 'compaction-tool-result-pruner-superseded'

/** No configuration yet; the real schema lands with the C2 implementation. */
export type SupersededPrunerConfig = Record<string, never>

export const Config = Schema.object({})

declare module '@deepseek-ai/cordis' {
  interface Context {
    toolResultPrunerSuperseded: SupersededToolResultPrunerService
  }
}

export class SupersededToolResultPrunerService extends Service {
  static Config = Config

  constructor(
    ctx: Context,
    public readonly config: SupersededPrunerConfig = {} as SupersededPrunerConfig,
  ) {
    super(ctx, 'toolResultPrunerSuperseded')
  }

  /**
   * The lifecycle body the Loader runs after construction (cordis calls
   * `[Service.init]`). The real provider will implement the pruner here.
   */
  async start(): Promise<void> {
    this.ctx.logger.info(
      'compaction-tool-result-pruner-superseded: not implemented in this milestone',
    )
  }

  protected async [Service.init](): Promise<void> {
    await this.start()
  }
}

export default SupersededToolResultPrunerService
