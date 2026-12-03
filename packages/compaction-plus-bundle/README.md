# `@modenicheng/dsh-compaction-plus-bundle`

English | [中文](README.zh.md)

The installable unit: one `cordis.patch.yml` layer that inserts the
compaction-plus packages into a profile. See
[docs/DETAIL.md](docs/DETAIL.md) for behavior, configuration and limitations.

```sh
dsh plugin --profile web add @modenicheng/dsh-compaction-plus-bundle
```

Shipped rows: `compaction-early-prune` (C1), `compaction-batch` (C4),
`command-compact-all` (C5) — and `compaction-tool-result-pruner-superseded`
(C2) plus `compaction-batch-summary` (C3) **disabled**, scaffolded stubs that
implement nothing yet.
