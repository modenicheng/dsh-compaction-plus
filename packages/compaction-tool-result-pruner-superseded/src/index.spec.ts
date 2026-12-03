import { describe, expect, it, vi } from 'vitest'
import { Service } from '@deepseek-ai/cordis'

import { createTestContext } from '../../../test/context.ts'
import { SupersededToolResultPrunerService } from './index.ts'

describe('SupersededToolResultPrunerService', () => {
  it('registers under ctx.toolResultPrunerSuperseded with an empty config', () => {
    const { ctx } = createTestContext()
    const service = new SupersededToolResultPrunerService(ctx)
    expect(service.name).toBe('toolResultPrunerSuperseded')
    expect(service.config).toEqual({})
  })

  it('start() resolves and logs the not-implemented notice', async () => {
    const { ctx } = createTestContext()
    const info = vi.spyOn(ctx.logger, 'info').mockImplementation(() => {})
    const service = new SupersededToolResultPrunerService(ctx)
    await expect(service.start()).resolves.toBeUndefined()
    expect(info).toHaveBeenCalledWith(
      'compaction-tool-result-pruner-superseded: not implemented in this milestone',
    )
  })

  it('runs start() through the cordis post-construction init hook', async () => {
    const { ctx } = createTestContext()
    const info = vi.spyOn(ctx.logger, 'info').mockImplementation(() => {})
    const service = new SupersededToolResultPrunerService(ctx)
    // `Service.init` is the symbol the Loader invokes; it must reach start().
    const init = (service as unknown as Record<symbol, () => Promise<void>>)[Service.init]
    if (init === undefined) throw new Error('Service.init is not defined')
    await expect(init.call(service)).resolves.toBeUndefined()
    expect(info).toHaveBeenCalledTimes(1)
  })
})
