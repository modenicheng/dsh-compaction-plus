# `@modenicheng/dsh-command-compact-all`

English | [中文](README.zh.md)

Registers the human command `/compact-all [sessions|subagents|all]` (default
`all`) on `ctx.commands` and answers each invocation from
`ctx.compactionBatch.compactAll({ scope, signal: invocation.signal })`.

See the repository [README](../../README.md) and
[docs/DETAIL.md](../../packages/compaction-plus-bundle/docs/DETAIL.md) for the
user-facing behavior.

## Output

One line per session plus a summary:

```text
✓ <session-id> compacted (N items)   // N = shadowed surface nodes of the compaction
– <session-id> skipped (reason)      // running · not-live · duplicate · busy · cancelled ·
                                     // compaction-unavailable · nothing-to-compact
✗ <session-id> failed (message)
done: N compacted, N skipped, N failed
```

When nothing was compacted and at least one session failed, the command
settles as `kind: 'error'`; a fully-skipped or fully-successful batch is a
success.

The grammar lives in `src/parse.ts` (scope word only, no stray arguments) and
is unit-tested without a harness; the rendering lives in `src/index.ts`
(`renderReport`).
