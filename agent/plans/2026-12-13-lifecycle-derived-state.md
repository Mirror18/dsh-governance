# 2026-12-13 治理环生命周期派生状态机改造

## 背景
治理环现状有三处散落布尔位：`lib/architecture.js` 的 `architectureState.locked` / `skeletonState.ready`、
`lib/services/architecture.js` 的第二份 `architectureState`、`lib/verdicts.js` 的 `evaluateVerify.gates`
（另有「跑闸 ask」与「未初始化 ask」的隐式分支）。2026-12-13 用户拍板（m00545）：从可观测事实
（会话数 / 骨架 / 闸门声明 / 合格 verdict）派生 S0–S3 阶段，不存盘，单一真源；S1 空骨架改发
「补闸门声明」ask；VERIFY.md init 模板瘦身；顺带修 CLI 重复用法行。

## 目标
1. 新建 `lib/lifecycle.js`：`deriveLifecycle(root, opts)` 从可观测事实算 S0 未搭建 / S1 空骨架 /
   S2 成长期 / S3 成熟期，返回 stage/facts/locked/reason；`architectureState` 与 `evaluateVerify`
   均从它派生，不再各判各的。verdict 过期仍由 audit 报欠账，不回退 stage。
2. `evaluateVerify` 增加 S1 分流：有骨架但零真实闸门 → ask「补闸门声明」；有闸门无近期合格
   verdict → 原「跑闸」ask；无 VERIFY.md → 原「init」ask 不变。
3. `lib/gate.mjs` 与 `src/dsh-gate/lib-gate.mjs` 的 init 模板：闸门声明留 VERIFY.md，「记忆载体 /
   明确不做什么」两段散文移除（单一真源归 AGENTS.md）。
4. `src/dsh-gate/bin/dsh-gate.mjs` 删除重复打印的 `approve <name>` 用法行。

## 目标文件
- /home/mirror/src/dsh-governance/lib/lifecycle.js（新建：S0–S3 派生真源，唯一实现）
- /home/mirror/src/dsh-governance/lib/architecture.js（architectureState 委派 lifecycle，原语再导出）
- /home/mirror/src/dsh-governance/lib/services/architecture.js（第二份 architectureState 同源委派）
- /home/mirror/src/dsh-governance/lib/verdicts.js（evaluateVerify 改走派生事实 + S1 分流）
- /home/mirror/src/dsh-governance/lib/gate.mjs（init 模板瘦身）
- /home/mirror/src/dsh-gate/lib-gate.mjs（init 模板瘦身同步）
- /home/mirror/src/dsh-gate/bin/dsh-gate.mjs（删除重复 approve 用法行）
- /home/mirror/src/dsh-governance/test/lifecycle.test.js（新建：四态判据 + 流转单测）
- /home/mirror/src/dsh-governance/test/verdicts.test.js（新增 S1 分流 ask 用例）
- /home/mirror/src/dsh-governance/test/dsh-gate-cli.test.js（新增 help 无重复行断言）
- /home/mirror/src/dsh-governance/agent/记忆回流.md（红灯/纠正三段式回流）
- /home/mirror/src/dsh-governance/agent/plans/2026-12-13-lifecycle-derived-state.md（本计划）

## 验证
```bash
cd /home/mirror/src/dsh-governance
node --check lib/lifecycle.js
npm test                                   # 基线 379/379；要求 pass 不降、fail 0
dsh-gate plan agent/plans/2026-12-13-lifecycle-derived-state.md
dsh-gate gate docs-index-sync
dsh-gate gate plugin-manifest
dsh-gate gate verdict-reflow
dsh-gate verify agent/verdicts/<本轮新文件>.json
dsh-gate audit
```
判据：本区 VERIFY.md 为准——npm test 全绿、三道闸门全 PASS、verdict 合格、audit 无新增欠账。
改到 pre-execute 判定与面板路由，交付前另起无上下文 subagent 安全评审；用 dsh-dev（默认延时
重启）重装后跑闸；闸门 hash 若已漂移，待人审 approve，不自行批准。

## 明确不做
- 不改全局默认 / 预设方案（`~/.dsh/dsh-governance/schemes/` 归人）。
- 不把看板任务移 done（用户 GUI 独占）。
- 不自行执行 `dsh-gate approve`（人审信任根归委托人）。
- 不在 /home/mirror/work-flow（旧 fork）改插件代码。
