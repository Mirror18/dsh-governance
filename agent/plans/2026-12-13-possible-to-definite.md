# 2026-12-13 治理：把「可能叠上」转成确定结果

## 背景
用户 m01379：「那么进行治理，将可能叠上给转换为确定的结果」。

上一轮修复后是 3 no / 3 possible。审查与本机取证确认这 3 条 possible 全部是「面板没去读证据」，不是真在叠：

| finding | 现判 | 本机真实证据 |
|---|---|---|
| dsh-context-prefix | possible（:444 硬编码） | profile `cordis.yml`/`cordis.patch.yml`、bundle patch 里都没有 `systemPromptPrefix/Suffix` 键；前后缀默认留空（`of(t.promptPrefix)` 空串） |
| plan-and-memory | possible（stitch-sync.js:229 硬编码） | 热记忆 `~/.mnemon/runtime/MEMORY.md`、`USER.md` 里没有 `task_plan.md`/`findings.md`/`progress.md` 或计划结构标记 |
| squeeze-memory | possible（stitch-sync.js:240 硬编码） | 热记忆里没有原文式长条目或原文标记 |

原则：**不编造确定结论**——改成真去读来源，读到就判 yes/no；来源读不到才保留 possible（诚实三态）。

## 目标
1. `outside-recs.js` 新增 `readHotMemory(options)`：只读 `~/.mnemon/runtime/{MEMORY.md,USER.md}`（MNEMON_HOME 可覆盖，options.hotMemory 可注入）；拒符号链接、限 512 KiB；文件不存在=空文本（确定 no），文件在但读不到=unreadable（保留 possible）。
2. `contextOverlapFromAffixes`：**原方案把「没读到前后缀键」改为 no，经无上下文安全评审 finding #3 否决并回退**——前后缀正文可由 dsh-context 设置页的内存值提供，落盘看不到，「没读到」不等于「没叠」，改绿「未叠上」会误导。维持 `possible` 并写明内存值不可核实；只有落盘读到非空正文才判 yes，读到空串也可信地判 no。
3. `stitch-sync.js`：`assessCostOverlap` 增第 4 参 `options`，接入 `readHotMemory`；plan-and-memory / squeeze-memory 不再硬编码 possible，改为读热记忆内容判定（有结构标记/原文式长条目 → yes；可读且干净 → no；读不到 → possible）。`diagnosePluginAlignment` 把 options 透传；`stitch-install.js` 的 overlapFor 保持默认读真实文件。
4. 测试（TDD）：`stitch-ecosystem.test.js` 增注入用例覆盖可确证项的 yes/no/possible 三态（热记忆两条）；dsh-context-prefix 断言保持 possible。
5. 不写 Token 数、不写数字（保持既有「不写数字」契约）；不改 UI 渲染（client.js 已支持 yes/no/possible 三态）；不改 action/权限。

## 目标文件
- /home/mirror/src/dsh-governance/lib/services/outside-recs.js（readHotMemory + contextOverlapFromAffixes 口径）
- /home/mirror/src/dsh-governance/lib/services/stitch-sync.js（assessCostOverlap 第 4 参 + 两条判定改造 + options 透传）
- /home/mirror/src/dsh-governance/lib/services/stitch-install.js（如需透传 options；默认读文件则可不动）
- /home/mirror/src/dsh-governance/test/stitch-ecosystem.test.js（TDD 用例 + 旧断言更新）
- /home/mirror/src/dsh-governance/CHANGELOG.md（追加本次行为变更）
- /home/mirror/src/dsh-governance/agent/记忆回流.md（若有红灯/纠正，三段式回流）

## 验证
```bash
cd /home/mirror/src/dsh-governance
dsh-gate plan agent/plans/2026-12-13-possible-to-definite.md
npm test                              # fail 0、pass 不降（基线 391）
dsh-gate gate docs-index-sync
dsh-gate gate plugin-manifest
dsh-gate verify agent/verdicts/<本轮新>.json
dsh-gate audit
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/dsh-governance   # 重装 + 延时重启
```
判据：以本区 VERIFY.md 为准——npm test 全绿、闸 PASS、verdict 合格、audit 无新增欠账；重启后 `diagnosePluginAlignment()` 应为 4 no / 2 possible（plan-and-memory、squeeze-memory 转 no；dsh-context-prefix 经评审保留 possible）。
改到判定逻辑（非单纯前端），交付前另起无上下文 subagent 只读安全评审（授权绕过/误判分叉）。

## 明确不做
- 不在证据不足时强行编造 yes/no（读不到就保留 possible）。
- 不碰 git commit/push，不把任务移 done，不自行执行 dsh-gate approve。
- 不改 UI 文案渲染与刷新反馈（上一轮成果保持）。
