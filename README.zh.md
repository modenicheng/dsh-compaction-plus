# dsh-compaction-plus

[English](README.md)

让长会话保持可用。在需要摘要压缩之前先剪枝超长工具结果；用一条命令批量压缩多个会话（及其子代理树），并逐行读取结果。

DeepSeek Harness 已会在压力阈值处压缩，但那是一次昂贵的、模型参与的改写历史。本 bundle 在其下增加更便宜的一档，并提供按需驱动压缩 seam 覆盖整个工作区的入口。

## 安装

```sh
dsh plugin --profile web add @modenicheng/dsh-compaction-plus-bundle
```

Web UI 的 **Plugins → Add plugin** 接受相同的包名、本地目录或打包的 `.tgz`。

前置条件：DSH 0.2.2-rc.5 或更高（bundle 的 `engines.dsh` 会拒绝更旧版本）、Node 24，以及包含随附压缩栈的 profile（`web` 模板已包含）。

## 使用

| 动作                 | 位置                           |
| -------------------- | ------------------------------ |
| 在需要压缩之前先剪枝 | 自动——每个步骤边界，区间内生效 |
| 压缩所有空闲会话     | `/compact-all`                 |
| 只压缩顶层会话       | `/compact-all sessions`        |
| 只压缩子代理树成员   | `/compact-all subagents`       |

提前剪枝是压缩阶梯的低压力档：压力落在 `[0.6, 压缩阈值)` 区间内时，超长工具结果由随附 pruner 原地改写——不调用模型、不生成摘要，原文仍在日志里。达到或超过压缩阈值后，摘要压缩接管，本 bundle 主动让位。

`/compact-all` 枚举活跃会话（默认含其子代理树），短暂等待运行中的 agent，以受限并发逐个压缩空闲者，并输出 `✓ / – / ✗` 行与汇总。

完整行为、配置与限制：[packages/compaction-plus-bundle/docs/DETAIL.zh.md](packages/compaction-plus-bundle/docs/DETAIL.zh.md)。

## 仓库内容

| 包                                                          | 角色                                             | 状态                      |
| ----------------------------------------------------------- | ------------------------------------------------ | ------------------------- |
| `@modenicheng/dsh-compaction-early-prune`                   | 提前剪枝策略消费者（`ctx.compactionEarlyPrune`） | **已实现**                |
| `@modenicheng/dsh-compaction-batch`                         | 批量枚举 + 受限并发（`ctx.compactionBatch`）     | **已实现**                |
| `@modenicheng/dsh-command-compact-all`                      | `/compact-all`（`ctx.commandCompactAll`）        | **已实现**                |
| `@modenicheng/dsh-compaction-tool-result-pruner-superseded` | 替代 pruner 提供者（C2）                         | **脚手架**——bundle 中禁用 |
| `@modenicheng/dsh-compaction-batch-summary`                 | 单轮 `compactRegion` 摘要器（C3）                | **脚手架**——bundle 中禁用 |
| `@modenicheng/dsh-compaction-plus-bundle`                   | 用户安装的 layer                                 | 交付三个已实现包          |

[`docs/PACKAGE-MAP.md`](docs/PACKAGE-MAP.md) 记录哪些已实现、哪些是脚手架，以及改写型包（C2/C3）为何等待 spike。

## 开发

```sh
pnpm install
pnpm run check        # lint + format + typecheck + build + coverage + pack-check
```

安装进 DSH 并验证激活（本地；需要 DSH 0.2.2-rc.5 安装）：

```sh
pnpm run build
DSH_ENTRY=<dsh>/lib/bin.js DSH_HOME=$PWD/.smoke-home pnpm run smoke:install
DSH_ENTRY=<dsh>/lib/bin.js DSH_HOME=$PWD/.smoke-home pnpm run smoke:activation
```

`docs/unverified.md` 是本仓库尚未证实的事实清单；在假设任何宿主行为前先读它。[`docs/compat-matrix.md`](docs/compat-matrix.md) 记录了在哪里验证过什么。规划文档也保存在此：[`docs/PROJECT-PLAN.md`](docs/PROJECT-PLAN.md)、[`docs/PLUGIN-SPLIT.md`](docs/PLUGIN-SPLIT.md)、[`docs/REPORT.md`](docs/REPORT.md)。

## 状态

**进行中，尚未发布。** 这是压缩组的 M1 里程碑（PROJECT-PLAN §10 的 W3 子集）：C1、C4、C5 已实现并有单元测试；C2、C3 为脚手架 stub，安装即禁用。激活门禁会以安装了本 bundle 的 web 模板 profile 启动进程内树，断言 `ctx.compactionBatch`、`ctx.compactionEarlyPrune`、`ctx.commandCompactAll` 与 `/compact-all` 均已就绪。尚未在真实对话中验证：区间内真正落地一次剪枝、对运行中与冷会话的真实 `/compact-all` 运行，以及三 OS CI 矩阵。

## 许可证

MIT。
