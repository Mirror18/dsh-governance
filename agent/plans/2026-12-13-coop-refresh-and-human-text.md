# 2026-12-13 面板：刷新配合反馈 + 人读文本样式

## 背景
用户 m00948：「刷新配合没有用处。检查UI上的按钮和放出来的东西。看是否都有用。然后文本显示和编辑，都是适合人来做的样式。」

审计结论：15 个 action 后端全有实现、onClick 全有 handler，无死按钮；「刷新配合」非死按钮（POST stitch-diagnose 正常返回），但：
1. 修复已在 20:52 重启生效，刷新前后同数（3no/3possible），用户看不到任何变化 → 缺可见反馈，以为没点动。
2. 给人读的文本（定位说明 / 联动配置·效果·缺口·缝合 / 验收通过条件）用 `.govx-textarea`=ui-monospace 11px 代码样式，不适合人读写；而自由 JSON、片段确实是代码，不该一起被改成人读。

## 目标
1. `refreshCoop` 成功后记录时间戳 `coopRefreshedAt`，在按钮旁渲染「刚刚读取 HH:MM:SS」，让点击有可见反馈（数字不变也知道读过了）。
2. `.govx-textarea` 改成人读样式（`font: inherit; font-size: 13px; line-height: 1.6`）；新增 `.govx-textarea-code`（保留 ui-monospace 11px）给「高级：自由 JSON」文本域用。`textField()`（配置/效果/还差/缝合/定位/一句说明）、gatePasses、闸门验收说明继续走人读样式。
3. `test/panel-contract.test.js` 增契约断言：人读 textarea 非等宽、代码 textarea 保留等宽、刷新反馈字段存在。
4. 不碰后端判定、不碰 action、不碰权限；纯前端展示与交互反馈。

## 目标文件
- /home/mirror/src/dsh-governance/client.js（刷新反馈 + 人读/代码 textarea 样式拆分 + JSON 域套 code 类）
- /home/mirror/src/dsh-governance/test/panel-contract.test.js（新增契约断言）
- /home/mirror/src/dsh-governance/agent/记忆回流.md（若有红灯/纠正，三段式回流）
- /home/mirror/src/dsh-governance/agent/plans/2026-12-13-coop-refresh-and-human-text.md（本计划）

## 验证
```bash
cd /home/mirror/src/dsh-governance
dsh-gate plan agent/plans/2026-12-13-coop-refresh-and-human-text.md
npm test                              # 基线全绿，要求 fail 0、pass 不降
node --check client.js                # 前端脚本语法
dsh-gate gate docs-index-sync
dsh-gate gate plugin-manifest
dsh-gate verify agent/verdicts/<本轮新>.json
dsh-gate audit
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/dsh-governance   # 重装 + 延时重启
```
判据：本区 VERIFY.md 为准——npm test 全绿、闸 PASS、verdict 合格、audit 无新增欠账；浏览器「工作流方案 → 全局配合」点「刷新配合」应见「刚刚读取 …」，定位/联动/验收文本变人读字体，自由 JSON 仍是代码字体。
改到面板前端，交付前另起无上下文 subagent 只读安全评审（授权绕过/假状态展示）。

## 明确不做
- 不改任何 action 实现（lib/route.js）、判定逻辑、权限。
- 不改「可能叠上」的判据语义（possible 是证据不足的诚实表达，不是 bug）。
- 不自行执行 dsh-gate approve；不把任务移 done。
