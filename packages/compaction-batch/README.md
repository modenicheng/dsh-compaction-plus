# `@modenicheng/dsh-compaction-batch`

English | [中文](README.zh.md)

`ctx.compactionBatch.compactAll({ scope, signal })` enumerates sessions, waits
out briefly-busy agents, and compacts each idle agent through the harness
compaction seam with a bounded concurrency.

See the repository [README](../../README.md) and
[docs/DETAIL.md](../../packages/compaction-plus-bundle/docs/DETAIL.md) for
the user-facing behavior.

## Config

| Field              | Default | Meaning                                                                                |
| ------------------ | ------- | -------------------------------------------------------------------------------------- |
| `concurrency`      | `2`     | Compaction calls in flight; `1` serializes the whole batch                             |
| `includeSubagents` | `true`  | Also enumerate `ctx.subagents.listDescendants()` of every live top-level session       |
| `idleTimeoutMs`    | `5000`  | How long a `running` agent is waited out (via `agent.whenIdle()`) before being skipped |

## `compactAll` result

```text
compacted: [{ sessionId, outcome }]  // one CompactionResult each
skipped:   [{ sessionId, reason }]   // see the reason list below
failed:    [{ sessionId, message }]
```

Skip reasons: `not-live` · `running` · `duplicate` · `busy` · `cancelled` ·
`compaction-unavailable` · `nothing-to-compact`.

- `scope: 'sessions' | 'subagents' | 'all'` selects the enumeration source.
- A session id reachable from both sources is compacted once (top-level wins);
  its second row skips as `duplicate`.
- The compaction engine is resolved **in each agent's own scope** at call time
  (`agent.ctx.get('compaction')`): the web template mounts `compaction-basic`
  inside the agent preset's isolated group, so the root context has no
  `compaction` service. An agent scope without the engine skips as
  `compaction-unavailable`.
- A `busy`/`cancelled` `ManualCompactionError` from `compactNow` is a skip;
  every other compaction failure is a `failed` entry with the error message.
- A `null` compaction result (no safe useful range) skips as
  `nothing-to-compact`.

The enumeration, idle-waiting and the concurrency limiter are pure functions
in `src/plan.ts`, unit-tested without a harness; this package ships no
automatic trigger — it only runs when something calls `compactAll`
(the `/compact-all` command of `@modenicheng/dsh-command-compact-all`).
