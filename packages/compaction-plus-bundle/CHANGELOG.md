# @modenicheng/dsh-compaction-plus-bundle

## 0.1.0

### Minor Changes

- [`511d404`](https://github.com/modenicheng/dsh-compaction-plus/commit/511d404363317598f4833b884b43160f850c861c) Thanks [@modenicheng](https://github.com/modenicheng)! - Compaction enhancements for DeepSeek Harness, first milestone. `compaction-early-prune`
  prunes oversized tool results once pressure enters the band below the compaction
  threshold, before the summarizing compaction needs to run. `compaction-batch`
  enumerates live sessions and subagent trees and compacts them with a bounded
  concurrency, and `command-compact-all` exposes it as `/compact-all
  [sessions|subagents|all]`. The bundle ships those three; the superseded
  tool-result pruner (C2) and the per-turn batch summarizer (C3) are installed
  disabled — they are scaffolded stubs, not implemented in this milestone
  (see PLUGIN-SPLIT C2/C3).

### Patch Changes

- Updated dependencies [[`511d404`](https://github.com/modenicheng/dsh-compaction-plus/commit/511d404363317598f4833b884b43160f850c861c)]:
  - @modenicheng/dsh-compaction-early-prune@0.1.0
  - @modenicheng/dsh-compaction-tool-result-pruner-superseded@0.1.0
  - @modenicheng/dsh-compaction-batch-summary@0.1.0
  - @modenicheng/dsh-compaction-batch@0.1.0
  - @modenicheng/dsh-command-compact-all@0.1.0
