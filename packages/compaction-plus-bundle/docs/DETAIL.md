<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../icon.svg">
  <img src="../icon.svg" alt="Tool results collapsing into a compact summary" width="72" height="72" align="right">
</picture>

# Compaction plus

Keep long coding sessions usable. This bundle adds three mechanisms on top of
the shipped compaction stack, and only those three — everything else from the
plan is scaffolded but disabled.

## What it adds

| Where                     | What you get                                                                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Every step, automatically | **Early prune** — when pressure sits just below the compaction threshold, oversized tool results are rewritten in place, model-free |
| Any conversation          | **`/compact-all [sessions\|subagents\|all]`** — batch-compacts idle sessions and subagent trees, one result line each               |

## Early prune

Normally a session only sheds weight when the summarizing compaction fires at
its pressure threshold — an LLM call that rewrites history. This bundle adds a
cheaper rung below it: at every step boundary, the bundle measures the latest
request pressure against the context window.

- **Inside the band** (≥ `pruneThresholdRatio`, < the compaction threshold —
  read from the installed compaction provider, else the configured fallback
  `compactionThresholdRatio`): oversized tool results are replaced with short
  placeholders through the shipped pruner. No model call, no summary; the
  original results stay in the session log.
- **Below the band**: nothing is touched.
- **At or above the compaction threshold**: nothing is touched — the
  summarizing compaction owns that regime, and both running in one step would
  be wasted work.

`oncePerRequestSeries: true` (the default) prunes a given request series at
most once: the bundle tracks the measured revision it last pruned and skips
while the surface has not changed since. A pruner or meter failure is logged
and never blocks the step.

## `/compact-all`

Compacts many sessions in one command. With no argument it covers everything;
`sessions` limits it to top-level sessions, `subagents` to subagent-tree
members.

- Only **idle** agents are compacted. A briefly-running agent is waited out
  (`idleTimeoutMs`, default 5 s); one still running after that is skipped.
- Cold sessions (no live agent) are skipped as `not-live`.
- With `includeSubagents` (default on), the subagent trees under every live
  session are enumerated too; a session reachable from both sources is
  compacted once.
- At most `concurrency` (default 2) compactions run at a time. The compaction
  engine is resolved in each agent's own scope — the web template mounts it
  per agent — and a scope without one skips as `compaction-unavailable`. A
  session that reports `busy` (another compaction holds the lock) or
  `cancelled` is skipped with that reason; other failures are reported per
  session.
- Output is one line per session — `✓ compacted (N items)`,
  `– skipped (reason)`, `✗ failed (message)` — plus a summary line. If
  nothing was compacted and something failed, the command settles as an
  error.

## Not in this milestone

Two bundle rows are installed **disabled**:

- `compaction-tool-result-pruner-superseded` — an alternative pruner with
  superseded-result selection (read-after-edit, failed-then-succeeded,
  identical-repeat). Scaffolded; the shipped pruner stays active.
- `compaction-batch-summary` — per-turn summarization of oversized tool
  results via `compactRegion` at `turn-stopping`. Scaffolded; needs the
  spike the plan schedules first.

Both are listed so you can see the planned shape; they activate nothing
today. See [docs/unverified.md](../../docs/unverified.md) for what the
implementation could not yet confirm from the harness.

## Configuration

Every field lives on the bundle rows the layer inserts.

| Row                      | Config field               | Default      | Meaning                                                                            |
| ------------------------ | -------------------------- | ------------ | ---------------------------------------------------------------------------------- |
| `compaction-early-prune` | `pruneThresholdRatio`      | `0.6`        | Lower edge of the prune band                                                       |
| `compaction-early-prune` | `compactionThresholdRatio` | `0.8`        | Fallback upper edge; unused when the compaction provider exposes its own threshold |
| `compaction-early-prune` | `oncePerRequestSeries`     | `true`       | Prune a request series at most once                                                |
| `compaction-early-prune` | `markerTemplate`           | _(reserved)_ | No runtime effect yet; the installed pruner owns the marker text                   |
| `compaction-batch`       | `concurrency`              | `2`          | Compactions in flight                                                              |
| `compaction-batch`       | `includeSubagents`         | `true`       | Enumerate subagent trees                                                           |
| `compaction-batch`       | `idleTimeoutMs`            | `5000`       | How long a running agent is waited out before skipping                             |

```yaml
- id: compaction-early-prune
  name: '@modenicheng/dsh-compaction-early-prune'
  config:
    pruneThresholdRatio: 0.7
```

## Limitations, stated plainly

- **The compaction stack is agent-scoped in the web template.** The shipped
  profile mounts `compaction-basic` and the tool-result pruner inside each
  agent's preset group, not at the root; both plugins resolve them through the
  acting agent's own scope at call time. A profile that composes the
  compaction stack differently needs the same per-agent resolution.
- **Pruning depends on the shipped pruner.** The band rule decides _when_;
  the _what and how_ (thresholds, marker text) belong to the shipped
  `@deepseek-ai/dsh-compaction-tool-result-pruner`.
- **No automatic trigger for the batch.** `/compact-all` runs when you type
  it; nothing schedules it.
- **The batch compacts, it does not verify.** A `null` compaction result (no
  safe useful range) is reported as skipped, not as an error.
- **Subagent compaction safety is unverified.** Whether every subagent
  session tolerates `compactNow()` the way a top-level session does is an
  open item; the enumeration skips what it cannot resolve.
