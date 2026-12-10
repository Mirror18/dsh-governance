# VERIFY.md —— work-flow（dsh-governance 插件开发工程）

本区「什么算通过」的程序判据。`dsh-gate` 从本文件发现闸门；本工程作为 DSH 插件开发的标准示范区，具备完整的测试与合规性自验体系。

**路径一律写相对本区根的路径**：`gate` / `verify` / `plan` 均只收相对本区根的路径。
**首次跑或脚本改动后要人审**：治理环里这一行显示待审，写出闸门名和当前脚本的 16 位哈希。人在治理环点「确认批准」，或自己执行 `dsh-gate approve <闸门名>`，才写入 `agent/gate-approvals.json`。两条路是同一份记录。插件不转发 `approve`。

## 闸门（name: 脚本路径，相对本工作区根）

无参可跑（用 `dsh-gate gate <name>`）：
```
docs-index-sync: agent/gates/docs-index-sync.mjs
plugin-manifest: agent/gates/plugin-manifest.mjs
verdict-reflow: agent/gates/verdict-reflow.mjs
```

带参工具型闸门（按各自用法调用）：
- `dsh-gate plan <plan-file>` —— 前置计划闸（相对本区根的计划文件）
- `dsh-gate verify agent/verdicts/<date>-<gate>.json` —— verdict 完整性重放（只认 `agent/verdicts/` 下的相对路径）

## 记忆载体

- 教训回流：`agent/记忆回流.md`（症状 / 原因 / 修正 三段）
- 判决账本：`agent/verdicts/<date>-<gate>.json`
- 人审基线：`agent/gate-approvals.json`（治理环「确认批准」写入 `<gate> → {hash, approvedAt}`；脚本改动后 hash 变更，旧批准失效）
- 决策时间线：`agent/LEDGER.md`（D‑n）、`agent/STATE.md`（现行相位）

## 硬规则

- 交付前：`npm test` 失败数为 0。跳过不是失败。合格 verdict 的条件没有放宽。
- 文档同步：`node agent/gates/docs-index-sync.mjs` 检查文档全量入索引（PASS）。
- 插件元数据：`node agent/gates/plugin-manifest.mjs` 检查入口与 exports 一致（PASS）。
- 围栏：全仓 markdown 代码围栏必须闭合。

## 明确不做什么

- 不使用外部第三方框架或厚重依赖，坚持 Node 24 原生测试与标准库。
- 不做事前硬拦截破坏灵活性，通过 `tools/pre-execute` 升级人审 (`ask`) 保证交付质量。
- 不在插件进程内执行重量级判定，判定逻辑交由独立进程 `dsh-gate` CLI 处理。
