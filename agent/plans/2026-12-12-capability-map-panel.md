# 计划：把「三问能力地图 + 按项目类型预设」做成面板只读视图（附属能力界面落地）

## 背景

用户已拍板（m02894）：「按照你推荐的来。1. 这个作为这个插件的一个附属能力。2. 按项目类型分多套预设」，
随后 m03132「那么继续」确认继续做界面落地。

主线（用户 m02823）：dsh-governance 是元层整合器，把开源 DSH 插件整合成一套自己的工作流。
用户反复要回答三个问题：①DSH 本身已有哪些能力；②插件能提供哪些能力；③最终到底需要哪些能力。
其中「文档架构生成/选型」只是对记忆功能的补充——一个附属能力，不是主体。

本轮之前已完成：修正 ~/.dsh/AGENTS.md、写 docs/参考/工作流能力地图-三问盘点-2026-12-12.md、
校准 6 套预设 description 的「【按项目类型选型：…】」锚点。本轮把这三类信息做成面板里的
**只读视图**，让人在治理环里就能看到全貌，不改任何配置、不引入按区开关。

## 事实核查（已实测，来自本轮源码阅读）

- 宿主插件是进程级：`~/.dsh/profiles/web/` 一份，没有按区启停钩子（lib/architecture.js 结论）。
  所以能力地图整体只读展示，不能按区开关。
- `scheme.mjs` 的 `normalize()` 只保留 docs 段，`capabilities` 键会被丢弃；验证闭环全局生效，
  不按区声明。面板只读视图不写 `agent/workflow.json` 的 capabilities。
- 数据源都已存在：`lib/plugins.js` 的 `pluginBoard()` 给出插件六域实况；
  `lib/scheme.mjs` 的 `readPresets()` 给出 6 套预设；`scheme.js` 的 `SHARED` 给出 5 项共享设施。
  内置能力清单由 DSH 宿主提供（可从 index.js / package.json / 已装插件反推），做静态盘点即可。
- route.js 的 POST 是 if 链分发，新增只读动作照 `arch`（约 187-195 行）写法；
  三道门（peer loopback / Host loopback / 同源 Origin+JSON）对所有动作统一生效。

## 目标

在治理环面板新增一个**只读**的「能力地图」分区，回答三问：

1. DSH 已有能力（内置底座六组）——静态盘点，只读。
2. 插件可提供能力（六域）——复用 pluginBoard() 实况，只读。
3. 最终需要的能力 + 按项目类型预设选型——6 套预设的 description 锚点，只读展示。

**核心约束**：纯只读，绝不写任何文件；不引入按区开关；不新增第三方依赖；数据源全部复用现有模块。

## 目标文件

- `~/src/dsh-governance/lib/capability-map.js`（新）：三问数据合成模块，只读，
  纯函数式（入参为现有数据源快照，出参为结构化能力地图）。
- `~/src/dsh-governance/index.js`：新增 `capabilityInfo()` API，调用数据模块合成结果。
- `~/src/dsh-governance/lib/route.js`：新增只读 POST 动作 `capability-map`。
- `~/src/dsh-governance/client.js`：在治理环面板新增「能力地图」只读分区（三问 tab 或分段）。
- `~/src/dsh-governance/test/capability-map.test.js`（新）：数据模块单测。
- `~/src/dsh-governance/test/panel-contract.test.js` 或新测试：路由/面板契约测试。
- `~/src/dsh-governance/{package.json,CHANGELOG.md}`：版本号升 0.13.0，CHANGELOG 记新增与测试数。

## 验证

```bash
cd /home/mirror/src/dsh-governance && npm test
cd /home/mirror/src/dsh-governance && node --check client.js && node --check index.js && for f in lib/*.js lib/*.mjs; do node --check "$f" || exit 1; done
cd /home/mirror/work-flow && node agent/gates/docs-index-sync.mjs
cd /home/mirror/work-flow && node agent/gates/plugin-manifest.mjs
cd /home/mirror/work-flow && node agent/gates/verdict-reflow.mjs
```

判据：`npm test` 全绿（含新增 capability-map 用例：三问结构、只读无副作用、数据来源正确、
面板契约）；全部 `node --check` 通过；三闸 exit 0。

交付流程：测试全绿后跑安全评审 subagent（无上下文只读找授权绕过/身份降级/判断分叉），
报出的洞先写失败测试再修；然后 `bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/dsh-governance
--verify '<版本专属判据>'` 重装延时重启并验收；最后按治理闭环产 verdict、verify、audit、写记忆回流。

## 明确不做

- 不做按区启停插件（宿主不支持，进程级）。
- 不在 `agent/workflow.json` 写 `capabilities` 键（会被静默忽略）。
- 不让面板执行任何写入/安装/批准动作——本分区纯只读。
