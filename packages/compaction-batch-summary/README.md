# `@modenicheng/dsh-compaction-batch-summary`

English | [中文](README.zh.md)

> **Status: scaffolded, see PLUGIN-SPLIT C2/C3.** Not implemented in this
> milestone. The bundle installs this package **disabled** so the layout,
> manifest rules and publish pipeline are exercised without changing behavior.

## What the real package will own

An `agent/turn-stopping` listener that counts this turn's `tool/result`
characters and, above `batchSummaryChars`, calls
`ctx.compaction.compactRegion(start, end, agent, signal)` over the turn's
balanced surface range — capturing the expected `busy` lock and skipping.
`compactRegion` requires an open turn, which is why the listener belongs at
`turn-stopping` rather than `turn/end`; that availability is unverified until
the spike the plan schedules first
([docs/unverified.md](../../docs/unverified.md), V2). Config:
`enabled`, `batchSummaryChars` (8000), `skipWhenPressureBelow` (0.3). See
[PLUGIN-SPLIT §4 C3](../../docs/PLUGIN-SPLIT.md).

## What ships today

A `Service` subclass that registers as `ctx.compactionBatchSummary`, ships an
empty Config, and logs
`compaction-batch-summary: not implemented in this milestone` at activation.
The unit test asserts `start()` resolves and the notice is logged. Nothing
else.
