# dsh-governance

> 缝合 DSH 里的各个插件，用它们各自的能力。
> 这个插件管它们怎么配合，管你怎么管理这套配合，并在把能力聚合到一起时省成本。

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Node: >=24.9.0](https://img.shields.io/badge/node-%3E%3D24.9.0-brightgreen.svg)](package.json)
[![DSH: >=0.2.2-rc.5](https://img.shields.io/badge/dsh-%3E%3D0.2.2--rc.5-orange.svg)](package.json)

---

## 1. 核心特性与架构设计

### 1.1 插件做什么，约束怎么划

插件的事情是缝合。全局视图第一张卡是「插件配合」：每一行一个被缝进来的插件，看它在不在位、配置有没有漂移、贡献哪条能力、交给哪个插件、缺口是什么，以及这条能力的成本口径（上下文 / Token / 配额）。同一件事只让一个插件做，不把每个插件的注入都叠进每个会话。不新造计费，没有数据就只写口径，不写数字。

下面两层是约束怎么划，不是插件的目的：

- **共享设施（本机一份，只读）**：记忆体 (`mnemon`)、Wiki 规则、验证 CLI (`dsh-gate`)、任务看板 (`dsh-taskboard`)、联网检索。不按工作区开关。
- **每个工作区自己定的**：
  1. **文档搭建方法**：`docs.method`（`diataxis` / `kcs` / `story-bible` / `code-as-truth` / `sop` / `freeform`）与文档入口 `entry`。
  2. **本区验证判据**：`VERIFY.md` 里的闸门脚本。判据是本区的，跑判据的 CLI 是共享的。

### 1.2 三层方案合并机制
配置合并遵循 **全局默认 ← 预设模板 ← 项目声明** 逐层覆盖：
- 全局默认：`~/.dsh/dsh-governance/schemes/default.json`
- 预设模板：`~/.dsh/dsh-governance/schemes/presets/<name>.json`
- 项目配置：`<工作区>/agent/workflow.json`

### 1.3 治理环面板与工作区锁定
侧栏、页标题、设置里的插件页签都是「治理环」。页头胶囊是「版本 x.y.z · 人审归宿主」。标题下面三格一直在：这些插件怎么配合、人怎么管理这套配合、哪里在省成本。两条视图都看得到。标题不带表情。错误写在页内红色条上，不用浏览器 `alert`。

左列标题是「配合与工作区」。第一个节点是「全局配合（本机一份）」，下面是工作区列表。每个在位工作区只显示名称和方法。目录不在了显示「目录不在了」。锁定、声明不一致、待审、红灯只出现在选中工作区的状态栏。

点「全局配合」时，右侧卡片顺序是：

1. **插件配合**：主线入口。卡里按「哪里在省成本」「这些插件怎么配合」分段。读 `stitch-diagnose` 的 `installed`、`dataReady`、`hasDrift`、`driftCount`，以及 `summary.ready`（`installed` 且 `dataReady` 的个数）。每一行分成能力、交接、成本三格，以及「成本叠注入」。按钮是「刷新配合」「看推荐片段」「准备写入」「准备安装」「准备补齐缺失」。片段只展示，不写入 profile。写入要先看到 `before → after`，再按「确认写入」。不在位的一行都有「准备安装」，包括 `dsh-gate`。预览里每一行有自己的命令：插件包是 `dsh plugin --profile web add <包名>`，`dsh-gate` 是 `node bin/install-dsh-gate.mjs --yes`。可以安装时按钮是「确认安装」。预览总说明句写成「确认后才会执行 dsh plugin --profile web add」；`dsh-gate` 不执行这句里的命令，走它自己那一行的安装程序。成本写在这张卡上，口径是「会叠上」「可能叠上」「未叠上」，不另开一张卡，也不报 Token 数。
2. **全局说明（本机一份，可调）**：说明文字。分段编辑「这个插件做什么」「给所有区看的一句说明」「插件联动」「验收说明」。自由 JSON 收在「高级：自由 JSON」里，按钮是「保存全局说明」。这些说明不会去改别的插件，也不参与判定。
3. **知识库架构识别规则（内置只读）**
4. **全局注入（AGENTS.md / skills，只读）**
5. **共享设施（全项目一份，只读）**
6. **工作流相关插件（进程级共享，只读）**：启用了哪些、被调成什么样、配置由谁写
7. 有上次动作时再显示「上次动作」
8. **判定分层**

点某个工作区时，右侧从上到下是：

1. **状态栏**：四格，分别是架构（已锁定 / 可首次搭建）、文档方法（声明与目录是否一致）、人审（待审个数）、闸门（红灯个数）。下面一行写明红灯和交付前询问是两套口径。760px 及更窄时，页头三格和能力、交接、成本三格改成一列，状态四格改成两列
2. **首次搭建**或**架构已锁定**
3. **目录指纹：声明 vs 实况**
4. **闸门：通用 + 本区自定义**
5. 有上次动作时再显示「上次动作」

锁定用两个信号，任一成立即锁（`lib/architecture.js` 的 `architectureState`）：

- `~/.dsh/sessions/<projectKey>/` 里已经有会话目录；
- `agent/workflow.json` 与 `VERIFY.md` 都在（骨架已搭完）。

未锁定时卡片标题是「首次搭建：工作区名」，胶囊「未锁定」，选预设后按钮是「搭建架构」。这一次会写 `agent/workflow.json`，再调 `dsh-gate init` 幂等补 `VERIFY.md` 与 `agent/` 骨架，并在入口文件还不存在时落文档桩。已锁定时胶囊是「已锁定」，卡片文案是「锁定区不在这里改文件」。`architectureState` 拦住的是 `applyArchitecture` 再改骨架。「派发整理任务」固定在这张锁定卡上，和预设下拉在一起，不随指纹是否一致换位置。它只往该区的 taskboard 派一条 backlog 整理任务。目录指纹卡只对照，不放这个按钮。锁定的工作区不能从面板改自定义闸门，见 §1.4。

预设下拉读的是 `~/.dsh/dsh-governance/schemes/presets/*.json` 的 `label`。`docs.method` 只接受 `diataxis`、`kcs`、`story-bible`、`code-as-truth`、`sop`、`para`、`zettelkasten`、`adr`、`journal`、`freeform`。

左侧还可以「注册工作区」：填家目录内已存在的绝对路径。这一步只注册，不搭骨架。

### 1.4 交付前验证闭环与看板上的红灯
交付前 ask 和看板上的红灯各看各的文件事实：

- **交付前 ask**（`lib/verdicts.js` 的 `evaluateVerify`）：交付动作是 `git commit` / `git push`、`taskboard_move` 到 `in_review`、`taskboard_execution_report`。跑 `dsh-gate` 本身不会触发这次询问。没有 `VERIFY.md`，或 6 小时内没有仍可用的合格 verdict，就返回 `ask`。合格要同时满足：`pass === true`、`exit === 0`、闸门名、16 位 `criteriaHash`、`startedAt`、脚本还在且哈希未变、`agent/gate-approvals.json` 里有同一哈希。
- **看板上的「红灯」**（`lib/board-view.js`）：每个闸门只看 `agent/verdicts/` 里最新一份。`pass === false` 或 `exit !== 0` 算红灯；`pass === true` 且 `exit === 0` 算通过。也认 synergy 样本里的 `verdict: PASS|FAIL`。个数等于最新一份判成红灯的闸门数。6 小时窗口不参与这个数。闸门卡上的字是「通过」「红灯」或「尚无判定」。

通用闸门的「验收通过条件」只读。本区自定义闸门（`docs.gates.add`）的说明可以改，按钮是「保存验收条件」。`pass` 只给人看，判定不读它，改这句不会让合格 verdict 变松。每条闸门有「运行闸门」（spawn `dsh-gate gate <名称>`，请求体不带哈希）。待审的一行写出闸门名和当前脚本的 16 位哈希。点「确认批准」，或由人执行随包 `dsh-gate approve <闸门名>`，才把 `{ "<闸门名>": { "hash", "approvedAt" } }` 写入该区 `agent/gate-approvals.json`。两条路是同一份记录。面板这条没有 `confirm: true` 不写。打开面板、加载插件都不写。只批准 `VERIFY.md` 里声明、且落在本区的 `.mjs` / `.js`。合法闸门上这条 CLI 写入当前脚本哈希并成功退出；未声明、路径或区外脚本不写。插件的 `ACTIONS` 和路由的 `GATE_ACTIONS` 都不含 `approve`。面板上没有「复制 approve 命令」。脚本改了，旧哈希对不上，这一行重新变成待审。合格 verdict 仍要 `pass === true`、`exit === 0`、闸门名、16 位 `criteriaHash`、可解析的 `startedAt`、脚本还在且哈希未变、人审记录里的哈希与当前脚本一致。这套条件没有放宽。

「保存验收条件」和「添加自定义闸门」走 `gate-set`。写入前检查 `lib/architecture.js` 的 `architectureState`：`locked = sessions > 0 || skeleton.ready`，skeleton ready 是 `agent/workflow.json` 和 `VERIFY.md` 都在。锁定就拒绝，不写盘。人审「确认批准」和 `dsh-gate approve` 不检查这把锁。`architectureState` 仍然拦住 `applyArchitecture` 再改骨架。

状态栏和闸门卡把上面两套口径写在页面上。红灯个数来自 `boardSignalsFromFacts`，闸门行来自 `latestVerdicts`。交付前询问仍由 `evaluateVerify` 决定，面板不拿 6 小时窗口给红灯变色。

### 1.5 插件配合与插件实况

「插件配合」读的是 `diagnosePluginAlignment()`。`arch` 响应里带 `stitchDiagnose`。刷新走 `POST` action `stitch-diagnose`。推荐片段走 `stitch-snippet`，只展示，不写入 profile。

一行的在位看该行的 `installed` 与 `dataReady`。就绪个数看 `summary.ready`。配置漂移看该行的 `hasDrift` 和总数 `driftCount`。`file` 就是 `cordis.patch.yml` 的键，按 `- id:` 分段读出嵌套值再和推荐值比。推荐对象只要求列出的字段一致，旁边多出来的键不算漂移。注释里出现键名不算已配置。`installed` 不单独计入 `hasDrift`。`hasDrift` 只在某一项配置或补丁的 `matches === false` 时为真。`configs` 和 `patches` 都空的插件（`dsh-squeeze`、`billion-context`、`dsh-context`、`dsh-planning-with-files`、`@liustack/modsearch`）没装上也是无漂移。`dsh-gate` 的 `architecture` 把探测路径上有没有可执行文件当成 `matches`，没有则这一行有漂移。探测先看 `DSH_GATE_CLI`，再看 `/home/mirror/bin/dsh-gate` 和 `~/bin/dsh-gate`。`approvalToken` 的 `matches` 是空，不计入漂移。

不单在这份 YAML 里的项，行上写它实际在哪、对不对、为什么不能写：

- `allowClaimFromLinkedRoots`：若 `cordis.patch.yml` 里已经有这个键，确认后只改这个键。否则读 `~/.dsh/dsh-taskboard.json`。台账里没有这个键时，按能力矩阵的默认「关」来比。面板不改台账，也不为看板新造一段 patch。
- `isolation`：只读同一份台账。文档没写缺省值，键不在就不判成 `worktree`。面板不写台账，因为看板自己也在写它。
- `turnErrorCapture` 和 streamfold 的站点补丁：只核对 `profile/patches/` 里的文件是不是普通文件，以及 `pnpm-workspace.yaml` 有没有登记。蓝图没有补丁正文，面板不生成、不覆盖补丁。
- `architecture`：看探测路径上有没有 `dsh-gate`。这不是 `AGENTS.md` 里的键。面板不改 `AGENTS.md`。缺的 CLI 用随插件的安装程序链到 `~/bin/dsh-gate` 或 `DSH_GATE_CLI`，不执行 `npm install -g`，也不覆盖已有文件。
- `approvalToken`：推荐值是 `{ "<gate>": { "hash": "<16位哈希>", "approvedAt": "<ISO时间>" } }`，和各工作区 `agent/gate-approvals.json` 的记录形状一致，不是环境变量 `DSH_GATE_APPROVED`。「看推荐片段」把这个对象打成 JSON。插件配合这一行的 `matches` 是空，不展示推荐值，也不对某一个工作区的哈希做比对，也不写入。写入在工作区闸门行的「确认批准」，或由人执行随包 `dsh-gate approve <闸门名>`。两条路是同一份记录。

「准备写入」走 `stitch-apply-preview`，先列出 `before → after`。`stitch-apply` 必须带 `confirm: true` 才写。它只改该插件在蓝图里、且落在 `cordis.patch.yml` 的键，保留其它 `- id:` 段、注释和未点名的键。profile 目录不存在、文件不存在、文件不是普通文件、或内容不是按 `- id:` 分段时，不新建、不整文件重写，面板把原因写出来。

不在位的插件包可以「准备安装」或「准备补齐缺失」。预览列出 `dsh plugin --profile web add <包名>`，并带上把这些插件算成在位之后的成本叠注入。`stitch-install` 必须带 `confirm: true` 才执行。包名只来自蓝图，参数是数组，不是 shell 字符串。装完再探测 `profiles/web/node_modules/<包名>/package.json`。命令退出但包仍不在，不算在位。`dsh-gate` 不走 `dsh plugin add`。它的本体是本包 `bin/dsh-gate.mjs`，五个子命令 `init`、`plan`、`gate`、`verify`、`audit` 的判定在 `lib/gate.mjs`，外壳只打印并退出。外壳的 `approve <闸门名>` 复用同一份写入：合法闸门写入当前脚本哈希并成功退出，未声明或区外脚本不写。插件转发名单不含 `approve`。治理环闸门行上的「确认批准」仍是主路径。安装程序是 `node bin/install-dsh-gate.mjs`，不加 `--yes` 只预览；`--yes` 或面板「确认安装」才把这个外壳链接到 `~/bin/dsh-gate`，若设置了 `DSH_GATE_CLI` 则链到那个绝对路径。已有文件不覆盖。不依赖 `~/src/dsh-gate`。`scripts/dsh-gate.mjs` 是旧的单闸门入口，不是这五个子命令。

同一张卡上的「成本叠注入」看已在位插件会不会把上下文、Token 或配额叠进同一次会话。口径来自记忆三层、`dsh-squeeze` 的 helper 摘要、`billion-context` 的压缩，以及 modsearch 的 `fetchProvider`。`dsh-context` 的前后缀如果写在 `cordis.patch.yml` 的 `dsh-context` 或 `context` 段（`systemPromptPrefix` / `systemPromptSuffix`，或带 `prompt` 的同名键，也可以在 `config` 下），空值是「未叠上」，有正文是「会叠上」。面板不展示这段正文，也不报 Token 数。设置页「设置 → 插件 → dsh-context → Configuration」里的前后缀如果没写进这份 YAML，本仓库没有它的落盘路径，仍是「可能叠上」。用量仍是启发式估算，不是账单。

这张卡不读 `item.status.installed`、`overallAligned`、`diagnoses[].aligned`。那些字段接口不返回。旧的「工作流插件缝合」卡因此没有放回来。

进程里启用了哪些、被调成什么样、配置写在哪，仍看「工作流相关插件（进程级共享，只读）」。两张卡不是同一份名单：配合面跟着 `WORKFLOW_STITCH_BLUEPRINT`，只读清单跟着 `lib/plugins.js` 的工作流相关插件。

`full-stitch-config` 与 `stitch-blueprint` 仍挂在 `lib/route.js`。`generateFullStitchConfig()` 仍是另一份手写片段，键集合和蓝图不同，面板不展示它，也不写入 profile。

工作区视图同样拿掉了三张卡。流水线的健康分来自 `getWorkspaceVerdicts`，它读 `verdict` 字符串，而 `dsh-gate` 落下的是 `pass` / `exit`。记忆热身会写共享记忆目录。跨区信封只组包，卡片文案却像在派发。`pipeline-status`、`auto-reflow`、`match-task`、`memory-warmup`、`memory-status`、`cross-task-prepare` 仍挂在路由上。`arch` 响应里的 `pipelineView`、`memoryStatus` 仍计算，面板不画。同一响应里的 `stitchDiagnose` 画在「插件配合」上；`stitch` 仍是 `auditStitchStatus()`。

---

## 2. 工程目录结构

```
.
├── index.js             # 插件运行时入口（Cordis 插件机制、pre-execute 钩子挂载）
├── client.js            # 前端 Web 设置面板（注入 DSH 设置中心 slots）
├── package.json         # 插件配置与导出声明
├── icon.svg             # 插件图标
├── bin/
│   ├── dsh-gate.mjs           # 外壳：五个判定子命令打印并退出；approve 写入人审记录
│   └── install-dsh-gate.mjs   # 安装程序：不加 --yes 只预览，不覆盖已有文件
├── lib/
│   ├── architecture.js  # 会话探测、锁定、首次搭建写盘
│   ├── arch-board.js    # 「派发整理任务」的请求体（不直接改已锁定区的骨架）
│   ├── board-view.js    # 状态栏的不一致、待审、红灯；pipelineView 仍算，面板不画
│   ├── fingerprint.js   # 目录指纹（声明优先，不改 docs.method）
│   ├── gate.mjs         # init / plan / gate / verify / audit 的判定
│   ├── gate-approve.mjs # 人审写入 agent/gate-approvals.json（面板与外壳共用）
│   ├── global-arch.js   # 全局说明配置读写
│   ├── install-dsh-gate.mjs
│   ├── verdicts.js      # 交付动作识别与 6 小时合格 verdict
│   ├── scheme.mjs       # 方案合并、六种文档方法、DEFAULT_GATES
│   ├── services/        # 记忆热身、跨区信封仍在；配合面读 stitch-diagnose / stitch-snippet
│   └── …                # policy、route、runner、injections 等
├── test/                # node:test，入口是 npm test（test/*.test.js）
├── scripts/             # 阶段 1 单闸门入口 scripts/dsh-gate.mjs，不是五个子命令
└── docs/                # Diátaxis 知识库
```

方案文件不在本仓库。全局默认和预设在 `~/.dsh/dsh-governance/schemes/`。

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
- [docs/解释/治理环概念宪法-2026-12-14.md](docs/解释/治理环概念宪法-2026-12-14.md)：never 三 posture、生态能力注册表、记忆只读边界、sole owner 单一、信任根三件事区分的现行判据源。
- [docs/解释/记忆分区隔离与全局铁律注入-诊断与修复-2026-12-14.md](docs/解释/记忆分区隔离与全局铁律注入-诊断与修复-2026-12-14.md)
- [docs/解释/上下文缓存命中率诊断-2026-12-14.md](docs/解释/上下文缓存命中率诊断-2026-12-14.md)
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
