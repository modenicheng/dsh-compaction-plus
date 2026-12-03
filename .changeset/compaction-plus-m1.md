---
'@modenicheng/dsh-compaction-early-prune': minor
'@modenicheng/dsh-compaction-tool-result-pruner-superseded': minor
'@modenicheng/dsh-compaction-batch-summary': minor
'@modenicheng/dsh-compaction-batch': minor
'@modenicheng/dsh-command-compact-all': minor
'@modenicheng/dsh-compaction-plus-bundle': minor
---

Compaction enhancements for DeepSeek Harness, first milestone. `compaction-early-prune`
prunes oversized tool results once pressure enters the band below the compaction
threshold, before the summarizing compaction needs to run. `compaction-batch`
enumerates live sessions and subagent trees and compacts them with a bounded
concurrency, and `command-compact-all` exposes it as `/compact-all
[sessions|subagents|all]`. The bundle ships those three; the superseded
tool-result pruner (C2) and the per-turn batch summarizer (C3) are installed
disabled — they are scaffolded stubs, not implemented in this milestone
(see PLUGIN-SPLIT C2/C3).
