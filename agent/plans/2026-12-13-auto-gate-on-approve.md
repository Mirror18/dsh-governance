# 2026-12-13 审批同意后自动跑闸（方向 B）

## 目标文件

- lib/approve-auto-gate.mjs — 新增：审批同意后的自动跑闸逻辑（纯函数 + 依赖注入，便于测试）
- index.js — 注册 `approval/request` 前置监听；`tools/pre-execute` 发 ask 时记下 callId→根 的关联；dispose 清理
- test/approve-auto-gate.test.js — 新增：单测覆盖授权边界与失败兜底
- CHANGELOG.md — 记录行为变更（新增：同意即跑闸）
- agent/记忆回流.md — 回流一条（症状/原因/修正）

## 背景

用户 m00001：「依旧会提醒 dsh-gate init 并且同意后，依旧没得执行。因为下次 git 操作的时候，依旧会出现」。
用户 m00366 明确选方向 B（审批同意时自动跑闸），知情「需内核级改动、打破插件只调不实现的边界、安全敏感」。

根因：宿主 `dsh-tools/lib/pipeline.js` 把 ask 交给审批组件，`allowed-once` 只映射成 `{kind:"allow"}` 放行那一次工具调用，
从不执行 ask 文案里写的 `dsh-gate init` / `dsh-gate gate`。于是没有新 verdict，6 小时窗口一过，下次 git 提交再弹同一个 ask。

## 方案

不改宿主内核：宿主已提供 waterfall 扩展点 `approval/request`（`dsh-user-approval/lib/index.js:201`）。
在插件里 `ctx.on('approval/request', handler, { prepend: true })` 做最外层监听（cordis `index.js:919-929` 的 prepend=unshift，
waterfall 外层先跑，`index.js:903-918`），流程：

1. 先 `await next()` 拿到宿主真实裁决（不抢先、不改写）。
2. 仅当结果为 `allowed-once`，且该次审批的 `callId` 命中本插件在 pre-execute 阶段记下的关联表时，才跑闸。
3. 跑闸一律走 `runCli`（spawn `~/bin/dsh-gate` 子进程）：判定仍在 CLI，插件只调不实现。
   - 本区无 VERIFY.md → 跑 `init`（正是 ask 文案让人做的事）
   - 有 VERIFY.md 但零闸门（S1 空骨架）→ 无可跑之物，只记日志，不假装修好
   - 有闸门 → 跑**第一条**声明的闸门 `gate <name> --force`（顺序取自 VERIFY.md，不认外部输入）
4. 无论跑闸成功失败，**原样 return 宿主的 outcome**，异常全部吞掉并记日志：绝不因自动跑闸而改变或阻断用户的审批决定。

## 安全边界（必须由测试钉死）

- 只在 `allowed-once` 时才跑：`rejected` / `cancelled` / `unavailable` 一律不跑。
- 只对本插件发起的 ask 跑：无 callId、callId 不在关联表 → 不跑（避免替别的插件的审批做事）。
- 闸门名只来自本区 VERIFY.md，绝不接受请求体/命令文本里的名字或路径。
- 跑闸失败、超时、CLI 缺失一律不影响审批结果。
- 关联表有上限（条数 + 存活时间），dispose 时清空，避免长会话泄漏。
- 自动跑闸有开关 `autoVerifyOnApprove`（默认开），可关掉回退到旧行为。

## 验证

```bash
cd /home/mirror/src/dsh-governance
node --check index.js && node --check lib/approve-auto-gate.mjs
npm test
npx tsc --noEmit --allowJs --checkJs false index.js 2>/dev/null || true
```

期望：`npm test` 全绿（基线 402 条 + 新增用例），且新增用例里「非 allowed-once 不跑闸」「callId 不匹配不跑闸」
「跑闸抛异常仍返回原 outcome」「dispose 后不再持有监听与关联表」四条必须有独立断言。

再用兜底命令确认自动跑闸真能产出 verdict：

```bash
cd /home/mirror/work-flow && dsh-gate gate plugin-manifest --force && dsh-gate verify agent/verdicts/2026-12-13-plugin-manifest.json
```
