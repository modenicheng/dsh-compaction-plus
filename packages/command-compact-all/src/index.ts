/**
 * The `/compact-all` human command over the batch compactor.
 *
 * The plugin registers one definition on the harness command registry
 * (`ctx.commands`) and answers each invocation from `ctx.compactionBatch`:
 * one line per session (`✓ compacted (N items)` / `– skipped (reason)` /
 * `✗ failed (message)`) plus a summary line. The dispatching UI renders the
 * returned text.
 *
 * Harness facts this file relies on (read from the installed
 * `@deepseek-ai/dsh-commands@0.2.2-rc.5` declarations, not guessed):
 * - `CommandRuntime.register(definition)` returns the disposer that
 *   unregisters that definition;
 * - a handler receives one `CommandInvocation` (`commandId`, `agent`,
 *   `rawInput`, `attachments`, `signal`) and returns `{ kind: 'success',
 *   text? }` or `{ kind: 'error', text }`.
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import type { CompactAllReport } from '@modenicheng/dsh-compaction-batch'

import { parseCompactAll } from './parse.ts'

export const name = 'command-compact-all'

const MESSAGES = {
  description: 'Compact every idle session (and their subagents) in one batch',
  inputHint: '[sessions|subagents|all]',
  header: (scope: string): string => `compacting (scope: ${scope})`,
  compacted: (sessionId: string, items: number): string =>
    `✓ ${sessionId} compacted (${String(items)} items)`,
  skipped: (sessionId: string, reason: string): string => `– ${sessionId} skipped (${reason})`,
  failed: (sessionId: string, message: string): string => `✗ ${sessionId} failed (${message})`,
  summary: (compacted: number, skipped: number, failed: number): string =>
    `done: ${String(compacted)} compacted, ${String(skipped)} skipped, ${String(failed)} failed`,
  nothingCompacted: 'no session was compacted; see the failures above',
}

/** The batch service slice the command needs — narrow so tests can fake it. */
export interface CompactAllPort {
  compactAll(request: {
    readonly scope: 'sessions' | 'subagents' | 'all'
    readonly signal?: AbortSignal
  }): Promise<CompactAllReport>
}

/** Render one compactAll report as the command's text answer. */
export function renderReport(report: CompactAllReport): string {
  const lines: string[] = []
  for (const entry of report.compacted) {
    lines.push(MESSAGES.compacted(entry.sessionId, entry.outcome.shadowedSeqs.length))
  }
  for (const entry of report.skipped) {
    lines.push(MESSAGES.skipped(entry.sessionId, entry.reason))
  }
  for (const entry of report.failed) {
    lines.push(MESSAGES.failed(entry.sessionId, entry.message))
  }
  lines.push(MESSAGES.summary(report.compacted.length, report.skipped.length, report.failed.length))
  if (report.compacted.length === 0 && report.failed.length > 0) {
    lines.push(MESSAGES.nothingCompacted)
  }
  return lines.join('\n')
}

/** Run `/compact-all` for one parsed invocation against the batch port. */
export async function runCompactAll(
  invocation: CommandInvocation,
  port: CompactAllPort,
): Promise<CommandResult> {
  const parsed = parseCompactAll(invocation.rawInput)
  if (!parsed.ok) return { kind: 'error', text: parsed.message }
  const report = await port.compactAll({ scope: parsed.request.scope, signal: invocation.signal })
  if (report.compacted.length === 0 && report.failed.length > 0) {
    return {
      kind: 'error',
      text: `${MESSAGES.header(parsed.request.scope)}\n${renderReport(report)}`,
    }
  }
  return {
    kind: 'success',
    text: `${MESSAGES.header(parsed.request.scope)}\n${renderReport(report)}`,
  }
}

/**
 * Register `/compact-all` inside one effect, so the plugin's teardown
 * unregisters exactly this definition. Kept as a plain function over a narrow
 * `ctx` face so tests can drive it without a real cordis context.
 */
export function registerCommand(ctx: Context, port: CompactAllPort): void {
  ctx.effect(() => {
    const dispose = ctx.commands.register({
      name: 'compact-all',
      description: MESSAGES.description,
      input: { hint: MESSAGES.inputHint },
      handler: (invocation) => runCompactAll(invocation, port),
    })
    return () => {
      dispose()
    }
  }, 'command-compact-all: /compact-all')
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    commandCompactAll: CommandCompactAllService
  }
}

/**
 * Registers the batch compaction command for the composed profile. The batch
 * service is declared as an injection so cordis starts it first; the command
 * itself is registered inside one effect-scoped registration.
 */
export class CommandCompactAllService extends Service {
  static inject = ['commands', 'compactionBatch']

  constructor(ctx: Context) {
    super(ctx, 'commandCompactAll')
    registerCommand(ctx, {
      compactAll: (request) => ctx.compactionBatch.compactAll(request),
    })
  }
}

export default CommandCompactAllService
export * from './parse.ts'
