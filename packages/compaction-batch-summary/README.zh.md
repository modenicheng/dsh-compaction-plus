# `@modenicheng/dsh-compaction-batch-summary`

[English](README.md) | 中文

> **状态：已脚手架化，见 PLUGIN-SPLIT C2/C3。** 本里程碑未实现。bundle 以**禁用**状态安装本包，用于覆盖目录布局、manifest 规则与发版链路，不改变行为。

## 真正实现后将承担的职责

一个 `agent/turn-stopping` 监听器：统计本轮 `tool/result` 的字符数，超过 `batchSummaryChars` 时以本轮平衡的 surface 区间调用 `ctx.compaction.compactRegion(start, end, agent, signal)`，并捕获预期的 `busy` 压缩锁后跳过。`compactRegion` 需要开放轮次，所以监听必须挂在 `turn-stopping` 而非 `turn/end`；该可用性在计划安排的 spike 之前未验证（[docs/unverified.md](../../docs/unverified.md)，V2）。配置：`enabled`、`batchSummaryChars`（8000）、`skipWhenPressureBelow`（0.3）。见 [PLUGIN-SPLIT §4 C3](../../docs/PLUGIN-SPLIT.md)。

## 当前交付内容

一个 `Service` 子类，注册为 `ctx.compactionBatchSummary`，携带空 Config，激活时输出 `compaction-batch-summary: not implemented in this milestone`。单元测试断言 `start()` resolves 且日志输出。仅此而已。
