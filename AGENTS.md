# dsh-governance 插件开发项目记忆

本工作区是 **DeepSeek Harness (DSH) 官方插件 `dsh-governance`** 的源码开发与演进仓库。
DSH 每次在本目录启动会话都会自动加载本文件；关于本插件的架构设计、开发规范、测试流程与安全底线以本文件为准。

---

## 1. 项目定位与三层分工

`dsh-governance` 的事情是缝合 DSH 里的各个插件，用它们各自的能力：管它们怎么配合，管人怎么管理这套配合，并在聚合能力时省成本。同一件事只让一个插件做，不把每个插件的注入都叠进每个会话。不新造计费，成本只写仓库里已有的省法。

约束怎么划（不是这个插件的目的）：
- **共享设施本机一份、只读**：记忆体、Wiki 规则、验证 CLI、看板不按工作区开关。
- **每个项目只定文档方法**：`docs.method` 与本区 `VERIFY.md`。全局默认 ← 预设 ← 项目 `workflow.json` 只合并这一段。
- **交付前验证**：`tools/pre-execute` 对未自验的交付动作弹 `ask`。判定在 `dsh-gate`，插件只 spawn，不自己跑脚本。
- **锁定**：跑过会话或骨架已齐时，`applyArchitecture` 不再改骨架，整理文档方法靠派发任务。锁定的工作区不能从面板改自定义闸门：「保存验收条件」和「添加自定义闸门」写入前检查 `architectureState`，锁定就拒绝、不写盘。人审「确认批准」不检查这把锁。

### 三层分工架构（2026-12-06 用户拍板：「插件调 CLI，但只调不实现」）

| 层级 | 载体 | 职责定位 | 交互方式 |
|---|---|---|---|
| **判定层** | 随本包提供的 CLI `dsh-gate`（本体 `bin/dsh-gate.mjs`，安装程序 `bin/install-dsh-gate.mjs` 把它链到 `~/bin/dsh-gate` 或 `DSH_GATE_CLI`） | `init` / `plan` / `gate` / `verify` / `audit` 的判定在 `lib/gate.mjs`，由独立子进程执行。外壳另有 `approve <闸门名>`，与面板「确认批准」写同一份 `agent/gate-approvals.json`。不依赖 `~/src/dsh-gate`。 | 命令行：`dsh-gate <action>` |
| **触发层** | 插件 `dsh-governance`（本仓库，`link:` 安装） | 缝合各插件的配合管理面；宿主内 `tools/pre-execute` 拦截未验证的交付动作并触发 `ask`。跑闸仍 spawn CLI，不在宿主进程里执行工作区脚本。转发名单 `ACTIONS` 与路由 `GATE_ACTIONS` 都不含 `approve`。 | 宿主生命周期拦截与 Web 路由 |
| **执行层** | Agent / 开发者 | 在工作区编写计划、调用 `dsh-gate` 跑闸、根据失败回流修正代码。人审由人在治理环点「确认批准」，或由人执行 `dsh-gate approve <闸门名>`。 | 面板与 Bash |

---

## 2. 核心代码与目录导航

```
.
├── index.js             # Cordis 插件入口：注册 pre-execute 钩子、挂载 Web API 路由、生命周期清理
├── client.js            # 前端 Web 插件：侧栏、页标题、设置页签都是「治理环」，第一张卡是「插件配合」
├── package.json         # 插件元数据（name: dsh-governance, link: 模式安装）
├── icon.svg             # 面板图标
├── bin/
│   ├── dsh-gate.mjs         # 外壳：五个判定子命令；approve 写入人审记录
│   └── install-dsh-gate.mjs # 安装程序，不加 --yes 只预览
├── lib/                 # 核心逻辑模块
│   ├── verdicts.js      # 交付动作识别正则、近期合格 verdict 判定、ask 决策逻辑
│   ├── gate.mjs         # init / plan / gate / verify / audit
│   ├── gate-approve.mjs # 写入 agent/gate-approvals.json
│   ├── scheme.mjs       # 三层方案合并（全局 default ← 预设 preset ← 项目 workflow.json）
│   ├── runner.mjs       # 安全子进程执行器：转发名单不含 approve
│   ├── policy.js        # 路径安全与边界策略（防遍历、防符号链接逃逸、工作区白名单）
│   ├── architecture.js  # 工作区生命周期状态识别（未锁定/已锁定）与骨架初始化
│   ├── fingerprint.js   # 目录指纹提取（Diataxis/KCS/StoryBible 等文档方法匹配）
│   └── global-arch.js   # 全局说明配置持久化与读写
├── test/                # 单元测试套件（Node 24 原生 node:test）
├── agent/               # 本工作区自举验证与治理资产
│   ├── workflow.json    # 本区方案声明
│   ├── gates/           # 本区闸门脚本（docs-index-sync, plugin-manifest, verdict-reflow）
│   ├── verdicts/        # 本区历史判决记录
│   └── 记忆回流.md      # 踩坑与修复记录
├── VERIFY.md            # 本区闸门定义与自验契约
└── docs/                # Diátaxis 架构的插件设计、解释、参考与开发指南
```

方案文件在 `~/.dsh/dsh-governance/schemes/`，不在本仓库。`scripts/dsh-gate.mjs` 是阶段 1 的单闸门入口，用法是 `node scripts/dsh-gate.mjs <闸门名>`，不是 `init` / `plan` / `verify` / `audit` / `approve`。

---

## 3. 开发规范与安全红线

本插件遵循全局 `dsh-plugin-dev` 规范，改动必须满足以下硬规则：

1. **测试驱动，不过不交付**：
   - 核心逻辑变更先编写/更新 `test/*.test.js`。
   - 每次提交或重启前必须保证 `npm test` **失败数为 0**。跳过不是失败。合格 verdict 的形状、脚本哈希和人审哈希没有放宽。
2. **严禁在宿主进程内直接跑未知脚本**：
   - 插件绝不直接执行工作区的 `VERIFY.md` 脚本；所有脚本判定全部委托给 `dsh-gate` 外部进程执行。
   - 拦截交付动作时仅做**只读判定**（检查 `agent/verdicts/` 中 6 小时内是否存在有效 verdict）。
3. **交付动作与验证动作严格解耦**：
   - 交付动作仅限定为：`git commit`、`git push`、看板任务移入 `in_review`、提交 `taskboard_execution_report`。
   - **`dsh-gate` 各项子命令是验证工具，绝不是交付动作**，严禁拦截，彻底杜绝死锁。
4. **路径严格限制与逃逸防护**：
   - 插件涉及工作区路径时，一律基于 DSH 宿主已注册的合法工作区白名单进行 `realpath` 校验，禁止通过参数指定任意路径，禁止符号链接跨根逃逸。
5. **本地重装与调试纪律**：
   - 本机调试通过 `bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/work-flow` 触发重装与延时重启。
   - 严禁在当前 agent 会话内直接无延迟执行 `systemctl restart dsh-web.service`。

---

## 4. 本区自验与交付闸门

在修改本插件代码后，完成交付前按以下顺序执行自验闭环：

```bash
# 1. 运行全部单元测试
npm test

# 2. 运行本工程自验闸门（生成合格 verdict）
dsh-gate gate docs-index-sync
dsh-gate gate plugin-manifest

# 3. 校验 verdict 完整性
dsh-gate verify agent/verdicts/<最新verdict>.json

# 4. 治理审计自查
dsh-gate audit
```

所有验证通过后，方可执行交付动作。