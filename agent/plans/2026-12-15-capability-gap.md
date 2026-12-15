# 前置计划：能力地图 gap 实时判定（方案二，2026-12-15）

## 目标

执行宪法 §2：把 `lib/capability-map.js:130` 的 `gap: 0`（2026-12-12 人工快照）改为从可观测事实实时派生——孤儿插件（unmodeled）/ 多主人（conflict）/ 能力缺位（missing），缺口项在面板可点、定位到插件配合行。纯只读判定，不改判定根、不新增后端写/跑脚本能力。

用户指令（m00316）：「执行方案二」。

## 目标文件

- `/home/mirror/src/dsh-governance/lib/capability-map.js` —— 新增纯函数 `analyzeCapabilityGap({diagnoses, plugins})`；`buildCapabilityMap` 接受 `diagnoses` 注入，`needed.gap/gapBasis/conclusion` 改为实时派生。
- `/home/mirror/src/dsh-governance/test/capability-map.test.js` —— 测试先行：三判据 + declared/inferred + 纯函数 + 无数据降级 + buildCapabilityMap 接线，全部先红后绿；更新旧 `gap=0`/F1 断言。
- `/home/mirror/src/dsh-governance/index.js` —— `capabilityInfo()` 注入 `diagnoses: diagnosePluginAlignment().diagnoses`（同源函数，避免判断分叉）。
- `/home/mirror/src/dsh-governance/client.js` —— 能力地图卡新增缺口段：三判据计数 + 缺口项「定位」按钮（仅 DOM 滚动定位，不写入；保持卡内无 `action:`/`workspaceId:`/`disabled:` 契约）；插件配合行加 `id` 锚点。
- `/home/mirror/src/dsh-governance/test/panel-contract.test.js` —— 同步能力地图卡契约断言。
- `/home/mirror/src/dsh-governance/CHANGELOG.md` —— 记行为变更 + 测试数。

不改：`lib/services/stitch-blueprint.js`（声明源）、判定根口径、后端写/跑路由。

## 判据口径（纯函数）

- 在位全集 = diagnoses 里 `installed===true` 的 id ∪ pluginBoard 的 `workflowPlugins + others` 里未 disabled 的 name（**必须含 others**：`dsh-claude-style`/`dsh-squeeze`/`dsh-governance` 是交接目标却不在 workflowPlugins）。
- owner→能力：key = 显式 `capabilityKey` 或归一化 `capability` 串；`sole` = 显式布尔优先，否则由 `cost.sole` 有文本推出。
- 多主人：同一 key ≥2 个 sole 且 installed 的 owner → conflict。
- 能力缺位：每条 `handoff.plugin` 目标不在在位全集 → missing（带 from/missingOwner/gap/targetId）。
- 孤儿：在位 workflowPlugins 中无 capability 声明、且不是任何 handoff 目标者 → unmodeled（`inferred:true`，降级用 role 回退）。排除 handoff 目标以避免把编排器误报成孤儿。
- 无数据（diagnoses 与 board 皆空）→ `dataAvailable:false`、`total:0`，面板显示「未探测」而非「0 缺口」。
- 纯函数：不改注入对象；declared（conflict/missing）与 inferred（unmodeled）显式区分。

## 验证

```bash
# 1. 前置计划闸
cd /home/mirror/src/dsh-governance && dsh-gate plan agent/plans/2026-12-15-capability-gap.md

# 2. 测试先行：先写测试跑出红，再实现转绿
cd /home/mirror/src/dsh-governance && npm test   # 最终 Fail 0

# 3. 无上下文安全评审（闸门 2）：另起 subagent 只读找授权绕过/判断分叉/误报

# 4. 本区验证闭环（never 策略）
cd /home/mirror/src/dsh-governance && dsh-gate gate docs-index-sync --force
cd /home/mirror/src/dsh-governance && dsh-gate gate plugin-manifest --force
cd /home/mirror/src/dsh-governance && dsh-gate gate verdict-reflow --force
cd /home/mirror/src/dsh-governance && dsh-gate verify agent/verdicts/<最新>.json
cd /home/mirror/src/dsh-governance && dsh-gate audit

# 5. node --check + client 侧 symlink 生效核验（无需重启）
node --check client.js

# 6. 本地提交（不 push）
```
