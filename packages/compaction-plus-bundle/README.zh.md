# `@modenicheng/dsh-compaction-plus-bundle`

[English](README.md) | 中文

可安装单元：一份 `cordis.patch.yml` layer，把压缩增强各包插入 profile。行为、配置与限制见 [docs/DETAIL.zh.md](docs/DETAIL.zh.md)。

```sh
dsh plugin --profile web add @modenicheng/dsh-compaction-plus-bundle
```

安装的行：`compaction-early-prune`（C1）、`compaction-batch`（C4）、`command-compact-all`（C5），以及**禁用**的 `compaction-tool-result-pruner-superseded`（C2）与 `compaction-batch-summary`（C3）——仅脚手架，尚未实现任何行为。
