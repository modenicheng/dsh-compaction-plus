# dsh-compaction-plus

[中文](README.zh.md)

Keep long sessions usable. Prune oversized tool results early — before the
summarizing compaction is needed — batch-compact many sessions (and their
subagent trees) with one command, and read the result line by line.

DeepSeek Harness already compacts at a pressure threshold, but that is one
expensive, model-backed rewrite of history. This bundle adds the cheaper rung
below it and a way to drive the compaction seam across a whole workspace on
demand.

## Install

```sh
dsh plugin --profile web add @modenicheng/dsh-compaction-plus-bundle
```

In the Web UI, **Plugins → Add plugin** accepts the same spec, a local
directory, or a packed `.tgz`.

Requirements: DSH 0.2.2-rc.5 or later (the bundle's `engines.dsh` refuses an
older one), Node 24, and a profile that includes the shipped compaction
stack (the `web` template does).

## Use

| Action                             | Where                                            |
| ---------------------------------- | ------------------------------------------------ |
| Prune before compaction is needed  | automatic — every step boundary, inside the band |
| Compact everything idle            | `/compact-all`                                   |
| Compact only top-level sessions    | `/compact-all sessions`                          |
| Compact only subagent-tree members | `/compact-all subagents`                         |

Early prune is the low-pressure rung of the ladder: while pressure sits in
`[0.6, compaction threshold)`, oversized tool results are rewritten in place
by the shipped pruner — model-free, no summary, originals still in the log.
At or above the compaction threshold the summarizing compaction owns the
regime, and this bundle steps aside.

`/compact-all` enumerates live sessions (and, by default, their subagent
trees), waits out briefly-running agents, and compacts each idle one with a
bounded concurrency, printing `✓ / – / ✗` lines and a summary.

Full behavior, configuration and limitations:
[packages/compaction-plus-bundle/docs/DETAIL.md](packages/compaction-plus-bundle/docs/DETAIL.md).

## What is in this repository

| Package                                                     | Role                                                            | Status                            |
| ----------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------- |
| `@modenicheng/dsh-compaction-early-prune`                   | Early prune policy consumer (`ctx.compactionEarlyPrune`)        | **implemented**                   |
| `@modenicheng/dsh-compaction-batch`                         | Batch enumeration + bounded concurrency (`ctx.compactionBatch`) | **implemented**                   |
| `@modenicheng/dsh-command-compact-all`                      | `/compact-all` (`ctx.commandCompactAll`)                        | **implemented**                   |
| `@modenicheng/dsh-compaction-tool-result-pruner-superseded` | Alternative pruner provider (C2)                                | **stub** — disabled in the bundle |
| `@modenicheng/dsh-compaction-batch-summary`                 | Per-turn `compactRegion` summarizer (C3)                        | **stub** — disabled in the bundle |
| `@modenicheng/dsh-compaction-plus-bundle`                   | The layer a user installs                                       | ships the three implemented       |

[`docs/PACKAGE-MAP.md`](docs/PACKAGE-MAP.md) records what is implemented vs
stubbed, and why the rewrites (C2/C3) wait on a spike.

## Develop

```sh
pnpm install
pnpm run check        # lint + format + typecheck + build + coverage + pack-check
```

Install into DSH and verify activation (local; needs a DSH 0.2.2-rc.5 install):

```sh
pnpm run build
DSH_ENTRY=<dsh>/lib/bin.js DSH_HOME=$PWD/.smoke-home pnpm run smoke:install
DSH_ENTRY=<dsh>/lib/bin.js DSH_HOME=$PWD/.smoke-home pnpm run smoke:activation
```

`docs/unverified.md` is the list of harness facts this repository does not
yet prove; read it before assuming a behavior. [`docs/compat-matrix.md`](docs/compat-matrix.md)
records what has been verified where. The planning documents live here too:
[`docs/PROJECT-PLAN.md`](docs/PROJECT-PLAN.md),
[`docs/PLUGIN-SPLIT.md`](docs/PLUGIN-SPLIT.md),
[`docs/REPORT.md`](docs/REPORT.md).

## Status

**Work in progress, nothing released yet.** This is milestone M1 for the
compaction group (PROJECT-PLAN §10, W3 subset): C1, C4 and C5 implemented
and unit-tested; C2 and C3 scaffolded as stubs and installed disabled. The
activation gate boots a web-template profile with the bundle installed and
asserts `ctx.compactionBatch`, `ctx.compactionEarlyPrune`,
`ctx.commandCompactAll` and `/compact-all` are live. Not yet verified in a
real conversation: an actual prune landing in-band, a real `/compact-all`
run against running and cold sessions, and the three-OS CI matrix.

## License

MIT.
