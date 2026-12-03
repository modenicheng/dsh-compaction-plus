# `@modenicheng/dsh-command-compact-all`

[English](README.md) | 中文

在 `ctx.commands` 上注册人类命令 `/compact-all [sessions|subagents|all]`（默认 `all`），并从 `ctx.compactionBatch.compactAll({ scope, signal: invocation.signal })` 取得结果作答。

用户可见行为见仓库 [README](../../README.zh.md) 与 [docs/DETAIL.zh.md](../../packages/compaction-plus-bundle/docs/DETAIL.zh.md)。

## 输出

每个会话一行，末尾一行汇总：

```text
✓ <session-id> compacted (N items)   // N = 该次压缩遮蔽的表面节点数
– <session-id> skipped (reason)      // running · not-live · duplicate · busy · cancelled ·
                                     // compaction-unavailable · nothing-to-compact
✗ <session-id> failed (message)
done: N compacted, N skipped, N failed
```

当没有任何会话被压缩且至少一个会话失败时，命令以 `kind: 'error'` 结算；全部跳过或全部成功的批次是成功。

语法解析在 `src/parse.ts`（只接受一个 scope 词，不接受多余参数），可在无宿主环境下单元测试；渲染在 `src/index.ts`（`renderReport`）。
