# `@modenicheng/dsh-compaction-batch`

[English](README.md) | 中文

`ctx.compactionBatch.compactAll({ scope, signal })` 枚举会话、短暂等待忙碌中的 agent，并通过宿主压缩 seam 以受限并发逐个压缩空闲 agent。

用户可见行为见仓库 [README](../../README.zh.md) 与 [docs/DETAIL.zh.md](../../packages/compaction-plus-bundle/docs/DETAIL.zh.md)。

## 配置

| 字段               | 默认值 | 说明                                                                |
| ------------------ | ------ | ------------------------------------------------------------------- |
| `concurrency`      | `2`    | 同时进行的压缩调用数；`1` 表示整个批次串行                          |
| `includeSubagents` | `true` | 同时枚举每个活跃顶层会话的 `ctx.subagents.listDescendants()`        |
| `idleTimeoutMs`    | `5000` | `running` 的 agent 经 `agent.whenIdle()` 最多等待该时长，超过则跳过 |

## `compactAll` 结果

```text
compacted: [{ sessionId, outcome }]  // 每个是一次 CompactionResult
skipped:   [{ sessionId, reason }]   // 见下方原因列表
failed:    [{ sessionId, message }]
```

跳过原因：`not-live` · `running` · `duplicate` · `busy` · `cancelled` ·
`compaction-unavailable` · `nothing-to-compact`。

- `scope: 'sessions' | 'subagents' | 'all'` 选择枚举来源。
- 同一会话 id 从两个来源可达时只压缩一次（顶层优先）；第二行以 `duplicate` 跳过。
- 压缩引擎在**每个 agent 自己的 scope** 内按需解析（`agent.ctx.get('compaction')`）：web 模板把 `compaction-basic` 挂在 agent preset 的隔离组里，根上下文没有 `compaction` 服务。agent scope 内没有引擎时以 `compaction-unavailable` 跳过。
- `compactNow` 抛出 `ManualCompactionError` 且 `code` 为 `busy`/`cancelled` 时计为跳过；其余压缩失败进入 `failed` 并携带错误消息。
- `null` 压缩结果（没有可安全压缩的区间）以 `nothing-to-compact` 跳过。

枚举、空闲等待与并发限制是 `src/plan.ts` 中的纯函数，可在无宿主环境下单元测试；本包不含任何自动触发——只有被调用时才运行（即 `@modenicheng/dsh-command-compact-all` 的 `/compact-all` 命令）。
