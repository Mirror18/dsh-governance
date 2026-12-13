# 计划：派发的整理任务改为 todo（派发即可认领）

## 背景

用户（m02079）实测反馈：面板「派发整理任务」报错消失、任务能建出来并落在正确项目，但**停在 backlog 认领不了**。根因：`/home/mirror/src/dsh-governance/lib/arch-board.js:105` 的 `buildReorgTask` 写死 `status: 'backlog'`；而 `claim = todo→in_progress`，backlog 是「未授权/待批准」，agent 无法认领。用户（m02084）明确选择「派发即可认领（改成 todo）」。

这承接前一轮修复（UUID 映射 + 方法 6→10）：那一轮让任务能正确建到目标项目，本轮解决「建出来却认领不了」的下一环。

## 目标

1. 派发的整理任务状态从 `backlog` 改为 `todo`，点派发后任务直接可认领执行，去掉一次人工批准步骤。
2. 同步更新代码注释与测试断言，保持文档与实现一致。
3. 不扩大派发范围、不改派发正文/清单、不改全局配置、不改 taskboard 台账、不升版本号。

## 目标文件

- `/home/mirror/src/dsh-governance/lib/arch-board.js`：
  - `:56` 注释「status 只能是 backlog/todo」保留（仍是 taskboard 合法口径），但在 `buildReorgTask` 附近补一句说明为何本派发选 `todo`（派发即可认领）。
  - `:105` `status: 'backlog'` → `status: 'todo'`。
- `/home/mirror/src/dsh-governance/test/architecture.test.js`：
  - `:214` `assert.equal(body.status, 'backlog')` → `assert.equal(body.status, 'todo')`。
- `/home/mirror/src/dsh-governance/CHANGELOG.md`：加一条本轮记录（版本号不变 0.13.0）。
- `/home/mirror/src/dsh-governance/agent/记忆回流.md`：若出现红灯按症状/原因/修正回流。

## 验证

```bash
cd /home/mirror/src/dsh-governance
node --check lib/arch-board.js && node --check test/architecture.test.js
npm test
dsh-gate plan agent/plans/2026-12-13-dispatch-task-todo.md
```

部署（同版本覆盖）：`bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev dsh-governance`（测试绿才继续），15s 延时 timer 重启 dsh-web。部署后在治理环面板对 work-flow 点「派发整理任务」，核对：

- 面板返回「上次动作：成功」并给出任务 id；
- `taskboard_get <id>` 显示状态为 **todo**（不是 backlog），任务在 work-flow 项目（id 4300d086-c797-438c-b1e4-a8414cd7e106）；
- 验证后把该验证任务软删除（taskboard_delete）。

判据：语法检查通过；`npm test` 全绿（基线 379，Fail 0）；`dsh-gate plan` exit 0；GUI 派出的任务状态为 todo 且可认领。

## 明确不做

- 不改 taskboard 的认领规则（claim=todo→in_progress 是宿主行为）。
- 不改派发任务的 title/description/prompt/checklist 内容，只改 status 一个字段。
- 不改全局 default.json、预设 JSON、DOC_METHODS、VERIFY.md。
- 不升版本号（0.13.0 同版本覆盖）、不执行 approve、不动宿主配置。
