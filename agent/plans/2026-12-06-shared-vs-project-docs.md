# 纠偏：共享层 / 项目文档搭建方式 / CLI 的真实位置

## 背景

用户 2026-12-06 指出上一版「工作流方案」做错了方向（原话见任务 t-mxbsbqe8-39gj7m）：

> 记忆体，wiki，CLI，等这些都是全部项目共享的。每个项目要实现的，是文档的搭建方式。
> 也可以说，每个项目的文档，该以什么样的知识库方法去搭建。
> 其实 LLM wiki，我也不知道是将其归类于哪一层比较好。因为这个就是用来约束项目的。
> 但是我的约束方案，有 WIKI，记忆系统，以及项目中的文档。三者共同去完善。
> 做的 CLI，本质上就是将验证的思想，不单单局限于大模型自己的约束，还要有实际的方案去约束。

上一版（插件 0.8.x）把 verification / planning / memory 当成**每个工作区可以自己勾选开关的能力**，
面板是「工作区 × 能力勾选框」。这有两处错：

1. **把共享设施当成了逐区开关**：记忆体（mnemon）、wiki、CLI 是本机一份、全项目共用的基础设施，
   不存在「A 区开记忆体、B 区关记忆体」。开关它们没有意义，只会让面板看起来在做治理。
2. **每区真正该声明的东西没被表达**：每个项目的差别不是「开不开验证」，而是
   **它的文档按哪套知识库方法搭建、什么算通过**（Diátaxis+时效轴 / KCS / 故事圣经 / 代码即真相 / SOP）。

## 目标

把插件与仓库文档一起改到用户这一版的框架上：

- **共享层（全局，只读展示）**：记忆体、Wiki、CLI/闸门、看板 —— 全项目一份，面板只显示「装了没 / 在位没」，
  不给勾选，不按区隔离。
- **项目层（每区自己声明）**：知识库方法（枚举）+ 文档入口 + 验证闸门清单 + 「什么算通过」一节
  —— 落在 `agent/workflow.json` 的 `docs` 段与 `VERIFY.md`。
- **CLI 的位置**：CLI 是共享层里那个「实际方案」，用来把「大模型说做好了」变成「程序判过了」；
  每区要提供的是**它自己的闸门**（CLI 只调不实现，判据只有一份实现）。
- **LLM Wiki 的归类**：写清它在两层之间的位置——载体/方法在共享层，生长规则按项目；
  并说明它与「项目文档」「记忆系统」三者怎么分工。
- **声明即契约的适用范围收窄**：只对「本区自己的东西」生效（文档方法与闸门）；
  共享层不可关，所以不存在「声明 false 就不追问」。

## 目标文件

插件（`/home/mirror/src/dsh-governance`）：
- `lib/scheme.mjs`：能力注册表拆成 `SHARED`（memory/wiki/cli/taskboard，只读展示）与
  项目侧 `docs` 段（`method` / `entry` / `notes`）+ `gates`（来自 VERIFY.md 闸门清单）；
  `resolveScheme` 增加 docs 解析与 `docsIssues`；`writeProjectScheme` 允许写 `docs`（白名单校验 method 枚举）。
- `index.js`：`schemeInfo` 返回 shared/documents 两段；`onPreExecute` 的 verifyEnabled 改由 VERIFY.md 是否存在决定（共享层不再有开关）；`setProjectScheme` 透传 docs。
- `client.js`：左列仍是工作区；右侧改成三张卡——「共享设施（只读）」「本区文档搭建方式（可选方法 + 闸门清单）」「闸门与 verdict」。
- `locale/zh.json`、`locale/en.json`：文案跟着改名。
- `test/scheme.test.js`、`test/scheme-wiring.test.js`：改写为「docs 方法枚举 + 共享层只读 + 无开关」。
- `package.json`、`CHANGELOG.md`、`README.md`：版本 0.9.0。

仓库（`/home/mirror/work-flow`）：
- `docs/解释/工作流总览-四层不是四个方向-2026-12-05.md`：分层改为「共享层 / 项目层」两条轴，四层降为共享层内部说明。
- `docs/解释/工作流方案管理器-不是验证门禁-2026-12-06.md`：按本轮纠偏重写（能力开关 → 文档搭建方式）。
- `docs/解释/工作流Wiki地图与生长规则-2026-12-06.md`：补「LLM Wiki 归到哪一层」的明确结论。
- `docs/参考/五区验证与记忆登记总表-2026-12-06.md`：每区补一列「文档搭建方式（知识库方法）」。
- `AGENTS.md`：把「跨项目工作流约定」里逐区开关的表述改成共享层/项目层两段（保持全局文件一致口径）。
- `agent/workflow.json`：改成新形状（docs.method = diataxis，去掉 verification/planning/memory 开关）。
- `agent/STATE.md`、`agent/LEDGER.md`：记 D-34（纠偏）与本轮相位。
- 根 `README.md` + 对应目录 `README.md`：同步新文档入口（docs-index-sync 闸门要求）。

## 验证

```bash
# 1. 插件单测与接线测试
cd /home/mirror/src/dsh-governance && npm test

# 2. 本区闸门（先人审过 hash 的照旧带令牌）
cd /home/mirror/work-flow && dsh-gate gate docs-index-sync && dsh-gate gate plugin-manifest

# 3. 本区 verdict 重放
cd /home/mirror/work-flow && dsh-gate verify agent/verdicts/<新产出的 verdict>.json

# 4. 提交前体检
cd /home/mirror/work-flow && node scripts/compat-audit.mjs && bash scripts/doctor.sh
```

判据：`npm test` 全绿且新用例覆盖「共享层不可勾选 / docs.method 非法被拒 / 无 workflow.json 的区也能给出默认方法」；
两个闸门 exit 0；`compat-audit` 与 `doctor.sh` 无 ✗；新文档同时出现在层 README 与根 README。
