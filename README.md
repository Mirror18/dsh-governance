# dsh-governance

> DeepSeek Harness (DSH) 工作流方案管理器与整体架构看板插件。
> 官方定位：整合全平台插件、提供整体架构看板、实现跨工作区方案管理与交付前验证闭环。

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Node: >=24.9.0](https://img.shields.io/badge/node-%3E%3D24.9.0-brightgreen.svg)](package.json)
[![DSH: >=0.2.2-rc.5](https://img.shields.io/badge/dsh-%3E%3D0.2.2--rc.5-orange.svg)](package.json)

---

## 1. 核心特性与架构设计

### 1.1 双层分工体系（共享设施 vs 项目方案）
- **共享设施层（平台级只读）**：记忆体 (`mnemon`)、Wiki 规则约定、验证 CLI (`dsh-gate`)、任务看板 (`dsh-taskboard`)、联网检索等为平台共享能力，全局只读体检，不可在单区内随意关闭。
- **项目自定义层（工作区自主）**：每个工作区仅自主声明两件事：
  1. **文档搭建方法**：声明 `docs.method`（`diataxis` / `kcs` / `story-bible` / `code-as-truth` / `sop` / `freeform`）与文档入口 `entry`。
  2. **本区验证判据**：通过 `VERIFY.md` 声明本区专属闸门脚本。判据是本区的，跑判据的 CLI 是共享的。

### 1.2 三层方案合并机制
配置合并遵循 **全局默认 ← 预设模板 ← 项目声明** 逐层覆盖：
- 全局默认：`~/.dsh/dsh-governance/schemes/default.json`
- 预设模板：`~/.dsh/dsh-governance/schemes/presets/<name>.json`
- 项目配置：`<工作区>/agent/workflow.json`

### 1.3 整体架构看板与生命周期锁定
侧栏名称是「项目架构」，页标题是「项目整体架构」，设置里的插件页签是「治理环」。页头胶囊是「版本 x.y.z · 人审归宿主」。标题不带表情。错误写在页内红色条上，不用浏览器 `alert`。

左侧先是「全局架构层（本机一份）」，下面是工作区列表。每个在位工作区显示「已锁定」或「可首次搭建」，以及方法名。目录声明和指纹不一致时标「不一致」，有未批准闸门时标「待审」，最近一份判定是红灯的闸门标「红灯」。目录不在了显示「目录不在了」。

点「全局架构层」时，右侧卡片顺序是：

1. **工作流插件缝合**（五个插件怎么接成一条工作流；里面有一条结构说明用的五阶线，不代表某个工作区的红灯）
2. **全局架构层（本机一份，可调）**：分段编辑「定位」「插件联动」「验收说明」，自由 JSON 收在「高级：自由 JSON」里，按钮是「保存全局架构」
3. **知识库架构识别规则（内置只读）**
4. **全局注入（AGENTS.md / skills，只读）**
5. **共享设施（全项目一份，只读）**
6. **工作流相关插件（进程级共享，只读）**
7. 有上次动作时再显示「上次动作」
8. **判定分层**

点某个工作区时，右侧从上到下是：

1. **状态栏**：已锁定 / 可首次搭建；声明与目录是否一致；待审个数；红灯个数
2. **闸门：通用 + 本区自定义**
3. **目录指纹：声明 vs 实况**
4. **首次搭建**或**架构已锁定**
5. **流水线**（一条线，红灯那一段标红）
6. **记忆中枢**
7. **跨工作区任务**
8. 有上次动作时再显示「上次动作」

锁定用两个信号，任一成立即锁（`lib/architecture.js` 的 `architectureState`）：

- `~/.dsh/sessions/<projectKey>/` 里已经有会话目录；
- `agent/workflow.json` 与 `VERIFY.md` 都在（骨架已搭完）。

未锁定时卡片标题是「首次搭建：工作区名」，胶囊「未锁定」，选预设后按钮是「搭建架构」。这一次会写 `agent/workflow.json`，再调 `dsh-gate init` 幂等补 `VERIFY.md` 与 `agent/` 骨架，并在入口文件还不存在时落文档桩。已锁定的工作区不在面板里改文件。胶囊是「已锁定」。目录和声明不一致时，「派发整理任务」在目录指纹卡旁边；一致时，这个按钮在锁定卡上。它只往该区的 taskboard 派一条 backlog 整理任务。

预设下拉读的是 `~/.dsh/dsh-governance/schemes/presets/*.json` 的 `label`。`docs.method` 只接受 `diataxis`、`kcs`、`story-bible`、`code-as-truth`、`sop`、`freeform`。

左侧还可以「注册工作区」：填家目录内已存在的绝对路径。这一步只注册，不搭骨架。

### 1.4 交付前验证闭环与看板上的红灯
交付前 ask 和看板上的红灯各看各的文件事实：

- **交付前 ask**（`lib/verdicts.js` 的 `evaluateVerify`）：交付动作是 `git commit` / `git push`、`taskboard_move` 到 `in_review`、`taskboard_execution_report`。跑 `dsh-gate` 本身不会触发这次询问。没有 `VERIFY.md`，或 6 小时内没有仍可用的合格 verdict，就返回 `ask`。合格要同时满足：`pass === true`、`exit === 0`、闸门名、16 位 `criteriaHash`、`startedAt`、脚本还在且哈希未变、`agent/gate-approvals.json` 里有同一哈希。
- **看板上的「红灯」**（`lib/board-view.js`）：每个闸门只看 `agent/verdicts/` 里最新一份。`pass === false` 或 `exit !== 0` 算红灯；`pass === true` 且 `exit === 0` 算通过。也认 synergy 样本里的 `verdict: PASS|FAIL`。个数等于最新一份判成红灯的闸门数。6 小时窗口不参与这个数。闸门卡上的字是「通过」「红灯」或「尚无判定」。

通用闸门的「验收通过条件」只读。本区自定义闸门（`docs.gates.add`）可以改这句说明，按钮是「保存验收条件」。`pass` 只给人看，判定不读它。每条闸门还有「运行闸门」（spawn `dsh-gate gate <名称>`，请求体不带 `DSH_GATE_APPROVED`）和「复制 approve 命令」（复制 `dsh-gate approve <名称>`）。待审提示写明批准要在终端做，agent 不得自己批准。

流水线卡上，协同健康度来自 `getPipelineStatus`。还有未写入回流台账的红灯时，按钮是「红灯回流 (N)」，把一条锚点追加到 `agent/记忆回流.md`。同卡可以「推演联动门禁」，结果可以「复制」或「填入跨区任务信封」。填入只改下面表单里的标题和说明，不生成信封，也不建任务。

### 1.5 工作流插件缝合
全局视图第一张卡是「工作流插件缝合」。按钮是「一键生态体检」和「查看推荐配置补丁」。每个插件还有「查看推荐配置补丁 (YAML/JSON)」。

体检函数 `diagnosePluginAlignment` 看的是：profile 里有没有这个包，以及 `~/.dsh/profiles/web/cordis.patch.yml` 的原文里有没有配置键这串字（不核对推荐值）。返回字段是 `driftCount`、`diagnoses[].title`、`hasDrift`。面板却去读 `overallAligned`、`diagnoses[].name`、`aligned`、`missingConfigs`。所以点完体检，胶囊停在「存在待调优项」，每一行标题是空的、标记是「建议调整」。

组件列表的「已就绪 / 未检测到」读的是 `item.status.installed`。`auditStitchStatus` 把 `installed` 放在条目顶层，没有 `status`。因此列表胶囊显示「未检测到」。摘要胶囊用的 `configured`、`patched` 也不在返回里，会显示成 `0`。包是否在位看接口里的 `summary.ready`。

「查看推荐配置补丁」展示的是 `generateFullStitchConfig()` 的原文（含 `storageScope: workspaces`、`isolation: worktree`、`pinPrompt: true`、`autoLockMinutes: 15`）。单个插件的片段来自 `WORKFLOW_STITCH_BLUEPRINT`，键名和整份片段并不相同。两处都只展示文字，不写进 profile。

---

## 2. 工程目录结构

```
.
├── index.js             # 插件运行时入口（Cordis 插件机制、pre-execute 钩子挂载）
├── client.js            # 前端 Web 设置面板（注入 DSH 设置中心 slots）
├── package.json         # 插件配置与导出声明
├── icon.svg             # 插件图标
├── lib/
│   ├── architecture.js  # 会话探测、锁定、首次搭建写盘
│   ├── arch-board.js    # 「派发整理任务」的请求体（不直接改已锁定区）
│   ├── board-view.js    # 列表/状态栏的不一致、待审、红灯，以及流水线着色
│   ├── fingerprint.js   # 目录指纹（声明优先，不改 docs.method）
│   ├── global-arch.js   # 全局架构层配置读写
│   ├── verdicts.js      # 交付动作识别与 6 小时合格 verdict
│   ├── scheme.mjs       # 方案合并、六种文档方法、DEFAULT_GATES
│   ├── services/        # 记忆热身、跨区信封、缝合体检、流水线健康度
│   └── …                # policy、route、runner、injections 等
├── test/                # node:test，入口是 npm test（test/*.test.js）
├── scripts/             # 本仓治理脚本
└── docs/                # Diátaxis 知识库
```

---

## 3. 开发、测试与自验

### 3.1 运行单元测试
本项目零外部依赖，使用 Node.js 24 原生测试框架：
```bash
npm test
```
失败数为 0 才算过。没有外部 `dsh-gate` 或本机 web profile 时，个别用例会 `skip`，跳过不是失败。

### 3.2 运行工程自验闸门
```bash
node agent/gates/docs-index-sync.mjs    # 检查全仓文档与 README 索引同步
node agent/gates/plugin-manifest.mjs    # 检查插件 manifest 与导出规范
dsh-gate audit                         # 审计工作区交付与 verdict 合规性
```

---

## 4. 文档知识库索引

本工程文档遵循 Diátaxis 架构规范，完整收录于 `docs/` 目录：

### 4.1 教程（Tutorial）
- [docs/教程/DSH治理插件开发入门与实战-2026-12-07.md](docs/教程/DSH治理插件开发入门与实战-2026-12-07.md)：从零入门插件架构、生命周期、本地开发与验证闭环。

### 4.2 解释（Explanation）
- [docs/解释/工作流插件体系搭建与生态缝合蓝图-2026-12-07.md](docs/解释/工作流插件体系搭建与生态缝合蓝图-2026-12-07.md)
- [docs/解释/记忆系统治理与跨工作区任务协同深度融合-2026-12-07.md](docs/解释/记忆系统治理与跨工作区任务协同深度融合-2026-12-07.md)
- [docs/解释/工作流方案管理器-不是验证门禁-2026-12-06.md](docs/解释/工作流方案管理器-不是验证门禁-2026-12-06.md)
- [docs/解释/全局架构层与插件联动-2026-12-06.md](docs/解释/全局架构层与插件联动-2026-12-06.md)
- [docs/解释/一个插件还是两个-验证闭环并入治理环-2026-12-06.md](docs/解释/一个插件还是两个-验证闭环并入治理环-2026-12-06.md)
- [docs/解释/文档搭建规范-按知识库方法选型-2026-12-06.md](docs/解释/文档搭建规范-按知识库方法选型-2026-12-06.md)
- [docs/解释/工作流总览-四层不是四个方向-2026-12-05.md](docs/解释/工作流总览-四层不是四个方向-2026-12-05.md)
- [docs/解释/多工作区分区方案-五类区域与可回滚注入-2026-12-05.md](docs/解释/多工作区分区方案-五类区域与可回滚注入-2026-12-05.md)
- [docs/解释/DSH治理环-约束编排与进化的扩展层实现-2026-12-03.md](docs/解释/DSH治理环-约束编排与进化的扩展层实现-2026-12-03.md)
- [docs/解释/记忆生命周期与方向退役-2026-12-03.md](docs/解释/记忆生命周期与方向退役-2026-12-03.md)
- [docs/解释/工作流Wiki地图与生长规则-2026-12-06.md](docs/解释/工作流Wiki地图与生长规则-2026-12-06.md)
- [docs/解释/多agent协作-边界与落地.md](docs/解释/多agent协作-边界与落地.md)

### 4.3 参考（Reference）
- [docs/参考/故障与决策.md](docs/参考/故障与决策.md)
- [docs/参考/插件能力矩阵-能力点配置与区域适配-2026-12-05.md](docs/参考/插件能力矩阵-能力点配置与区域适配-2026-12-05.md)
- [docs/参考/五区验证与记忆登记总表-2026-12-06.md](docs/参考/五区验证与记忆登记总表-2026-12-06.md)
- [docs/参考/插件体检实况-2026-12-05.md](docs/参考/插件体检实况-2026-12-05.md)
- [docs/参考/多根工作区插件-2026-12-04.md](docs/参考/多根工作区插件-2026-12-04.md)
- [docs/参考/LLM-Wiki与可生长记忆体-方案调研-2026-12-05.md](docs/参考/LLM-Wiki与可生长记忆体-方案调研-2026-12-05.md)
- [docs/参考/事件簿.md](docs/参考/事件簿.md)
- [docs/参考/记忆实现对比-2026-12-03.md](docs/参考/记忆实现对比-2026-12-03.md)
- [docs/参考/编码工作流规范-2026-12-09.md](docs/参考/编码工作流规范-2026-12-09.md)
- [docs/参考/编码工作流-分册/](docs/参考/编码工作流-分册/README.md)：人看版加四份按工作区分开的 AI 执行卡

### 4.4 操作指南（How-to）
- [docs/操作指南/从零初始化工作流插件体系与配置对齐.md](docs/操作指南/从零初始化工作流插件体系与配置对齐.md)
- [docs/操作指南/记忆中枢一键热身与跨工作区任务协同操作指南.md](docs/操作指南/记忆中枢一键热身与跨工作区任务协同操作指南.md)
- [docs/操作指南/自写插件开发工作流.md](docs/操作指南/自写插件开发工作流.md)
- [docs/操作指南/重装治理插件并验收-含验证闭环-2026-12-06.md](docs/操作指南/重装治理插件并验收-含验证闭环-2026-12-06.md)
- [docs/操作指南/从零搭工作流-插件配置蓝图-2026-12-05.md](docs/操作指南/从零搭工作流-插件配置蓝图-2026-12-05.md)
- [docs/操作指南/全项目验证闭环-全局约定CLI与事后审计-2026-12-06.md](docs/操作指南/全项目验证闭环-全局约定CLI与事后审计-2026-12-06.md)
- [docs/操作指南/验证闭环-计划闸与记忆回流-2026-12-06.md](docs/操作指南/验证闭环-计划闸与记忆回流-2026-12-06.md)
- [docs/操作指南/治理环工作流.md](docs/操作指南/治理环工作流.md)
- [docs/操作指南/治理环-实施与开发记录-2026-12-03.md](docs/操作指南/治理环-实施与开发记录-2026-12-03.md)
- [docs/操作指南/我现在有什么-产物清单与下一步决策-2026-12-05.md](docs/操作指南/我现在有什么-产物清单与下一步决策-2026-12-05.md)
- [docs/操作指南/升级后兼容复核.md](docs/操作指南/升级后兼容复核.md)
