# `@modenicheng/dsh-compaction-tool-result-pruner-superseded`

English | [中文](README.zh.md)

> **Status: scaffolded, see PLUGIN-SPLIT C2/C3.** Not implemented in this
> milestone. The bundle installs this package **disabled** so the layout,
> manifest rules and publish pipeline are exercised without changing behavior.

## What the real package will own

An alternative `ctx.toolResultPruner` provider that adds superseded selection
on top of the basic size rules — `readAfterEdit`, `failedThenSucceeded`,
`identicalRepeat` — with `protectedRecentTurns` and a configurable
`placeholderTemplate`. It is mutually exclusive with the shipped
`@deepseek-ai/dsh-compaction-tool-result-pruner`: the pruner seam is a
singleton, so activating this provider means overriding that row in the
profile patch. See [PLUGIN-SPLIT §4 C2](../../docs/PLUGIN-SPLIT.md) and the
milestone plan in [PROJECT-PLAN §10](../../docs/PROJECT-PLAN.md).

## What ships today

A `Service` subclass that registers as `ctx.toolResultPrunerSuperseded`, ships
an empty Config, and logs
`compaction-tool-result-pruner-superseded: not implemented in this milestone`
at activation. The unit test asserts `start()` resolves and the notice is
logged. Nothing else.
