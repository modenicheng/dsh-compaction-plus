<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../icon.svg">
  <img src="../icon.svg" alt="工具结果折叠为一条紧凑摘要" width="72" height="72" align="right">
</picture>

# 压缩增强

让长时间编码会话保持可用。本 bundle 在随附压缩栈之上 adds 三种机制——且仅此三种；计划中的其余部分只有脚手架，均处于禁用状态。

## 它添加了什么

| 位置         | 你得到什么                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------- |
| 每一步，自动 | **提前剪枝**——压力刚落到压缩阈值以下时，超长工具结果被原地改写，不调用模型                  |
| 任意会话     | **`/compact-all [sessions\|subagents\|all]`**——批量压缩空闲会话与子代理树，每个会话一行结果 |

## 提前剪枝

通常，会话只有在压力达到压缩阈值、触发摘要压缩时才减轻体积——那是一次改写历史的 LLM 调用。本 bundle 在其下增加了更便宜的一档：每个步骤边界测量最近一次请求的压力占上下文窗口的比例。

- **区间内**（≥ `pruneThresholdRatio`，且 < 压缩阈值——优先读已安装压缩提供者的配置，否则用配置的兜底值 `compactionThresholdRatio`）：超长工具结果经随附 pruner 替换为短占位文本。不调用模型、不生成摘要；原始结果仍留在会话日志里。
- **区间以下**：什么都不动。
- **达到或超过压缩阈值**：什么都不动——那是摘要压缩的主场，两者同一步触发是浪费。

`oncePerRequestSeries: true`（默认）让同一请求序列最多剪枝一次：bundle 记录上次剪枝时的测量版本，表面未变就跳过。pruner 或测量失败只记日志，绝不阻塞步骤。

## `/compact-all`

一条命令压缩多个会话。不带参数覆盖全部；`sessions` 只压缩顶层会话，`subagents` 只压缩子代理树成员。

- 只压缩**空闲** agent。短暂运行中的 agent 会被等待（`idleTimeoutMs`，默认 5 秒）；超时仍在运行的跳过。
- 冷会话（无活跃 agent）以 `not-live` 跳过。
- `includeSubagents`（默认开）时，同时枚举每个活跃会话下的子代理树；两个来源都可达的会话只压缩一次。
- 同时最多 `concurrency`（默认 2）个压缩在跑。压缩引擎在每个 agent 自己的 scope 内解析——web 模板按 agent 挂载——scope 内没有引擎时以 `compaction-unavailable` 跳过。报告 `busy`（压缩锁被占）或 `cancelled` 的会话按原因跳过；其余失败按会话报告。
- 输出每会话一行——`✓ compacted (N items)`、`– skipped (reason)`、`✗ failed (message)`——外加一行汇总。没有会话被压缩且有失败时，命令以错误结算。

## 本里程碑不包含

两个 bundle 行以**禁用**状态安装：

- `compaction-tool-result-pruner-superseded`——带 superseded 结果选择（read-after-edit、failed-then-succeeded、identical-repeat）的替代 pruner。已脚手架化；随附 pruner 保持启用。
- `compaction-batch-summary`——在 `turn-stopping` 用 `compactRegion` 对单轮超额工具结果做摘要。已脚手架化；需要先完成计划安排的 spike。

两行仅用于展示规划形态，今天不激活任何东西。实现尚无法从宿主确认的事实见 [docs/unverified.md](../../docs/unverified.md)。

## 配置

每个字段都在 bundle 层插入的行上。

| 行                       | 配置字段                   | 默认值   | 含义                                           |
| ------------------------ | -------------------------- | -------- | ---------------------------------------------- |
| `compaction-early-prune` | `pruneThresholdRatio`      | `0.6`    | 剪枝区间下沿                                   |
| `compaction-early-prune` | `compactionThresholdRatio` | `0.8`    | 兜底上沿；压缩提供者暴露自身阈值时不生效       |
| `compaction-early-prune` | `oncePerRequestSeries`     | `true`   | 同一请求序列最多剪枝一次                       |
| `compaction-early-prune` | `markerTemplate`           | （保留） | 暂无运行时效果；标记文本由已安装的 pruner 决定 |
| `compaction-batch`       | `concurrency`              | `2`      | 同时进行的压缩数                               |
| `compaction-batch`       | `includeSubagents`         | `true`   | 枚举子代理树                                   |
| `compaction-batch`       | `idleTimeoutMs`            | `5000`   | 运行中的 agent 最多等待该时长再跳过            |

```yaml
- id: compaction-early-prune
  name: '@modenicheng/dsh-compaction-early-prune'
  config:
    pruneThresholdRatio: 0.7
```

## 限制，直说

- **压缩栈在 web 模板中是按 agent 挂载的。** 随附 profile 把 `compaction-basic` 与工具结果 pruner 挂在每个 agent 的 preset 组内，不在根上下文；两个插件都在调用时经当前 agent 自己的 scope 解析。若某个 profile 以其他方式组合压缩栈，也需要同样的按 agent 解析。
- **剪枝依赖随附 pruner。** 区间规则只决定*何时*；_剪什么、怎么剪_（阈值、标记文本）属于随附的 `@deepseek-ai/dsh-compaction-tool-result-pruner`。
- **批量压缩没有自动触发。** `/compact-all` 只在你输入时运行，没有任何定时机制。
- **批量只压缩，不校验。** `null` 压缩结果（无可安全压缩区间）按跳过报告，不算错误。
- **子代理压缩安全性未验证。** 子代理会话是否都能像顶层会话一样承受 `compactNow()` 是未决项；枚举会跳过无法解析的目标。
