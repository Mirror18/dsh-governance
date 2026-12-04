---
name: dsh-governance
description: 本仓（dsh-private）的治理环工作流规范。当要改/新增文档、提交前自查、把复盘结论固化为规则、退役一个方向或记忆、或想量治理是否生效时，先加载本规范；它给出「现在该跑哪条命令」的决策树、五条强制命令、退役五步闸门与收尾三件，保证 exit code 与 verdict 是唯一真话。
---

# 治理环工作流规范

这份规范管**本仓的治理动作**：把「复盘只降不升、退役走五步、提交前审计」从嘱咐焊成命令。设计理由见 `dsh-governance-draft/规范.md` 与两篇解释，本文件**只写动作**。

内核是 host-agnostic 的：命令只依赖 node / fs / git，宿主差异收敛到 `wiring/<host>.yaml`。换宿主 = 换一张 wiring，内核零改动。

## 0. 先分清「强制」与「导向」

- **强制层**（exit code + verdict + 文件系统）：五条命令 + `dsh-close`。**红了就是红了**，不能靠「模型说通过了」绕过。
- **导向层**（本 SKILL.md + 项目 AGENTS.md 注入行）：允许被忘，因为强制层会兜底红。
- **记忆只降不升**：复盘产出只进档案/教训层；要写进注入层必须经人批（taskboard backlog 提案 → 人批）。

## 1. 决策树：现在该跑哪条

| 触发场景 | 走哪条 | 产物 |
|---|---|---|
| 改了 / 新增 `docs/` 下的文档 | `dsh-gate docs-index-sync` | verdict JSON |
| 提交前自查 | `dsh-audit`（可移植加 `--portable`） | 活引用/相位/配额报告 |
| 复盘产出「以后都这样」 | 建 taskboard backlog 卡（未授权） | 提案，等人批 |
| 提案获批、要立新闸门 | 实施与开发记录 §3 六步 | CONSTITUTION 行 + LEDGER + 闸门脚本 |
| 方向 / 记忆要退役 | `dsh-retire <关键词>` 走五步，终审人批 | 墓碑进教训层 |
| 想量治理是否生效 | `dsh-report` | 执行率 / 归因分布 |
| 收尾（改完要交付） | `dsh-close <gate>` 一条串三件 | gate && audit && verify |

## 2. 五条强制命令（契约固定）

```bash
node scripts/dsh-gate.mjs <name> [--force]      # 跑闸门 → 写 agent/verdicts/<date>-<name>.json
node scripts/dsh-verify.mjs <verdict.json>      # 重放 verdict（不重跑，验完整性 + hash）
node scripts/dsh-audit.mjs [--portable]         # 活引用审计 + 相位扫描 + 记忆配额；--portable 查内核纯净
node scripts/dsh-retire.mjs <target> [--clear --approve]  # 五步退役，终审人批
node scripts/dsh-report.mjs                     # 治理健康度报告，恒 0
node scripts/dsh-close.mjs <gate> [--force]     # 收尾串联：gate && audit && verify
```

exit 语义固定：`0` 通过 / `1` 判据红 / `2` 用法或防重跑。**exit code 是唯一真话**。
（`~/.dsh/skills/dsh-governance/bin/` 下有同名可执行包装，从项目根运行。）

## 3. 判据（闸门脚本）怎么写

判据三性（沿用首闸门 `agent/gates/docs-index-sync.mjs`）：

- **版本专属**：只有本次改动才有的字段/行为，不能是恒真断言。
- **自足**：只依赖 node 内置 / fs / git，无外部依赖、无网络。
- **可重放**：纯文件比对或固定命令，任何人任何时候跑结果一致。

`criteriaHash` = 判据脚本内容 sha256 前 16 位；改了判据，`dsh-verify` 会因 hash 失配而红——这正是「改了判据要重跑」的机器保证。

## 4. 退役五步闸门

`dsh-retire <关键词>` 把退役焊成五步，前四步只读引导，终审必须人批：

1. **清点**：grep 活引用面（AGENTS.md / README / docs / agent 协议），列出命中行；
2. **分流**：注入层逐行删死方向行；细节降档到 `docs/存档/`（带失效标记）；
3. **写墓碑**：套模板写进 `docs/参考/故障与决策.md` 新 I-xx（只进教训层）；
4. **毕业判定**：过「根因证据 + 红转绿证明」两关才转正为 guard/规则行，否则留教训层；
5. **复核关案**：加 `--clear --approve`（人审），且**重新 grep 活引用必须清零**才通过。

清点非空却没分流 → 红灯；无人审 → 红灯。机器挡着，不靠「模型说已退役」。

## 5. 收尾三件（对标 dsh-dev 的「前面不过后面绝不发生」）

```
dsh-gate <当前闸门> && dsh-audit --portable && dsh-verify <本轮 verdict>
```

任一环红即停。改了文档必须重跑闸门；漏跑一个闸门，`dsh-close` 会停在红灯。

## 6. 可移植纪律

- **内核**（`agent/` + `scripts/dsh-*.mjs`）禁止 import 任何宿主包、禁止硬编码 `~/.dsh` / `/home/<user>`；一律 `~/` 或走 env。
- 宿主差异只写进 `wiring/dsh.yaml` / `wiring/pi.yaml`，六个钩子：`inject` / `memory` / `deny` / `ask` / `schedule` / `audit_source`。
- 换宿主前跑 `dsh-audit --portable`，报内核无宿主 API 才算结构就绪。
- 本轮只做结构就绪 + 接线表填实，**不实测 pi**。

## 7. 别做

- 别把复盘结论直接写进 AGENTS.md / 注入层——那是升级，要人批。
- 别靠「我跑了闸门」的口头话，verdict 文件 + exit code 才是真话。
- 别跳过 `dsh-audit` 就提交——活引用失效（宪法行指向的代码没了）只能它查出来。
- 别在内核里写宿主 API 或真实家目录——可移植性就毁在这。
- 别把退役做成「删文件了事」——要留墓碑，且过两关才毕业。

## 8. 与插件约束的分工

- `dsh-plugin-dev`：管**怎么改 DSH 插件**（五闸门 + dsh-dev + 安全评审）。
- 本规范：管**怎么跑治理环**（文档闸门 + 退役 + 审计 + 收尾）。
- 两者共用 verdict 文化与「exit code 是唯一真话」，互不重叠。
