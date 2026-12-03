# `@modenicheng/dsh-compaction-early-prune`

[English](README.md) | 中文

`ctx.compactionEarlyPrune`——压缩阶梯的低压力档位。每个 `agent/pre-step` 用 `ctx.tokenMeter` 测量会话最近一次请求的压力；当比率落在 `[pruneThresholdRatio, compactionThresholdRatio)` 区间、且表面自上次剪枝后有变化时，调用 `ctx.toolResultPruner.pruneSession()` 原地改写超长工具结果——不调用模型、不生成摘要，在需要摘要压缩之前就把体积降下来。监听器从不拥有步骤决定：始终返回 `next()`。

用户可见行为见仓库 [README](../../README.zh.md) 与 [docs/DETAIL.zh.md](../../packages/compaction-plus-bundle/docs/DETAIL.zh.md)。

## 配置

| 字段                       | 默认值                                                                  | 说明                                                                         |
| -------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `pruneThresholdRatio`      | `0.6`                                                                   | 剪枝区间下沿（占上下文窗口的比例）                                           |
| `compactionThresholdRatio` | `0.8`                                                                   | 兜底上沿；已安装的压缩提供者暴露自身阈值时不生效                             |
| `oncePerRequestSeries`     | `true`                                                                  | 同一请求序列（测量版本未变）最多剪枝一次                                     |
| `markerTemplate`           | `[pruned early; use session_event_read seq=<seq> to read the original]` | **保留字段。** 标记文本由已安装的 pruner 决定；见 `docs/unverified.md`（V3） |

## 实现依赖的事实

- 区间判定是纯函数：`src/policy.ts`（`shouldPruneEarly`），表驱动测试覆盖低于区间 / 区间内 / 高于区间 / 表面未变。
- 表面版本取自 token meter 的 `logRevision`（测量时的持久化尾部版本），而非名为 `contentGeneration` 的字段——rc.5 的 `TokenMeasurement` 没有该字段。见 `docs/unverified.md`（V1）。
- pruner 在**当前 agent 自己的 scope** 内按需解析（`agent.ctx.get('toolResultPruner')`）：web 模板把它挂在 agent preset 的隔离组里，根上下文没有 `toolResultPruner` 服务，因此本包只注入 `tokenMeter`。agent scope 内没有 pruner 时以 `pruner-unavailable` 跳过。
- 压缩阈值从 agent scope 内的 `ctx.compaction` 提供者上防御性读取（`BasicCompactionEngine` 暴露 `config.thresholdRatio`；抽象基类没有），否则回退到 `Config.compactionThresholdRatio`。
- pre-step 监听以 `{ prepend: true }` 注册，使其在随附压缩提供者自身的 pre-step 监听之前被考虑，与 patch 层激活顺序无关。
- pruner 或测量失败只记录日志，绝不阻塞 agent 的步骤。
