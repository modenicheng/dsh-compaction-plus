import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CommandDefinition, CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import type { CompactionResult } from '@deepseek-ai/dsh-compaction'
import type { CompactAllReport } from '@modenicheng/dsh-compaction-batch'

import { createTestContext } from '../../../test/context.ts'
import {
  CommandCompactAllService,
  registerCommand,
  renderReport,
  runCompactAll,
  type CompactAllPort,
} from './index.ts'
import { COMPACT_ALL_USAGE, parseCompactAll } from './parse.ts'

describe('parseCompactAll', () => {
  it('defaults to all with no argument', () => {
    expect(parseCompactAll('')).toEqual({ ok: true, request: { scope: 'all' } })
    expect(parseCompactAll('   ')).toEqual({ ok: true, request: { scope: 'all' } })
  })

  it('reads each scope word', () => {
    expect(parseCompactAll('sessions')).toEqual({ ok: true, request: { scope: 'sessions' } })
    expect(parseCompactAll(' subagents ')).toEqual({ ok: true, request: { scope: 'subagents' } })
    expect(parseCompactAll('all')).toEqual({ ok: true, request: { scope: 'all' } })
  })

  it('rejects unknown scopes and stray arguments with usage text', () => {
    for (const input of ['everything', 'sessions subagents', 'all now']) {
      expect(parseCompactAll(input)).toEqual({ ok: false, message: COMPACT_ALL_USAGE })
    }
  })
})

describe('renderReport', () => {
  // The branded seq/id fields of a real CompactionResult are opaque; the
  // renderer only reads `shadowedSeqs.length`, so the fake is cast once.
  const outcome = {
    compactionId: 'c1',
    startSeq: 0,
    summarySeq: 1,
    endSeq: 2,
    summary: [],
    shadowedRange: { start: 0, end: 4 },
    shadowedSeqs: [0, 1, 2, 3, 4],
    shadowedTokenCount: 500,
  } as unknown as CompactionResult
  const report: CompactAllReport = {
    compacted: [{ sessionId: 's-1', outcome }],
    skipped: [
      { sessionId: 's-2', reason: 'running' },
      { sessionId: 'sub-1', reason: 'not-live' },
    ],
    failed: [{ sessionId: 's-3', message: 'the summarizer rejected the range' }],
  }

  it('renders one line per entry plus the summary', () => {
    const text = renderReport(report)
    expect(text).toContain('✓ s-1 compacted (5 items)')
    expect(text).toContain('– s-2 skipped (running)')
    expect(text).toContain('– sub-1 skipped (not-live)')
    expect(text).toContain('✗ s-3 failed (the summarizer rejected the range)')
    expect(text).toContain('done: 1 compacted, 2 skipped, 1 failed')
  })

  it('appends the nothing-compacted note only when failures exist alone', () => {
    expect(renderReport({ ...report, compacted: [] })).toContain('no session was compacted')
    expect(renderReport({ ...report, failed: [] })).not.toContain('no session was compacted')
  })
})

