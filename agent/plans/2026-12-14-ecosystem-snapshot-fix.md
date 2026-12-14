# 前置计划：治理环生态快照与探针轻修复

## 目标

按概念宪法（`docs/解释/治理环概念宪法-2026-12-14.md` §2/§3/§4）修掉三路审查确认的低风险事实错误，
不改审批架构（那是 B 卡，已完成）。

## 目标文件

1. `lib/capability-map.js`：
   - `:40` PLUGIN_CATALOG B1 删 `dsh-deja（已装禁用）`（已卸载），改为如实标注已退役或移除。
   - `:53` DECISIONS A4「mnemon + deja 分工 / deja 管历史检索（当前禁用，按需启用）」改为单一 owner：
     mnemon 管记忆与检索，历史检索归 mnemon + 官方 session-search，deja 已卸载。
   - `:22` BUILTIN_GROUPS retrieval 的 role「联网检索」措辞：明确 DSH 提供 web 通道 seam，
     联网检索 sole owner 是 `@liustack/modsearch`（避免"多个联网主人"的判断分叉）。

2. `lib/scheme.mjs`：SHARED 里 `web-search` 项保留 id（测试契约），但 hint/detail 从
   「宿主内置工具」改为「联网检索能力在位，由 @liustack/modsearch 提供」（owner 归一，不破坏
   `test/scheme.test.js` 对 id 与 ok:true 的断言）。

3. `lib/services/memory-governor.js:117`：探针路径 `data/main/storage.sqlite` → `data/main/mnemon.db`。

4. `lib/core/pre-execute.js`：确认无 importer（已确认 grep 无结果），显式退役——加文件头
   DEPRECATED 注释说明它是被 verify-md.mjs 取代的旧口径、不得接线，避免将来误用重新引入
   「自写 verdict 静音闭环」漏洞（不直接删，保留历史审计价值）。

5. 闸门格式统一（第④项）：**B 卡已完成**（saveCustomGate/removeCustomGate/readGates 三格式合一，
   test/gate-format-unify.test.js 守），本卡复核并在清单注明复用，不重复改。

## 不改的文件（边界）

- 不改 B 卡成果（index.js / posture.js / architecture / gates.js 格式部分）。
- 不改宿主、profile、审批策略、/home/mirror/work-flow 旧检出。

## 验证

1. `dsh-gate plan agent/plans/2026-12-14-ecosystem-snapshot-fix.md` exit 0。
2. 改动先写/确认失败测试再修：capability-map（deja 消失/owner 单一）、memory-governor（mnemon.db 存在时 database.exists=true）。
3. `npm test` Fail 0。
4. 三闸：docs-index-sync / plugin-manifest --force + verdict-reflow node 直跑 PASS。
5. `dsh-gate verify agent/verdicts/<最新>.json`。

## 交付

- 本地 git commit（不 push）。
- 与 B 卡一起用 dsh-dev --verify 重装+延时重启验收（宿主侧代码需重启生效）。
