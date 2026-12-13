# 2026-12-13 面板展示生命周期阶段 S0–S3

## 背景
上一轮（2026-12-13 m00545）把 S0–S3 生命周期状态机做在后端：`lib/lifecycle.js:119`
的 `deriveLifecycle()` 从可观测事实现算 stage/label，`architectureState()`（lib/architecture.js:75）
把 `stage` 挂到 `archInfo()` 的 `workspaces[].arch` 上。但面板 `client.js` 一行没改，仍只按
`arch.locked` 布尔渲染「已锁定 / 可首次搭建」（client.js:1552、1016-1065），用户刷新界面
看不到任何阶段变化（m02131）。用户确认（m02133 选「补 UI 展示」）：补一轮 client.js 渲染。

## 目标
1. 状态栏「架构」标记从布尔「已锁定 / 可首次搭建」改为显示阶段 `stage + label`，
   如 `S2 成长期`；无 stage 的历史 fallback 对象容错显示为「—」。
2. 两张架构卡（首次搭建卡 / 已锁定卡）标题行补一个阶段徽标；锁定分支仍按 `arch.locked`
   走，不改变任何写盘/派发行为——本轮**纯展示**，不碰判定与权限。
3. `index.js:645` 的无根 fallback arch 对象补 `stage:'S0', label:'未搭建'`，让 API 字段恒定。
4. `test/panel-contract.test.js` 增契约断言（client 渲染 stage 字段、index fallback 带 stage），
   保持既有 /架构已锁定/ /首次搭建/ 等断言不破。

## 目标文件
- /home/mirror/src/dsh-governance/client.js（状态栏标记 + 两张架构卡阶段徽标）
- /home/mirror/src/dsh-governance/index.js（archInfo 无根 fallback 补 stage/label）
- /home/mirror/src/dsh-governance/test/panel-contract.test.js（新增展示契约断言）
- /home/mirror/src/dsh-governance/agent/记忆回流.md（若有红灯/纠正，三段式回流）
- /home/mirror/src/dsh-governance/agent/plans/2026-12-13-ui-lifecycle-stage.md（本计划）

## 验证
```bash
cd /home/mirror/src/dsh-governance
dsh-gate plan agent/plans/2026-12-13-ui-lifecycle-stage.md
npm test                                   # 基线 388/388，要求 fail 0、pass 不降
node --check client.js                     # 前端脚本语法
dsh-gate gate docs-index-sync
dsh-gate gate plugin-manifest
dsh-gate gate verdict-reflow
dsh-gate verify agent/verdicts/<本轮新>.json
dsh-gate audit
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/dsh-governance   # 重装 + 延时重启
```
判据：本区 VERIFY.md 为准——npm test 全绿、三闸全 PASS、verdict 合格、audit 无新增欠账；
浏览器刷新设置中心「工作流方案」，选一个工作区应见「架构 S0/S1/S2/S3 + 中文标签」标记。
改到面板前端，交付前另起无上下文 subagent 只读安全评审（授权绕过/假状态展示）。

## 明确不做
- 不改生命周期判定逻辑（lib/lifecycle.js、architecture.js、verdicts.js 本轮不动）。
- 不改锁定语义、闸门权限、写盘路径——本轮纯展示。
- 不自行执行 dsh-gate approve；不把任务移 done；不在 /home/mirror/work-flow 改代码。