describe('runCompactAll', () => {
  function makePort(
    report: CompactAllReport,
    calls: { scopes: string[]; signals: (AbortSignal | undefined)[] } = { scopes: [], signals: [] },
  ): CompactAllPort {
    return {
      compactAll: async (request) => {
        calls.scopes.push(request.scope)
        calls.signals.push(request.signal)
        return report
      },
    }
  }

  const invocation = (rawInput: string): CommandInvocation =>
    ({
      commandId: 'command-test-1',
      agent: { id: 'session-current' } as unknown as Agent,
      rawInput,
      attachments: [],
      signal: new AbortController().signal,
    }) as unknown as CommandInvocation

  it('passes the parsed scope and the invocation signal through', async () => {
    const calls: { scopes: string[]; signals: (AbortSignal | undefined)[] } = {
      scopes: [],
      signals: [],
    }
    const result = await runCompactAll(
      invocation('subagents'),
      makePort(
        {
          compacted: [],
          skipped: [{ sessionId: 'a', reason: 'running' }],
          failed: [],
        },
        calls,
      ),
    )
    expect(result.kind).toBe('success')
    expect(calls.scopes).toEqual(['subagents'])
    expect(calls.signals).toHaveLength(1)
    expect(calls.signals[0]).toBeInstanceOf(AbortSignal)
  })

  it('answers malformed input with usage and runs nothing', async () => {
    const calls: { scopes: string[]; signals: (AbortSignal | undefined)[] } = {
      scopes: [],
      signals: [],
    }
    const result = await runCompactAll(
      invocation('bogus'),
      makePort(
        {
          compacted: [],
          skipped: [],
          failed: [],
        },
        calls,
      ),
    )
    expect(result).toEqual({ kind: 'error', text: COMPACT_ALL_USAGE })
    expect(calls.scopes).toEqual([])
  })

  it('returns kind error when nothing compacted but something failed', async () => {
    const result = await runCompactAll(
      invocation(''),
      makePort({
        compacted: [],
        skipped: [],
        failed: [{ sessionId: 's-1', message: 'boom' }],
      }),
    )
    expect(result.kind).toBe('error')
    expect(result.kind === 'error' && result.text).toContain('✗ s-1 failed (boom)')
  })

  it('stays a success when nothing failed, even with zero compacted', async () => {
    const result = await runCompactAll(
      invocation(''),
      makePort({
        compacted: [],
        skipped: [{ sessionId: 's-1', reason: 'nothing-to-compact' }],
        failed: [],
      }),
    )
    expect(result.kind).toBe('success')
  })
})

describe('registerCommand', () => {
  it('registers exactly compact-all and unregisters on dispose', () => {
    const registered: CommandDefinition[] = []
    const unregistered: string[] = []
    let effectDisposer: (() => void) | undefined
    const port: CompactAllPort = {
      compactAll: async () => ({ compacted: [], skipped: [], failed: [] }),
    }
    registerCommand(
      {
        effect: (execute: () => unknown): unknown => {
          effectDisposer = execute() as () => void
          return effectDisposer
        },
        commands: {
          register: (definition: CommandDefinition): (() => void) => {
            registered.push(definition)
            return () => {
              unregistered.push(definition.name)
            }
          },
        },
      } as unknown as Context,
      port,
    )
    expect(registered.map((definition) => definition.name)).toEqual(['compact-all'])
    expect(registered[0]?.description).toBeTypeOf('string')
    expect(registered[0]?.input?.hint).toContain('sessions|subagents|all')
    effectDisposer?.()
    expect(unregistered).toEqual(['compact-all'])
  })

  it('dispatches through the real handler path', async () => {
    const registered: CommandDefinition[] = []
    let effectDisposer: (() => void) | undefined
    const calls: string[] = []
    const port: CompactAllPort = {
      compactAll: async (request) => {
        calls.push(request.scope)
        return { compacted: [], skipped: [], failed: [] }
      },
    }
    registerCommand(
      {
        effect: (execute: () => unknown): unknown => {
          effectDisposer = execute() as () => void
          return effectDisposer
        },
        commands: {
          register: (definition: CommandDefinition): (() => void) => {
            registered.push(definition)
            return () => {}
          },
        },
      } as unknown as Context,
      port,
    )
    const handler = registered[0]?.handler
    if (handler === undefined) throw new Error('the compact-all definition has no handler')
    const result: CommandResult = await handler(invocation('sessions'))
    expect(calls).toEqual(['sessions'])
    expect(result.kind).toBe('success')
  })

  function invocation(rawInput: string): CommandInvocation {
    return {
      commandId: 'command-test-1',
      agent: { id: 'session-current' } as unknown as Agent,
      rawInput,
      attachments: [],
      signal: new AbortController().signal,
    } as unknown as CommandInvocation
  }
})

describe('CommandCompactAllService', () => {
  it('registers /compact-all through a real cordis context', () => {
    const { ctx } = createTestContext()
    const registered: CommandDefinition[] = []
    const provide = ctx as unknown as { provide(name: string, value: unknown): unknown }
    provide.provide('commands', {
      register: (definition: CommandDefinition): (() => void) => {
        registered.push(definition)
        return () => {}
      },
    })
    provide.provide('compactionBatch', {
      compactAll: async () => ({ compacted: [], skipped: [], failed: [] }),
    })
    void new CommandCompactAllService(ctx)
    expect(registered.map((definition) => definition.name)).toEqual(['compact-all'])
  })
})
