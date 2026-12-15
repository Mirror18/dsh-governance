# 前置计划：缝合蓝图补 capabilityKey 并透传（方案二收尾，2026-12-15）

## 目标

方案二无上下文安全评审的附带观察：真实 blueprint 的 10 条 `capability` 都是各不相同的自然句、无归一 key，导致 `analyzeCapabilityGap` 的多主人判据在真实数据上结构上永远 0 conflict（静默放行）。给每项补稳定语义化 `capabilityKey` 并在 emit 链透传，让判据管道真正打通。纯声明源数据补齐 + 字段透传，不含新判断/授权/路由逻辑。

用户指令（m00611）：「继续进行下一步」（承接上轮交接标注的另案）。

## 目标文件

- `/home/mirror/src/dsh-governance/lib/services/stitch-blueprint.js` —— 10 项 blueprint 各补唯一 `capabilityKey`（memory / taskboard / verification / layout / credentials / summarization / context-compaction / usage-display / planning / web-search）；`auditStitchStatus()` 的 result 对象透传 `capabilityKey: bp.capabilityKey`。
- `/home/mirror/src/dsh-governance/lib/services/stitch-sync.js` —— `diagnosePluginAlignment()` 的 diagnoses 项透传 `capabilityKey: plugin.capabilityKey`。
- `/home/mirror/src/dsh-governance/test/stitch-ecosystem.test.js` —— 测试先行：每项唯一非空 key、audit 与 diagnose 两层透传一致。
- `/home/mirror/src/dsh-governance/test/capability-map.test.js` —— 端到端：真实 diagnoses 仍 0 conflict 无误报；注入第二个同 key owner 能检出 1 conflict（管道打通证明）。
- `/home/mirror/src/dsh-governance/CHANGELOG.md` —— 记数据补齐 + 测试数。

不改：`lib/capability-map.js`（判据本体，上一轮已安全评审）、`index.js`、client.js、任何后端写/跑路由。

## 验证

```bash
cd /home/mirror/src/dsh-governance && dsh-gate plan agent/plans/2026-12-15-capability-key.md
cd /home/mirror/src/dsh-governance && npm test   # Fail 0
# 安全评审适用性：本轮只补声明数据 + 字段透传，无新判断/授权/路由分支；判据本体上轮已无上下文评审，不重复送审，交接说明。
cd /home/mirror/src/dsh-governance && dsh-gate gate docs-index-sync --force
cd /home/mirror/src/dsh-governance && dsh-gate gate plugin-manifest --force
cd /home/mirror/src/dsh-governance && dsh-gate gate verdict-reflow --force
cd /home/mirror/src/dsh-governance && dsh-gate verify agent/verdicts/<最新>.json
# 端到端实跑：真实 diagnoses 0 conflict；注入第二同 key owner → 1 conflict
# 本地 commit（不 push）
```
