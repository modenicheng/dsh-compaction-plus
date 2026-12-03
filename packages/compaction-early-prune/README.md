# `@modenicheng/dsh-compaction-early-prune`

English | [中文](README.zh.md)

`ctx.compactionEarlyPrune` — the low-pressure rung of the compaction ladder.
At every `agent/pre-step` the service measures the session's latest request
pressure with `ctx.tokenMeter`; when the ratio sits inside
`[pruneThresholdRatio, compactionThresholdRatio)` and the surface has changed
since this plugin's last prune, it asks `ctx.toolResultPruner.pruneSession()`
to rewrite oversized tool results in place — model-free, no summary, before
the summarizing compaction is ever needed. The listener never owns the step
decision: it always returns `next()`.

See the repository [README](../../README.md) and
[docs/DETAIL.md](../../packages/compaction-plus-bundle/docs/DETAIL.md) for the
user-facing behavior.

## Config

| Field                      | Default                                                                 | Meaning                                                                                       |
| -------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `pruneThresholdRatio`      | `0.6`                                                                   | Lower edge of the prune band (fraction of the context window)                                 |
| `compactionThresholdRatio` | `0.8`                                                                   | Fallback upper edge; unused when the compaction provider exposes its own configured threshold |
| `oncePerRequestSeries`     | `true`                                                                  | Prune a request series (unchanged measured revision) at most once                             |
| `markerTemplate`           | `[pruned early; use session_event_read seq=<seq> to read the original]` | **Reserved.** The installed pruner owns the marker text; see `docs/unverified.md` (V3)        |

## Facts the implementation relies on

- The band rule is pure: `src/policy.ts` (`shouldPruneEarly`), table-driven
  tests cover below-band / in-band / at-or-above / unchanged-surface.
- The surface revision is the token meter's `logRevision` (the durable-tail
  revision at measurement time), not a field named `contentGeneration` — the
  rc.5 `TokenMeasurement` carries no such field. See `docs/unverified.md` (V1).
- The pruner is resolved **in the acting agent's own scope** at call time
  (`agent.ctx.get('toolResultPruner')`): the web template mounts it inside the
  agent preset's isolated group, so the root context has no
  `toolResultPruner` service and the package injects only `tokenMeter`. An
  agent scope without the pruner skips as `pruner-unavailable`.
- The compaction threshold is read defensively off the agent scope's
  `ctx.compaction` provider (`BasicCompactionEngine` exposes
  `config.thresholdRatio`; the abstract face does not), falling back to
  `Config.compactionThresholdRatio`.
- The pre-step listener registers with `{ prepend: true }` so it is considered
  before the shipped compaction provider's own pre-step listeners, regardless
  of patch-layer activation order.
- A pruner or meter failure is logged and never blocks the agent's step.
