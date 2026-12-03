# `@modenicheng/dsh-compaction-tool-result-pruner-superseded`

[English](README.md) | 中文

> **状态：已脚手架化，见 PLUGIN-SPLIT C2/C3。** 本里程碑未实现。bundle 以**禁用**状态安装本包，用于覆盖目录布局、manifest 规则与发版链路，不改变行为。

## 真正实现后将承担的职责

一个替代型 `ctx.toolResultPruner` 提供者：在 basic 的大小规则之上增加 superseded 选择——`readAfterEdit`、`failedThenSucceeded`、`identicalRepeat`——外加 `protectedRecentTurns` 保护与可配置的 `placeholderTemplate`。它与随附的 `@deepseek-ai/dsh-compaction-tool-result-pruner` **二选一**：pruner seam 是单例，启用本提供者意味着在 profile patch 中覆盖那一行。见 [PLUGIN-SPLIT §4 C2](../../docs/PLUGIN-SPLIT.md) 与 [PROJECT-PLAN §10](../../docs/PROJECT-PLAN.md)。

## 当前交付内容

一个 `Service` 子类，注册为 `ctx.toolResultPrunerSuperseded`，携带空 Config，激活时输出 `compaction-tool-result-pruner-superseded: not implemented in this milestone`。单元测试断言 `start()` resolves 且日志输出。仅此而已。
