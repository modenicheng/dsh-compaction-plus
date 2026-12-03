# Package layout (compaction M1)

The plan ([PLUGIN-SPLIT §3.2](PLUGIN-SPLIT.md)) splits the compaction group
into five packages plus one bundle. M1 ships all six **directories**, with
three implemented and two as disabled stubs. This file records what exists
_now,_ what each package owns, and why the two rewrites wait. Read it before
adding behavior to a stub.

## Shipped and implemented

| Directory                         | Package                                   | Role               | Owns                                                                                                                   |
| --------------------------------- | ----------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `packages/compaction-early-prune` | `@modenicheng/dsh-compaction-early-prune` | Policy consumer    | `ctx.compactionEarlyPrune`: the `agent/pre-step` band rule (`src/policy.ts`), prune calls into `ctx.toolResultPruner`  |
| `packages/compaction-batch`       | `@modenicheng/dsh-compaction-batch`       | Service            | `ctx.compactionBatch.compactAll()`: enumeration, idle waits, concurrency limiter (`src/plan.ts`), `compactNow` fan-out |
| `packages/command-compact-all`    | `@modenicheng/dsh-command-compact-all`    | Consumer (command) | `/compact-all [sessions\|subagents\|all]`: grammar (`src/parse.ts`) and report rendering                               |

Dependency direction is one-way: the command depends on the batch service,
the batch service depends only on harness seams, and the early prune depends
only on harness seams. The three never import each other's contexts except
through the `compactionBatch` injection in the command.

## Scaffolded stubs (installed disabled)

| Directory                                           | Package                                                     | Planned role           | Why it is a stub now                                                                                                                                                                                                |
| --------------------------------------------------- | ----------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/compaction-tool-result-pruner-superseded` | `@modenicheng/dsh-compaction-tool-result-pruner-superseded` | Provider (replacement) | Rewrites the surface via the pruner seam, so it needs its selection rules proven against real logs first; also mutually exclusive with the shipped pruner, so shipping it enabled would change every user's context |
| `packages/compaction-batch-summary`                 | `@modenicheng/dsh-compaction-batch-summary`                 | Policy consumer        | Needs `compactRegion` at `agent/turn-stopping` (V2 in `docs/unverified.md`); the plan schedules the spike before the implementation                                                                                 |

Both stubs ship a `Service` subclass with an empty Config, log one
"not implemented in this milestone" line at activation, and are listed in the
bundle patch with `disabled: true` so a real profile installs cleanly and the
shipped pruner stays the active provider.

## The bundle

| Directory                         | Package                                   | Owns                                                    |
| --------------------------------- | ----------------------------------------- | ------------------------------------------------------- |
| `packages/compaction-plus-bundle` | `@modenicheng/dsh-compaction-plus-bundle` | The `cordis.patch.yml` layer, locale, DETAIL docs, icon |

## Rules every package follows

1. `@deepseek-ai/*` appears in `peerDependencies` (plus a `devDependencies`
   copy for local type-checking) and **never** in `dependencies`: a second
   copy of Cordis or of a service in the profile produces two class
   identities. Enforced by `scripts/pack-check.mjs`.
2. Sibling packages use `workspace:*`; pnpm rewrites it at publish time.
3. `engines.dsh` is required on every package.
4. Optional harness services are read with `ctx.get('<name>')` at the use
   site, never with an unconditional `inject` (the batch's `subagents` and
   the early prune's `compaction` threshold read both work this way).
5. A package that changes a user-visible behavior writes a changeset with the
   observable difference (`.changeset/README.md`).
