/**
 * `/compact-all` grammar: `[sessions|subagents|all]`, defaulting to `all`.
 *
 * The command is typed by hand, so the grammar is small and must be exact:
 * anything other than the three scope words (or stray arguments) is a usage
 * message, never a silent batch run.
 */

import type { BatchScope } from '@modenicheng/dsh-compaction-batch'

export const COMPACT_ALL_USAGE = 'usage: /compact-all [sessions|subagents|all]'

export type Parse<T> =
  | { readonly ok: true; readonly request: T }
  | { readonly ok: false; readonly message: string }

/** `/compact-all [sessions|subagents|all]` — no scope word means `all`. */
export function parseCompactAll(rawInput: string): Parse<{ readonly scope: BatchScope }> {
  const words = rawInput
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '')
  if (words.length === 0) return { ok: true, request: { scope: 'all' } }
  if (words.length > 1) return { ok: false, message: COMPACT_ALL_USAGE }
  const word = words[0]
  if (word === 'sessions' || word === 'subagents' || word === 'all') {
    return { ok: true, request: { scope: word } }
  }
  return { ok: false, message: COMPACT_ALL_USAGE }
}
