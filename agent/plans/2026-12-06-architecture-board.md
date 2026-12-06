# 计划：面板改为「项目整体架构看板」（首次搭建选型 + 锁定 + 派发整理）

## 背景

用户 m01099 / m01214 两轮反馈：

1. **压测数字过高**（m01099「压测调的太高了，这个只是我自己个人使用的项目」）——
   `MAX_VERDICT_SCAN = 200`、`MAX_SCHEME_BYTES = 256KB` 是按 2 万份 verdict 压测定的，
   个人项目不需要这个量级。
2. **面板和实际情况不符**（m01099「这个做的面板，跟情况不符合」）——现在的面板是
   「工作区 × 文档方法」的平铺勾选，没有「首次搭建」的概念，也不区分「能不能改」。
3. **面板要做成项目的整体架构看板**（m01099 原话）：
   「使用的文档格式，都给我先做好预设，各种方案给列举出来，选择之后，会影响项目的第一次运行搭建。
     本质上是将 init 这个模式，给转移到这个面板中进行调整。后续是不能更改的。
     这里是项目的整体架构看板。选择只影响第一次搭建的时候。所以要不将新建工作区，给放到这里去做。
     当进行第一次会话之后，面板上就无法更改架构，但是里面的闸门，还有架构，可以有一个整理，
     也就是派发任务到对应的项目工作区当中，将其更改为对应的架构。」
4. **要看三方插件**（m01214）：
   「这些功能的实现，其实是和三方插件有关。所以上面还要有都启用了哪些相关的工作流插件，
     又可以使用哪些工作流插件。虽然不确定能否按照每个工作区去启用不同的插件。
     如果可以，那么每个工作区插件启用的情况，都可以做自定义化处理。
     如果不可以，那么就给显示是给用的三方插件，给调整成什么样。里面又是怎么确定配置的。」

## 事实核查（本轮已实测）

- **每个工作区能否单独启用插件：不能。** 宿主 plugin loader 是进程级（与 D-31 同一结论），
  `~/.dsh/profiles/web/package.json` + `cordis.patch.yml` 是整进程一份。
  所以面板只能「显示全局启用了哪些 + 哪些被调成了什么样 + 配置在哪」。
- **能否在面板新建工作区：能。** 宿主有 `ctx.workspaceRegistry.create(path, title)`
  （`@deepseek-ai/dsh-workspace/lib/index.js:408`），内部走 realpath 规范化 + 必须是已存在目录。
- **如何判断「第一次会话」**：宿主按 `projectKey(cwd)` 把会话落在
  `~/.dsh/sessions/--<path-slug>--/<sessionId>/`（编码规则见
  `@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js:882`）。目录里没有会话目录 = 还没跑过。
  实测 12 个工作区：`my-agent` 0 个会话（唯一可首次搭建的），其余 11 个都已跑过。
- **`dsh-gate init` 是共享 CLI 的能力**，插件只调用、不自己实现（D-36 的分层纪律）。

## 目标

面板从「每区勾文档方法」改成三块，对应三条事实：

| 面板块 | 内容 | 可写？ |
|---|---|---|
| 共享设施 | 记忆体 / Wiki 规则 / 验证 CLI / 看板 / 联网——只读在位检查 | 否 |
| 工作流插件 | 全局启用了哪些、哪些被停用/补丁/link:、配置来自哪个文件、为什么不能按区 | 否 |
| 工作区架构 | 未跑过会话的区：选预设 → 应用 → 搭骨架（= panel 里的 init）<br>已跑过的区：只读展示 + 「派发整理任务」 | 首次可写，之后只派任务 |

**核心约束**：架构一旦有会话就锁定。之后改架构的唯一路径是**派发一条 taskboard 任务**到那个区，
由那边的会话按任务描述自己改（= 用户说的「整理」）。

## 目标文件

- `~/src/dsh-governance/lib/architecture.mjs`（新）：预设表、会话探测（projectKey 复刻）、
  锁定判定、骨架应用（写 workflow.json + 调 `dsh-gate init`）。
- `~/src/dsh-governance/lib/plugins.mjs`（新）：读 profile 依赖 + patch 停用项，
  分类出工作流相关插件、被调整成什么样、配置来源。
- `~/src/dsh-governance/lib/scheme.mjs`：降 `MAX_VERDICT_SCAN` / `MAX_SCHEME_BYTES` 到个人项目量级。
- `~/src/dsh-governance/index.js`：新增 `archInfo` / `createWorkspace` / `applyArchitecture` 三个 API，
  `schemeInfo` 合并进 archInfo。
- `~/src/dsh-governance/client.js`：重写为架构看板三块。
- `~/src/dsh-governance/test/architecture.test.js`（新）。
- `~/src/dsh-governance/{package.json,CHANGELOG.md}`：0.10.0。
- `~/work-flow/docs/解释/工作流方案管理器-不是验证门禁-2026-12-06.md`：补「首次搭建锁定」一节。
- `~/work-flow/agent/{LEDGER.md,STATE.md}`：D-37。

## 验证

```bash
cd /home/mirror/src/dsh-governance && npm test
cd /home/mirror/work-flow && node agent/gates/docs-index-sync.mjs
cd /home/mirror/work-flow && node agent/gates/verdict-reflow.mjs
cd /home/mirror/work-flow && node agent/gates/plugin-manifest.mjs
```

判据：`npm test` 全绿（含新增 architecture 用例：会话探测、锁定、预设应用、拒绝对已锁定的区写盘）；
三闸 exit 0；`node --check client.js index.js lib/*.mjs` 全过。
